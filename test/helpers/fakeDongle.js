// -----------------------------------------------------------------------------
// A fake Solplanet dongle: a real HTTP server on 127.0.0.1 (no network)
// answering the CGI endpoints with recorded answers (test/fixtures/solplanet),
// the way the V1 and V2 firmwares do: an endpoint of the other generation, or
// one the fixture has no answer for, is a 404.
//   - `asleep()`: stops listening (the dongle is off at night);
//   - `delayMs`: answers late (a slow dongle);
//   - `override(endpoint, answer)`: another answer (a number = HTTP status).
// It records every request, so tests can count the reads and check that only
// one is in flight at a time.
// -----------------------------------------------------------------------------

import { createServer } from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';

const dir = new URL('../fixtures/solplanet/', import.meta.url);

/** Every recorded system, by file name without `.json`. */
export const FIXTURES = Object.fromEntries(
  readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .map((name) => [name.slice(0, -5), JSON.parse(readFileSync(new URL(name, dir), 'utf8'))]),
);

/**
 * @param {object} options
 * @param {object} options.fixture an entry of FIXTURES
 * @param {number} [options.delayMs]
 */
export async function startDongle({ fixture, delayMs = 0 } = {}) {
  const state = {
    responses: structuredClone(fixture.responses),
    delayMs,
    requests: [],
    active: 0,
    maxActive: 0,
  };
  const server = createServer((req, res) => {
    const endpoint = req.url.replace(/^\//, '');
    state.requests.push(endpoint);
    state.active += 1;
    state.maxActive = Math.max(state.maxActive, state.active);
    const reply = () => {
      state.active -= 1;
      const answer = state.responses[endpoint];
      if (answer === undefined || typeof answer === 'number') {
        res.writeHead(answer ?? 404, { 'Content-Type': 'text/html' });
        res.end('<html><body>Not Found</body></html>');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(typeof answer === 'string' ? answer : JSON.stringify(answer));
    };
    if (state.delayMs > 0) {
      setTimeout(reply, state.delayMs);
    } else {
      reply();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    host: `127.0.0.1:${port}`,
    port,
    state,
    get requests() {
      return state.requests;
    },
    /** Another answer for one endpoint: an object, a raw text, or an HTTP status. */
    override(endpoint, answer) {
      state.responses[endpoint] = answer;
    },
    /** Change some fields of the answer of one endpoint. */
    patch(endpoint, fields) {
      state.responses[endpoint] = { ...state.responses[endpoint], ...fields };
    },
    /** Stop listening: connections are refused, like a dongle off at night. */
    async asleep() {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    },
    close() {
      server.closeAllConnections?.();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

/** A port nothing listens on (bound then released). */
export async function deadHost() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return `127.0.0.1:${port}`;
}
