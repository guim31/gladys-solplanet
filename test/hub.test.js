// -----------------------------------------------------------------------------
// The integration end to end, against the SDK's fake Gladys and fake dongles:
// discovery, states, own polling timer, night, restart from /data, counters
// that never go back, protocol re-detection, the action and the scene action.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIXTURES, deadHost } from './helpers/fakeDongle.js';
import { createAll, createWorld, featureId } from './helpers/world.js';
import { MemoryStore } from '../src/store.js';

const THREE = FIXTURES['v2-three-phase-meter'];
const HYBRID = FIXTURES['v2-hybrid-battery'];
const V1 = FIXTURES['v1-single-phase'];
const NIGHT = FIXTURES['v2-placeholder-night'];
const INV = 'AL00TEST3P000001';
const HY = 'BE00TESTHY000002';
const DATA = `getdevdata.cgi?device=2&sn=${INV}`;

const ext = (gladys, kind, id) => gladys.externalIds(kind, id).device;

test('discovery: one device per inverter, battery and meter, before any is added', async (t) => {
  const world = await createWorld({ dongles: [{ fixture: THREE }, { fixture: HYBRID }] });
  t.after(() => world.stop());
  const ids = world.fake.discoveredDevices.map((d) => d.external_id).sort();
  assert.deepEqual(
    ids,
    [
      ext(world.gladys, 'battery', HY),
      ext(world.gladys, 'inverter', INV),
      ext(world.gladys, 'inverter', HY),
      ext(world.gladys, 'meter', 'EASTRONTEST00001'),
    ].sort(),
  );
  const inverter = world.fake.discoveredDevices.find((d) => d.external_id.includes(INV));
  assert.equal(inverter.name, 'Solplanet ASW6000-T2 0001');
  assert.equal(inverter.should_poll, false);
  assert.deepEqual(inverter.params, [
    { name: 'MODEL', value: 'ASW6000-T2' },
    { name: 'FIRMWARE', value: 'V610-01061-08' },
  ]);
  // Nothing added yet: no state sent (Gladys would drop them).
  assert.equal(world.fake.states.length, 0);
  assert.deepEqual(world.fake.connectionStatus, { connected: true });
});

test('a V1 dongle: inverter and a meter keyed on the inverter serial', async (t) => {
  const world = await createWorld({ dongles: [{ fixture: V1 }] });
  t.after(() => world.stop());
  await createAll(world);
  const g = world.gladys;
  assert.equal(world.fake.lastState(featureId(g, 'meter', 'AL00TESTV1000004', 'grid_power')), 412);
  assert.equal(
    world.fake.lastState(featureId(g, 'inverter', 'AL00TESTV1000004', 'pv2_current')),
    1.98,
  );
  assert.ok(
    world.dongles[0].requests.every((r) => !r.startsWith('getdev') || r === 'getdev.cgi?device=2'),
  );
});

test('adding a device publishes all its states at once, with the transport', async (t) => {
  const world = await createWorld({ dongles: [{ fixture: HYBRID }] });
  t.after(() => world.stop());
  const g = world.gladys;
  const requests = world.dongles[0].requests.length;
  await createAll(world);
  // From the last reading: no new request to the dongle.
  assert.equal(world.dongles[0].requests.length, requests);
  assert.equal(world.fake.lastState(featureId(g, 'inverter', HY, 'pv_power')), 3120);
  assert.equal(world.fake.lastState(featureId(g, 'battery', HY, 'battery_level')), 64);
  assert.equal(world.fake.lastState(featureId(g, 'battery', HY, 'charge_power')), 980);
  assert.equal(world.fake.lastState(featureId(g, 'battery', HY, 'status')), 'En charge');
  assert.equal(world.fake.lastState(featureId(g, 'inverter', HY, 'status')), 'Normal');
  assert.ok(world.fake.widgetRefreshes.length > 0);
  const transports = world.fake.transports.map((tr) => tr.transport);
  assert.ok(transports.length >= 2 && transports.every((tr) => tr === 'local'));
});

