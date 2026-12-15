// -----------------------------------------------------------------------------
// Local client of the Solplanet (AISWEI) smart dongle.
//
// The dongle answers JSON on small CGI endpoints, without any login. Two API
// generations exist, and three ways to reach them (in the order the
// maintained Home Assistant integration tries them):
//   - V2 over HTTPS on port 443 (recent dongles, self-signed certificate),
//   - V2 over plain HTTP on port 8484,
//   - V1 over plain HTTP on port 8484 (older firmwares).
// V2: getdev.cgi?device=2 (inverter list), getdevdata.cgi?device=2&sn=
// (inverter data), device=3 (meter), device=4&sn= (battery of a hybrid).
// V1: invinfo.cgi, invdata.cgi?sn=, emeter.cgi, pwrlim.cgi (no battery).
// Which one answers is found once (`detect`), then kept in /data.
//
// Read only: the integration never calls setting.cgi nor fdbg.cgi.
// The dongles are small: one request at a time per dongle (a queue), a
// timeout on each, and nothing in the error messages but the host, the
// endpoint and the HTTP status.
// -----------------------------------------------------------------------------

import http from 'node:http';
import https from 'node:https';

export const REQUEST_TIMEOUT_MS = 10000;
// A dongle answer is a few kilobytes; anything far bigger is not a dongle.
const MAX_BODY_BYTES = 512 * 1024;

// In the order they are tried. The keys are stored in /data: permanent.
export const PROTOCOLS = {
  v2_https: { api: 'v2', scheme: 'https', port: 443, probe: 'getdev.cgi?device=2' },
  v2_http: { api: 'v2', scheme: 'http', port: 8484, probe: 'getdev.cgi?device=2' },
  v1_http: { api: 'v1', scheme: 'http', port: 8484, probe: 'invinfo.cgi' },
};

export const ENDPOINTS = {
  v2: {
    inverters: 'getdev.cgi?device=2',
    inverter: (sn) => `getdevdata.cgi?device=2&sn=${encodeURIComponent(sn)}`,
    battery: (sn) => `getdevdata.cgi?device=4&sn=${encodeURIComponent(sn)}`,
    meter: 'getdevdata.cgi?device=3',
    meterInfo: 'getdev.cgi?device=3',
  },
  v1: {
    inverters: 'invinfo.cgi',
    inverter: (sn) => `invdata.cgi?sn=${encodeURIComponent(sn)}`,
    battery: null,
    meter: 'emeter.cgi',
    meterInfo: 'pwrlim.cgi',
  },
};

/** The dongle answered, but not with what was asked (HTTP error, not JSON). */
export class DongleError extends Error {
  constructor(message, { status } = {}) {
    super(message);
    this.name = 'DongleError';
    this.status = status;
  }
}

/** Nothing answered at that address (refused, timeout, unknown host). */
export class UnreachableError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UnreachableError';
    this.unreachable = true;
  }
}

/**
 * Normalize what the user typed: `192.0.2.10`, `solplanet.lan`,
 * `192.0.2.10:8484`, `http://192.0.2.10/`, `https://192.0.2.10`. Refuses
 * paths, credentials and anything that is not a host name or an address.
 * @returns {{ key: string, host: string, port: number | null, scheme: string | null } | null}
 */
export function parseAddress(input) {
  let text = String(input ?? '').trim();
  let scheme = null;
  const match = text.match(/^(https?):\/\//i);
  if (match) {
    scheme = match[1].toLowerCase();
    text = text.slice(match[0].length);
  }
  text = text.replace(/\/+$/, '');
  const parts = text.match(/^([A-Za-z0-9.-]+|\[[0-9a-fA-F:]+\])(?::(\d{1,5}))?$/);
  if (!parts) {
    return null;
  }
  const host = parts[1].toLowerCase();
  if (host.startsWith('.') || host.endsWith('.') || host.startsWith('-')) {
    return null;
  }
  const port = parts[2] === undefined ? null : Number(parts[2]);
  if (port !== null && (port < 1 || port > 65535)) {
    return null;
  }
  const key = `${scheme ? `${scheme}://` : ''}${host}${port ? `:${port}` : ''}`;
  return { key, host, port, scheme };
}

/**
 * The protocols to try for an address: all three, or only those matching
 * the scheme and port the user gave.
 */
export function candidatesFor(address) {
  const all = Object.entries(PROTOCOLS).map(([key, p]) => ({ key, ...p }));
  let chosen = all;
  if (address.scheme) {
    chosen = all.filter((p) => p.scheme === address.scheme);
  } else if (address.port !== null) {
    // `host:port` without a scheme: HTTPS on 443, plain HTTP otherwise.
    chosen = all.filter((p) => p.scheme === (address.port === 443 ? 'https' : 'http'));
  }
  return chosen.map((p) => ({ ...p, port: address.port ?? p.port }));
}

/**
 * Parse a dongle answer. Some firmwares put raw control characters inside
 * strings (Home Assistant parses with `strict=False`): they become spaces.
 */
export function parseBody(text) {
  const clean = String(text)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f]/g, ' ')
    .trim();
  return JSON.parse(clean);
}

