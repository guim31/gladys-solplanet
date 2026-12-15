// -----------------------------------------------------------------------------
// The `solar_overview` widget: valid content for the core (budget, status
// rows), tiles bound to features the devices really have, the user's device
// name, the switches that hide the optional blocks.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { FIXTURES } from './helpers/fakeDongle.js';
import { createAll, createWorld } from './helpers/world.js';

const THREE = FIXTURES['v2-three-phase-meter'];
const HYBRID = FIXTURES['v2-hybrid-battery'];

async function content(world, settings, language = 'fr') {
  const ack = await world.fake.widgetGet('solar_overview', { settings, language });
  assert.equal(ack.success, true);
  return ack.data.content;
}

const featureIds = (world) =>
  new Set(world.fake.discoveredDevices.flatMap((d) => d.features.map((f) => f.external_id)));

for (const [name, fixture] of [
  ['meter', THREE],
  ['battery', HYBRID],
]) {
  test(`valid content, every tile bound to a real feature (${name})`, async (t) => {
    const world = await createWorld({ dongles: [{ fixture }] });
    t.after(() => world.stop());
    await createAll(world);
    const known = featureIds(world);
    for (const language of ['en', 'fr', 'de', 'es']) {
      const widget = await content(world, {}, language);
      assert.deepEqual(validateWidgetContent(widget), [], language);
      assert.ok(widget.components.length <= 8);
      assert.ok(widget.components.filter((c) => c.type === 'text').length <= 2);
      for (const component of widget.components) {
        for (const id of [component.device_feature, ...(component.device_features ?? [])]) {
          if (id) {
            assert.ok(known.has(id), `${id} is not a published feature`);
          }
        }
      }
    }
  });
}

test('the battery and the meter lead to the inverter; a gauge for the battery', async (t) => {
  const world = await createWorld({ dongles: [{ fixture: HYBRID }] });
  t.after(() => world.stop());
  await createAll(world);
  const battery = world.gladys.externalIds('battery', 'BE00TESTHY000002').device;
  const widget = await content(world, { device: battery });
  assert.ok(widget.components.some((c) => c.type === 'gauge'));
  const status = widget.components.find((c) => c.type === 'status');
  assert.ok(status.items.some((item) => /^Charge \d+ W$/.test(item.value)));
});

test("the caption shows the user's name of the device", async (t) => {
  const world = await createWorld({ dongles: [{ fixture: THREE }] });
  t.after(() => world.stop());
  await createAll(world);
  const device = world.fake.discoveredDevices.find((d) => d.external_id.includes('inverter'));
  await world.fake.deviceUpdated({ ...device, name: 'Toit sud' });
  const widget = await content(world, { device: device.external_id });
  assert.match(widget.components[0].text, /^Toit sud · Normal/);
});

test('the chart and the status list can be hidden', async (t) => {
  const world = await createWorld({ dongles: [{ fixture: THREE }] });
  t.after(() => world.stop());
  await createAll(world);
  const widget = await content(world, { show_chart: false, show_status: false });
  assert.ok(!widget.components.some((c) => c.type === 'chart' || c.type === 'status'));
  assert.deepEqual(validateWidgetContent(widget), []);
});

test('no inverter chosen among several: a message', async (t) => {
  const world = await createWorld({ dongles: [{ fixture: THREE }, { fixture: HYBRID }] });
  t.after(() => world.stop());
  const widget = await content(world, {}, 'en');
  assert.match(widget.components[0].text, /Choose a Solplanet inverter/);
});
