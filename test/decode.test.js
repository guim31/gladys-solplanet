// -----------------------------------------------------------------------------
// Decoding of the recorded dongle answers: scales, "no value" markers, the
// night placeholder, the battery direction.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIXTURES } from './helpers/fakeDongle.js';
import {
  decodeBattery,
  decodeInverter,
  decodeMeter,
  parseInverterList,
  parseMeterInfo,
  scaled,
} from '../src/solplanet/decode.js';

const THREE = FIXTURES['v2-three-phase-meter'].responses;
const HYBRID = FIXTURES['v2-hybrid-battery'].responses;

test('a three-phase inverter reading, in SI units', () => {
  const reading = decodeInverter(THREE['getdevdata.cgi?device=2&sn=AL00TEST3P000001']);
  assert.equal(reading.power, 2878);
  assert.equal(reading.yieldToday, 55);
  assert.equal(reading.yieldTotal, 3553.9);
  assert.equal(reading.temperature, 40.4);
  assert.equal(reading.status, 'normal');
  assert.equal(reading.errorCode, 0);
  assert.deepEqual(reading.inputs[0], { voltage: 170.2, current: 0.03 });
  assert.equal(reading.inputs.length, 4);
});

test('the inverter list: model, firmware, storage models', () => {
  assert.deepEqual(parseInverterList(THREE['getdev.cgi?device=2']), [
    { serial: 'AL00TEST3P000001', model: 'ASW6000-T2', firmware: 'V610-01061-08', storage: false },
  ]);
  const [hybrid] = parseInverterList(HYBRID['getdev.cgi?device=2']);
  assert.equal(hybrid.storage, true);
});

test('the placeholder listed before sunrise is skipped', () => {
  const list = FIXTURES['v2-placeholder-night'].responses['getdev.cgi?device=2'];
  assert.deepEqual(parseInverterList(list), []);
  assert.deepEqual(parseInverterList({}), []);
  assert.deepEqual(parseInverterList({ inv: [{ isn: '../etc' }, { isn: '' }, null] }), []);
});

test('the markers of a missing value are dropped, never published', () => {
  assert.equal(scaled(0xffffffff, 1, [0xffffffff]), undefined);
  assert.equal(scaled(-32768, 0.1, [-32768]), undefined);
  assert.equal(scaled('123', 0.1), 12.3);
  assert.equal(scaled(null), undefined);
  assert.equal(scaled(''), undefined);
  const reading = decodeInverter({ pac: 0xffffffff, tmp: -32768, flg: 0xff, vpv: [0xffff] });
  assert.equal(reading.power, undefined);
  assert.equal(reading.temperature, undefined);
  assert.equal(reading.status, undefined);
  assert.equal(reading.inputs[0].voltage, undefined);
  assert.equal(decodeInverter({ flg: 9 }).status, 'unknown');
  assert.equal(decodeInverter({ flg: 2, err: 38 }).errorCode, 38);
});

test('the battery: the state says the direction, pb only the magnitude', () => {
  const battery = decodeBattery(HYBRID['getdevdata.cgi?device=4&sn=BE00TESTHY000002']);
  assert.equal(battery.soc, 64);
  assert.equal(battery.status, 'charging');
  assert.equal(battery.chargePower, 980);
  assert.equal(battery.dischargePower, 0);
  assert.equal(battery.temperature, 25.1);
  assert.equal(battery.chargeTotal, 1523);
  assert.equal(battery.dischargeTotal, 1401);
  assert.equal(battery.pvPower, 3120);
  // A negative pb while discharging, or a positive one: same result.
  for (const pb of [-750, 750]) {
    const d = decodeBattery({ soc: 50, bst: 3, pb });
    assert.equal(d.dischargePower, 750);
    assert.equal(d.chargePower, 0);
  }
  assert.deepEqual(
    [decodeBattery({ soc: 50, bst: 1, pb: 12 }).chargePower, decodeBattery({ soc: 120 }).soc],
    [0, undefined],
  );
});

test('the meter: signed grid power, kWh counters, absent or disabled meter', () => {
  assert.deepEqual(decodeMeter(THREE['getdevdata.cgi?device=3']), {
    gridPower: -381,
    importTotal: 1554.6,
    exportTotal: 1341.3,
  });
  assert.equal(decodeMeter({ pac: 10, enb: 0 }), null);
  assert.equal(decodeMeter({ flg: 0 }), null);
  assert.equal(decodeMeter({ tim: '', pac: 0, iet: 0, oet: 0, enb: '1' }), null, 'stub');
  assert.equal(decodeMeter({ pac: 10, enb: '0' }), null);
  assert.equal(decodeInverter({ pac: -5 }).power, 0);
  assert.equal(decodeMeter(null), null);
  assert.deepEqual(parseMeterInfo(THREE['getdev.cgi?device=3']), {
    serial: 'EASTRONTEST00001',
    name: 'EASTRON SDM230',
  });
  assert.deepEqual(parseMeterInfo({}), { serial: null, name: null });
});
