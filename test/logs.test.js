// -----------------------------------------------------------------------------
// Quiet logs: a normal reading cycle writes nothing at info; a failure that
// lasts is one warning, its end one info line.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIXTURES } from './helpers/fakeDongle.js';
import { createAll, createWorld } from './helpers/world.js';

const THREE = FIXTURES['v2-three-phase-meter'];
const DATA = 'getdevdata.cgi?device=2&sn=AL00TEST3P000001';

/** Capture what the SDK loggers write, at a given level. */
function captureLogs(t, level) {
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = level;
  const lines = [];
  const record = (...args) => lines.push(args.map(String).join(' '));
  t.mock.method(console, 'log', record);
  t.mock.method(console, 'error', record);
  t.after(() => {
    process.env.LOG_LEVEL = previous;
  });
  return lines;
}

test('a normal cycle writes nothing at info', async (t) => {
  const lines = captureLogs(t, 'info');
  const world = await createWorld({ dongles: [{ fixture: THREE }] });
  t.after(() => world.stop());
  await createAll(world);
  assert.ok(
    lines.some((line) => line.includes('[INFO]')),
    'the start is logged',
  );
  lines.length = 0;
  for (let i = 0; i < 3; i += 1) {
    world.dongles[0].patch(DATA, { pac: 1000 + i * 100 });
    await world.hub.cycle({ force: true });
    await world.hub.updateConnectionStatus();
    await world.fake.widgetGet('solar_overview', { settings: {}, language: 'fr' });
  }
  assert.deepEqual(lines, []);
});

test('a failure that lasts: one warning, then one info line when it ends', async (t) => {
  const lines = captureLogs(t, 'info');
  const world = await createWorld({ dongles: [{ fixture: THREE }] });
  t.after(() => world.stop());
  await createAll(world);
  lines.length = 0;
  world.dongles[0].override('getdev.cgi?device=2', 500);
  for (let i = 0; i < 2; i += 1) {
    await world.hub.cycle({ force: true });
  }
  // One warning, and the inverter going offline (lifecycle): nothing more on
  // the second failed cycle.
  assert.equal(lines.length, 2, lines.join(' | '));
  assert.match(lines[0], /WARN.*Dongle 127\.0\.0\.1 getdev\.cgi: HTTP 500/);
  assert.match(lines[1], /INFO.*state normal -> offline/);
  lines.length = 0;
  world.dongles[0].override('getdev.cgi?device=2', THREE.responses['getdev.cgi?device=2']);
  await world.hub.cycle({ force: true });
  assert.equal(lines.length, 2, lines.join(' | '));
  assert.match(lines[0], /INFO.*answers again/);
  assert.match(lines[1], /INFO.*state offline -> normal/);
});