/**
 * @param {object} [options]
 * @param {number} [options.timeoutMs]
 * @param {Function} [options.transport] `(url, { scheme, timeoutMs }) => Promise<{ status, body }>` (tests)
 */
export function createDongleClient({ timeoutMs = REQUEST_TIMEOUT_MS, transport } = {}) {
  const queues = new Map();
  const send = transport ?? httpGet;

  /** One request at a time per dongle: the next waits for the previous. */
  function enqueue(host, task) {
    const previous = queues.get(host) ?? Promise.resolve();
    const run = previous.then(task, task);
    const tail = run.catch(() => {});
    queues.set(host, tail);
    tail.then(() => {
      if (queues.get(host) === tail) {
        queues.delete(host);
      }
    });
    return run;
  }

  /**
   * GET one endpoint of a dongle through a protocol.
   * @param {string} host
   * @param {{ scheme: string, port: number }} protocol
   * @param {string} endpoint
   */
  async function get(host, protocol, endpoint) {
    const where = `${host} ${endpoint.split('?')[0]}`;
    const url = `${protocol.scheme}://${host}:${protocol.port}/${endpoint}`;
    const { status, body } = await enqueue(host, () =>
      send(url, { scheme: protocol.scheme, timeoutMs }),
    );
    if (status !== 200) {
      throw new DongleError(`${where}: HTTP ${status}`, { status });
    }
    try {
      return parseBody(body);
    } catch {
      throw new DongleError(`${where}: the answer is not JSON`, { status });
    }
  }

  /**
   * Find how a dongle answers: the first protocol whose probe returns JSON.
   * @returns {Promise<{ key: string, api: string, scheme: string, port: number }>}
   */
  async function detect(address) {
    let refused = null;
    let lastError = null;
    for (const candidate of candidatesFor(address)) {
      try {
        const answer = await get(address.host, candidate, candidate.probe);
        if (answer && typeof answer === 'object' && Array.isArray(answer.inv)) {
          const { key, api, scheme, port } = candidate;
          return { key, api, scheme, port };
        }
        refused = new DongleError(`${address.host}: unexpected answer to ${candidate.probe}`);
      } catch (err) {
        if (err instanceof DongleError) {
          refused = err;
        }
        lastError = err;
      }
    }
    // A dongle that answered something beats "unreachable".
    throw refused ?? lastError ?? new UnreachableError(`${address.host}: no answer`);
  }

  return { get, detect };
}

/** GET over node:http(s); HTTPS accepts the dongle's self-signed certificate. */
function httpGet(url, { scheme, timeoutMs }) {
  const lib = scheme === 'https' ? https : http;
  const host = new URL(url).hostname;
  return new Promise((resolve, reject) => {
    const request = lib.get(
      url,
      {
        timeout: timeoutMs,
        headers: { Accept: 'application/json', Connection: 'close' },
        // The dongles ship a self-signed certificate: there is nothing to
        // verify it against. The traffic stays on the local network.
        ...(scheme === 'https' ? { rejectUnauthorized: false } : {}),
      },
      (response) => {
        const chunks = [];
        let size = 0;
        response.on('data', (chunk) => {
          size += chunk.length;
          if (size > MAX_BODY_BYTES) {
            request.destroy(new DongleError(`${host}: answer too large`));
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () =>
          resolve({ status: response.statusCode, body: Buffer.concat(chunks).toString('utf8') }),
        );
        response.on('error', (err) => reject(new UnreachableError(`${host}: ${err.message}`)));
      },
    );
    // `timeout` is an idle timeout: a dongle trickling bytes would keep the
    // request, and the queue of the dongle, alive forever. A hard deadline too.
    const deadline = setTimeout(() => {
      request.destroy(
        new UnreachableError(`${host}: no complete answer within ${(timeoutMs * 2) / 1000} s`),
      );
    }, timeoutMs * 2);
    deadline.unref?.();
    request.on('close', () => clearTimeout(deadline));
    request.on('timeout', () => {
      request.destroy(new UnreachableError(`${host}: no answer within ${timeoutMs / 1000} s`));
    });
    request.on('error', (err) => {
      if (err instanceof DongleError || err instanceof UnreachableError) {
        reject(err);
        return;
      }
      reject(new UnreachableError(`${host}: ${err.code ?? err.message}`));
    });
  });
}