test('the container polls by itself, without the core calling onPoll', async (t) => {
  const world = await createWorld({ dongles: [{ fixture: THREE }], timers: true, periodMs: 40 });
  t.after(() => world.stop());
  await createAll(world);
  const g = world.gladys;
  world.dongles[0].patch(DATA, { pac: 3100, etd: 560 });
  const deadline = Date.now() + 2000;
  while (world.fake.lastState(featureId(g, 'inverter', INV, 'power')) !== 3100) {
    assert.ok(Date.now() < deadline, 'the timer never published the new power');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.equal(world.fake.lastState(featureId(g, 'inverter', INV, 'yield_today')), 56);
});

test('the core poll is skipped while the timer is on time', async (t) => {
  let now = 1000000;
  const world = await createWorld({ dongles: [{ fixture: THREE }], now: () => now });
  t.after(() => world.stop());
  await createAll(world);
  const before = world.dongles[0].requests.length;
  const device = world.fake.discoveredDevices[0];
  await world.fake.poll(device);
  assert.equal(world.dongles[0].requests.length, before);
  now += 60000;
  await world.fake.poll(device);
  assert.ok(world.dongles[0].requests.length > before);
});

test('night: the dongle stops answering, devices offline, trigger fired; morning: back', async (t) => {
  const world = await createWorld({ dongles: [{ fixture: THREE }] });
  t.after(() => world.stop());
  await createAll(world);
  const g = world.gladys;
  const dongle = world.dongles[0];
  world.hub.config.dongles[0].address.port = Number((await deadHost()).split(':')[1]);
  world.hub.records.get(world.hub.config.dongles[0].id).protocol.port =
    world.hub.config.dongles[0].address.port;
  await world.hub.cycle({ force: true });
  assert.equal(world.fake.lastState(featureId(g, 'inverter', INV, 'online')), 0);
  assert.equal(world.fake.lastState(featureId(g, 'inverter', INV, 'power')), 0, 'no stale power');
  // One failed cycle is a hiccup: no scene event yet.
  assert.equal(world.fake.sceneEvents.length, 0);
  await world.hub.cycle({ force: true });
  assert.equal(world.fake.lastState(featureId(g, 'inverter', INV, 'status')), 'Hors ligne');
  const offline = world.fake.transports.filter((tr) => tr.transport === 'unreachable');
  assert.equal(offline.length, 2, 'inverter and meter unreachable');
  assert.deepEqual(world.fake.connectionStatus, { connected: true }, 'no alarm every night');
  const event = world.fake.sceneEvents.at(-1);
  assert.match(JSON.stringify(event), /inverter_status_changed/);
  assert.match(JSON.stringify(event), /"previous_status":"normal"/);
  assert.match(JSON.stringify(event), /"status":"offline"/);

  // Morning: the dongle answers again on its port.
  world.hub.config.dongles[0].address.port = dongle.port;
  world.hub.records.get(world.hub.config.dongles[0].id).protocol.port = dongle.port;
  await world.hub.cycle({ force: true });
  assert.equal(world.fake.lastState(featureId(g, 'inverter', INV, 'online')), 1);
  assert.match(JSON.stringify(world.fake.sceneEvents.at(-1)), /"status":"normal"/);
});

test('before sunrise: the dongle answers but its inverter is not listed yet', async (t) => {
  const world = await createWorld({ dongles: [{ fixture: THREE }] });
  t.after(() => world.stop());
  await createAll(world);
  const g = world.gladys;
  world.dongles[0].override('getdev.cgi?device=2', NIGHT.responses['getdev.cgi?device=2']);
  world.dongles[0].override(DATA, 404);
  await world.hub.cycle({ force: true });
  assert.equal(world.fake.lastState(featureId(g, 'inverter', INV, 'online')), 0);
  // The placeholder never becomes a device.
  assert.equal(world.fake.discoveredDevices.length, 2);
  const ack = await world.fake.action('test_connection', {});
  assert.equal(ack.success, true);
  assert.match(ack.data.message.fr, /l'onduleur dort/);
});

test('a counter never goes back nor to zero, even after a restart', async (t) => {
  const store = new MemoryStore();
  const world = await createWorld({ dongles: [{ fixture: THREE }], store });
  t.after(() => world.stop());
  await createAll(world);
  const g = world.gladys;
  const total = featureId(g, 'inverter', INV, 'yield_total');
  assert.equal(world.fake.lastState(total), 3553.9);
  world.dongles[0].patch(DATA, { eto: 0 });
  await world.hub.cycle({ force: true });
  world.dongles[0].patch(DATA, { eto: 35000 });
  await world.hub.cycle({ force: true });
  assert.equal(world.fake.lastState(total), 3553.9);
  assert.equal(store.data.indexes[ext(g, 'inverter', INV)].yield_total, 3553.9);

  // A restart at night: the devices come back from /data, with every feature.
  await world.dongles[0].asleep();
  const again = await createWorld({
    store,
    config: { hosts: world.dongles[0].host },
    devices: world.fake.discoveredDevices,
  });
  t.after(() => again.stop());
  assert.equal(again.fake.discoveredDevices.length, 2);
  assert.deepEqual(
    again.fake.discoveredDevices.map((d) => d.features.length),
    world.fake.discoveredDevices.map((d) => d.features.length),
  );
});

test('a protocol that stops answering is probed again after three refusals', async (t) => {
  const world = await createWorld({ dongles: [{ fixture: THREE }] });
  t.after(() => world.stop());
  const id = world.hub.config.dongles[0].id;
  world.hub.records.get(id).protocol = {
    key: 'v1_http',
    api: 'v1',
    scheme: 'http',
    port: world.dongles[0].port,
  };
  for (let i = 0; i < 3; i += 1) {
    await world.hub.cycle({ force: true });
  }
  assert.equal(world.hub.records.get(id).protocol.key, 'v2_http');
  assert.equal(world.hub.runtime.get(id).answered, true);
});

test('the connection test: green with what it found, red when nothing answers', async (t) => {
  const world = await createWorld({ dongles: [{ fixture: HYBRID }] });
  t.after(() => world.stop());
  const ok = await world.fake.action('test_connection', {});
  assert.equal(ok.success, true);
  assert.match(
    ok.data.message.en,
    /API v2, http:\d+\): 1 inverter\(s\), 1 battery\(ies\), meter: no/,
  );

  const dead = await createWorld({ config: { hosts: await deadHost() } });
  t.after(() => dead.stop());
  const ko = await dead.fake.action('test_connection', {});
  assert.equal(ko.success, false);
  assert.match(ko.error.fr, /aucune réponse/);
  assert.deepEqual(dead.fake.connectionStatus.connected, false);
  assert.ok(dead.fake.connectionStatus.message.fr);

  const empty = await createWorld({ config: { hosts: '' } });
  t.after(() => empty.stop());
  const none = await empty.fake.action('test_connection', {});
  assert.equal(none.success, false);
  assert.match(none.error.en, /Nothing to test/);
  assert.equal(empty.fake.connectionStatus.connected, false);
});

test('the scene action: figures and a sentence; an unknown device fails', async (t) => {
  const world = await createWorld({ dongles: [{ fixture: HYBRID }], config: { language: 'en' } });
  t.after(() => world.stop());
  const ack = await world.fake.sceneAction('get_solar_summary', {
    device: ext(world.gladys, 'inverter', HY),
  });
  assert.equal(ack.success, true);
  assert.deepEqual(ack.data.outputs, {
    summary: 'Solar: 2.2 kW now, 12.4 kWh today. Battery: 64 %.',
    online: true,
    power: 2150,
    yield_today: 12.4,
    grid_power: 0,
    battery_level: 64,
  });
  const ko = await world.fake.sceneAction('get_solar_summary', { device: 'nope' });
  assert.equal(ko.success, false);
  assert.ok(ko.error.fr);
});

test('a new configuration reads the new dongle', async (t) => {
  const world = await createWorld({ dongles: [{ fixture: THREE }, { fixture: V1 }] });
  t.after(() => world.stop());
  await world.fake.configUpdated({ hosts: world.dongles[1].host, language: 'en' });
  assert.equal(world.fake.discoveredDevices.length, 2);
  assert.ok(world.fake.discoveredDevices.every((d) => d.external_id.includes('AL00TESTV1000004')));
  assert.equal(world.fake.discoveredDevices[0].features[0].name, 'Production power');
});

test('a zero-filled meter stub is not a meter; a meter info timeout freezes no id', async (t) => {
  const stub = { flg: 0, tim: '', pac: 0, itd: 0, otd: 0, iet: 0, oet: 0, enb: 1 };
  const world = await createWorld({ dongles: [{ fixture: THREE }] });
  t.after(() => world.stop());
  assert.ok(world.fake.discoveredDevices.some((d) => d.external_id.includes('EASTRONTEST00001')));

  const other = await createWorld({ dongles: [{ fixture: HYBRID }] });
  t.after(() => other.stop());
  other.dongles[0].override('getdevdata.cgi?device=3', stub);
  await other.hub.cycle({ force: true });
  assert.ok(!other.fake.discoveredDevices.some((d) => d.external_id.includes(':meter:')));

  // The meter answers but its info times out: no meter this cycle, the real
  // serial once the info answers.
  const slow = await createWorld({ dongles: [{ fixture: THREE }], timeoutMs: 100 });
  t.after(() => slow.stop());
  const id = slow.hub.config.dongles[0].id;
  slow.hub.records.get(id).meter = null;
  slow.dongles[0].state.delayMs = 0;
  const original = slow.hub.client.get;
  slow.hub.client.get = (host, protocol, endpoint) =>
    endpoint === 'getdev.cgi?device=3'
      ? Promise.reject(Object.assign(new Error('timeout'), { unreachable: true }))
      : original(host, protocol, endpoint);
  await slow.hub.cycle({ force: true });
  assert.equal(slow.hub.records.get(id).meter, null);
  slow.hub.client.get = original;
  await slow.hub.cycle({ force: true });
  assert.equal(slow.hub.records.get(id).meter.platformId, 'EASTRONTEST00001');
});

test('a start while the inverter sleeps fires nothing at sunrise', async (t) => {
  const world = await createWorld({ dongles: [{ fixture: THREE }], connect: false });
  t.after(() => world.stop());
  world.dongles[0].override(DATA, 404);
  await world.gladys.connect();
  await world.app.ready;
  world.dongles[0].override(DATA, THREE.responses[DATA]);
  await world.hub.cycle({ force: true });
  assert.equal(world.fake.sceneEvents.length, 0);
});

test('the connection test waits for a read already running', async (t) => {
  const world = await createWorld({ dongles: [{ fixture: THREE }] });
  t.after(() => world.stop());
  world.dongles[0].state.delayMs = 30;
  const running = world.hub.cycle({ force: true });
  const ack = await world.fake.action('test_connection', {});
  await running;
  assert.equal(ack.success, true);
  assert.match(ack.data.message.en, /1 inverter\(s\)/);
});

test('one missed inverter answer is a hiccup; a dongle that stops after the list warns', async (t) => {
  const world = await createWorld({ dongles: [{ fixture: THREE }], timeoutMs: 100 });
  t.after(() => world.stop());
  await createAll(world);
  world.dongles[0].override(DATA, 404);
  await world.hub.cycle({ force: true });
  assert.equal(world.fake.sceneEvents.length, 0);
  world.dongles[0].override(DATA, THREE.responses[DATA]);
  await world.hub.cycle({ force: true });
  assert.equal(world.fake.sceneEvents.length, 0);

  const original = world.hub.client.get;
  world.hub.client.get = (host, protocol, endpoint) =>
    endpoint === 'getdev.cgi?device=2'
      ? original(host, protocol, endpoint)
      : Promise.reject(Object.assign(new Error('no answer'), { unreachable: true }));
  await world.hub.cycle({ force: true });
  assert.equal(world.hub.runtime.get(world.hub.config.dongles[0].id).answered, false);
  world.hub.client.get = original;
});
