// -----------------------------------------------------------------------------
// The dongle client: addresses, protocol detection (V2 over HTTPS or HTTP,
// V1), one request at a time per dongle, timeouts, answers that are not JSON.
// Against fake dongles on 127.0.0.1, never the network.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIXTURES, deadHost, startDongle } from './helpers/fakeDongle.js';
import {
  DongleError,
  PROTOCOLS,
  UnreachableError,
  candidatesFor,
  createDongleClient,
  parseAddress,
  parseBody,
} from '../src/solplanet/client.js';

const THREE = FIXTURES['v2-three-phase-meter'];
const V1 = FIXTURES['v1-single-phase'];

test('addresses: host, port, scheme; anything else is refused', () => {
  assert.deepEqual(parseAddress(' 192.0.2.10 '), {
    key: '192.0.2.10',
    host: '192.0.2.10',
    port: null,
    scheme: null,
  });
  assert.equal(parseAddress('http://192.0.2.10:8484/').key, 'http://192.0.2.10:8484');
  assert.equal(parseAddress('Solplanet.LAN').host, 'solplanet.lan');
  for (const bad of ['', 'http://user:pw@192.0.2.10', '192.0.2.10/getdev.cgi', 'a b', ':80']) {
    assert.equal(parseAddress(bad), null, bad);
  }
  assert.equal(parseAddress('192.0.2.10:99999'), null);
});

test('the protocols tried: all three in order, or those the address allows', () => {
  const keys = (input) => candidatesFor(parseAddress(input)).map((c) => `${c.key}:${c.port}`);
  assert.deepEqual(keys('192.0.2.10'), ['v2_https:443', 'v2_http:8484', 'v1_http:8484']);
  assert.deepEqual(keys('192.0.2.10:8080'), ['v2_http:8080', 'v1_http:8080']);
  assert.deepEqual(keys('192.0.2.10:443'), ['v2_https:443']);
  assert.deepEqual(keys('https://192.0.2.10'), ['v2_https:443']);
  assert.deepEqual(keys('http://192.0.2.10'), ['v2_http:8484', 'v1_http:8484']);
  assert.deepEqual(Object.keys(PROTOCOLS), ['v2_https', 'v2_http', 'v1_http']);
});

test('HTTPS is tried first and accepts the self-signed certificate', async () => {
  const calls = [];
  const client = createDongleClient({
    transport: async (url, options) => {
      calls.push({ url, ...options });
      return { status: 200, body: JSON.stringify(THREE.responses['getdev.cgi?device=2']) };
    },
  });
  const protocol = await client.detect(parseAddress('192.0.2.10'));
  assert.deepEqual(protocol, { key: 'v2_https', api: 'v2', scheme: 'https', port: 443 });
  assert.equal(calls[0].url, 'https://192.0.2.10:443/getdev.cgi?device=2');
});

test('a V2 dongle on its port is detected over HTTP, a V1 one falls back', async (t) => {
  const v2 = await startDongle({ fixture: THREE });
  const v1 = await startDongle({ fixture: V1 });
  t.after(() => Promise.all([v2.close(), v1.close()]));
  const client = createDongleClient({ timeoutMs: 1000 });
  assert.equal((await client.detect(parseAddress(v2.host))).key, 'v2_http');
  assert.equal((await client.detect(parseAddress(v1.host))).key, 'v1_http');
  assert.deepEqual(v1.requests, ['getdev.cgi?device=2', 'invinfo.cgi']);
});

test('nothing at the address: UnreachableError; a web page: DongleError', async (t) => {
  const client = createDongleClient({ timeoutMs: 500 });
  await assert.rejects(client.detect(parseAddress(await deadHost())), UnreachableError);
  const other = await startDongle({ fixture: { responses: { 'invinfo.cgi': '<html>' } } });
  t.after(() => other.close());
  await assert.rejects(client.detect(parseAddress(other.host)), DongleError);
});

test('a slow dongle: the request gives up after the timeout', async (t) => {
  const slow = await startDongle({ fixture: THREE, delayMs: 400 });
  t.after(() => slow.close());
  const client = createDongleClient({ timeoutMs: 100 });
  const protocol = { scheme: 'http', port: slow.port };
  await assert.rejects(
    client.get('127.0.0.1', protocol, 'getdev.cgi?device=2'),
    (err) => err instanceof UnreachableError && /no answer within/.test(err.message),
  );
});

test('one request at a time per dongle', async (t) => {
  const dongle = await startDongle({ fixture: THREE, delayMs: 30 });
  t.after(() => dongle.close());
  const client = createDongleClient({ timeoutMs: 1000 });
  const protocol = { scheme: 'http', port: dongle.port };
  await Promise.all([
    client.get('127.0.0.1', protocol, 'getdev.cgi?device=2'),
    client.get('127.0.0.1', protocol, 'getdevdata.cgi?device=3'),
    client.get('127.0.0.1', protocol, 'getdev.cgi?device=3').catch(() => {}),
  ]);
  assert.equal(dongle.state.maxActive, 1);
  assert.equal(dongle.requests.length, 3);
});

test('an HTTP error carries its status, and raw control characters are tolerated', async () => {
  const client = createDongleClient({ transport: async () => ({ status: 404, body: '' }) });
  await assert.rejects(
    client.get('192.0.2.10', { scheme: 'http', port: 8484 }, 'getdevdata.cgi?device=2&sn=X'),
    (err) => err instanceof DongleError && err.status === 404,
  );
  assert.deepEqual(parseBody('{"model":"ASW\u0001 5000"}\n'), { model: 'ASW  5000' });
});

test('a dongle trickling bytes is cut at the hard deadline', async (t) => {
  const { createServer } = await import('node:http');
  const server = createServer((req, res) => {
    res.writeHead(200);
    const timer = setInterval(() => res.write(' '), 20);
    res.on('close', () => clearInterval(timer));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections?.();
    server.close();
  });
  const client = createDongleClient({ timeoutMs: 100 });
  await assert.rejects(
    client.get('127.0.0.1', { scheme: 'http', port: server.address().port }, 'invinfo.cgi'),
    (err) => err instanceof UnreachableError && /no complete answer/.test(err.message),
  );
});
