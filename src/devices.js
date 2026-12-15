// -----------------------------------------------------------------------------
// The Gladys devices of a Solplanet system, and the states of a reading.
//
// Up to three kinds of device per dongle:
//   - one `inverter:<inverter serial>` per inverter the dongle lists;
//   - one `battery:<inverter serial>` per hybrid inverter with a battery;
//   - one `meter:<meter serial>` when the dongle reads an energy meter (the
//     first inverter's serial when the dongle does not tell the meter's).
// The ids never depend on the address of the dongle: a new IP keeps the
// devices, their history and their scenes.
//
// The features follow what the dongle answered the first time, kept in
// /data (src/store.js): a feature never disappears because a reading at
// night came back empty.
//
// The container polls by itself (src/hub.js): every device is published with
// `should_poll: false`, so the core never adds reads of its own.
//
// Energy: the total production is an `energy-production-sensor/index`; the
// meter counters are `grid-sensor` indexes, never `energy-sensor` ones, so
// the Solplanet meter is not counted as a consumer next to the household meter.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as C,
  DEVICE_FEATURE_TYPES as T,
  DEVICE_FEATURE_UNITS as U,
} from '@gladysassistant/integration-sdk';
import { BATTERY_LABELS, NAMES, STATUS_LABELS } from './i18n.js';

// Feature keys: part of the external ids, permanent.
export const FEATURE = {
  POWER: 'power',
  PV_POWER: 'pv_power',
  YIELD_TODAY: 'yield_today',
  YIELD_TOTAL: 'yield_total',
  PV_VOLTAGE: (n) => `pv${n}_voltage`,
  PV_CURRENT: (n) => `pv${n}_current`,
  TEMPERATURE: 'temperature',
  STATUS: 'status',
  ONLINE: 'online',
  BATTERY_LEVEL: 'battery_level',
  CHARGE_POWER: 'charge_power',
  DISCHARGE_POWER: 'discharge_power',
  CHARGE_TOTAL: 'charge_total',
  DISCHARGE_TOTAL: 'discharge_total',
  GRID_POWER: 'grid_power',
  IMPORT_TOTAL: 'import_total',
  EXPORT_TOTAL: 'export_total',
};

// Cumulative counters: never published at 0 nor lower than the last value (a
// dongle restarting answers zeros for a moment, and the energy pipeline would
// read a drop as a negative production).
export const INDEX_FEATURES = [
  FEATURE.YIELD_TOTAL,
  FEATURE.CHARGE_TOTAL,
  FEATURE.DISCHARGE_TOTAL,
  FEATURE.IMPORT_TOTAL,
  FEATURE.EXPORT_TOTAL,
];

const INDEX_MAX = 100000000;
// Residential Solplanet inverters go up to 15 kW AC (three-phase), and PV
// arrays may be oversized: display bounds, the core never enforces them.
export const MAX_POWER = 30000;

/** The external ids of a device: `kind` is inverter, battery or meter. */
export const deviceIds = (gladys, kind, platformId) => gladys.externalIds(kind, platformId);

/** What a first reading shows: kept in /data. */
export function capabilitiesOf(kind, reading) {
  const has = (key) => reading?.[key] !== undefined;
  if (kind === 'inverter') {
    return {
      // Inputs up to the last one with a voltage (a stub answers none).
      inputs: (reading?.inputs ?? []).reduce(
        (count, input, index) => (input.voltage === undefined ? count : index + 1),
        0,
      ),
      temperature: has('temperature'),
      status: has('status'),
      pvPower: has('pvPower'),
    };
  }
  if (kind === 'battery') {
    return {
      temperature: has('temperature'),
      totals: has('chargeTotal') && has('dischargeTotal'),
      status: has('status'),
    };
  }
  return { importTotal: has('importTotal'), exportTotal: has('exportTotal') };
}

/** Merge capabilities: what was shown once stays (a feature never vanishes). */
export function mergeCapabilities(previous, next) {
  if (!previous) {
    return next;
  }
  return Object.fromEntries(
    Object.keys({ ...previous, ...next }).map((key) => [
      key,
      key === 'inputs'
        ? Math.max(previous.inputs ?? 0, next.inputs ?? 0)
        : Boolean(previous[key] || next[key]),
    ]),
  );
}

const tail = (serial) => String(serial).slice(-4);

/** The device name, as published (the user can rename it in Gladys). */
export function deviceName(unit, language) {
  const names = NAMES[language] ?? NAMES.en;
  if (unit.kind === 'inverter') {
    return `Solplanet ${unit.model ?? names.inverter_device} ${tail(unit.platformId)}`;
  }
  if (unit.kind === 'battery') {
    return `Solplanet ${names.battery_device} ${tail(unit.platformId)}`;
  }
  return `Solplanet ${unit.name ?? names.meter_device}`;
}

const sensor = (key, name, category, type, unit, min, max) => ({
  key,
  name,
  category,
  type,
  ...(unit === undefined ? {} : { unit }),
  min,
  max,
  read_only: true,
  has_feedback: false,
  keep_history: true,
});

/**
 * The feature specs of a device, in display order.
 * @param {object} unit `{ kind, platformId, capabilities, ... }`
 * @returns {Array<object>} `{ key, ...feature fields without external_id }`
 */
export function featureSpecs(unit, language) {
  const names = NAMES[language] ?? NAMES.en;
  const caps = unit.capabilities ?? {};
  const specs = [];
  if (unit.kind === 'inverter') {
    specs.push(
      sensor(
        FEATURE.POWER,
        names.power,
        C.ENERGY_PRODUCTION_SENSOR,
        T.ENERGY_PRODUCTION_SENSOR.POWER,
        U.WATT,
        0,
        MAX_POWER,
      ),
    );
    if (caps.pvPower) {
      specs.push(
        sensor(
          FEATURE.PV_POWER,
          names.pv_power,
          C.ENERGY_PRODUCTION_SENSOR,
          T.ENERGY_PRODUCTION_SENSOR.POWER,
          U.WATT,
          0,
          MAX_POWER,
        ),
      );
    }
    specs.push(
      sensor(
        FEATURE.YIELD_TODAY,
        names.yield_today,
        C.ENERGY_PRODUCTION_SENSOR,
        T.ENERGY_PRODUCTION_SENSOR.DAILY_PRODUCTION,
        U.KILOWATT_HOUR,
        0,
        1000,
      ),
      sensor(
        FEATURE.YIELD_TOTAL,
        names.yield_total,
        C.ENERGY_PRODUCTION_SENSOR,
        T.ENERGY_PRODUCTION_SENSOR.INDEX,
        U.KILOWATT_HOUR,
        0,
        INDEX_MAX,
      ),
    );
    for (let n = 1; n <= (caps.inputs ?? 0); n += 1) {
      specs.push(
        sensor(
          FEATURE.PV_VOLTAGE(n),
          names.pv_voltage(n),
          C.ENERGY_SENSOR,
          T.ENERGY_SENSOR.VOLTAGE,
          U.VOLT,
          0,
          1500,
        ),
        sensor(
          FEATURE.PV_CURRENT(n),
          names.pv_current(n),
          C.ENERGY_SENSOR,
          T.ENERGY_SENSOR.CURRENT,
          U.AMPERE,
          0,
          100,
        ),
      );
    }
    if (caps.temperature) {
      specs.push(
        sensor(
          FEATURE.TEMPERATURE,
          names.inverter_temperature,
          C.DEVICE_TEMPERATURE_SENSOR,
          T.SENSOR.DECIMAL,
          U.CELSIUS,
          -40,
          120,
        ),
      );
    }
    if (caps.status) {
      // A text: min/max are NOT NULL in the core, 0/0 like Zigbee2MQTT.
      specs.push(sensor(FEATURE.STATUS, names.status, C.TEXT, T.TEXT.TEXT, undefined, 0, 0));
    }
    specs.push(sensor(FEATURE.ONLINE, names.online, C.INPUT, T.INPUT.BINARY, undefined, 0, 1));
    return specs;
  }

  if (unit.kind === 'battery') {
    specs.push(
      sensor(
        FEATURE.BATTERY_LEVEL,
        names.battery_level,
        C.BATTERY_STORAGE,
        T.BATTERY_STORAGE.BATTERY_LEVEL,
        U.PERCENT,
        0,
        100,
      ),
      sensor(
        FEATURE.CHARGE_POWER,
        names.charge_power,
        C.BATTERY_STORAGE,
        T.BATTERY_STORAGE.CHARGE_POWER,
        U.WATT,
        0,
        MAX_POWER,
      ),
      sensor(
        FEATURE.DISCHARGE_POWER,
        names.discharge_power,
        C.BATTERY_STORAGE,
        T.BATTERY_STORAGE.DISCHARGE_POWER,
        U.WATT,
        0,
        MAX_POWER,
      ),
    );
    if (caps.totals) {
      specs.push(
        sensor(
          FEATURE.CHARGE_TOTAL,
          names.charge_total,
          C.BATTERY_STORAGE,
          T.BATTERY_STORAGE.CHARGE_INDEX,
          U.KILOWATT_HOUR,
          0,
          INDEX_MAX,
        ),
        sensor(
          FEATURE.DISCHARGE_TOTAL,
          names.discharge_total,
          C.BATTERY_STORAGE,
          T.BATTERY_STORAGE.DISCHARGE_INDEX,
          U.KILOWATT_HOUR,
          0,
          INDEX_MAX,
        ),
      );
    }
    if (caps.temperature) {
      specs.push(
        sensor(
          FEATURE.TEMPERATURE,
          names.battery_temperature,
          C.DEVICE_TEMPERATURE_SENSOR,
          T.SENSOR.DECIMAL,
          U.CELSIUS,
          -40,
          100,
        ),
      );
    }
    if (caps.status) {
      specs.push(
        sensor(FEATURE.STATUS, names.battery_status, C.TEXT, T.TEXT.TEXT, undefined, 0, 0),
      );
    }
    return specs;
  }

  // Meter: signed power, symmetric bounds (a gauge needs them).
  specs.push(
    sensor(
      FEATURE.GRID_POWER,
      names.grid_power,
      C.GRID_SENSOR,
      T.GRID_SENSOR.POWER,
      U.WATT,
      -MAX_POWER,
      MAX_POWER,
    ),
  );
  if (caps.importTotal) {
    specs.push(
      sensor(
        FEATURE.IMPORT_TOTAL,
        names.import_total,
        C.GRID_SENSOR,
        T.GRID_SENSOR.INPUT_INDEX,
        U.KILOWATT_HOUR,
        0,
        INDEX_MAX,
      ),
    );
  }
  if (caps.exportTotal) {
    specs.push(
      sensor(
        FEATURE.EXPORT_TOTAL,
        names.export_total,
        C.GRID_SENSOR,
        T.GRID_SENSOR.OUTPUT_INDEX,
        U.KILOWATT_HOUR,
        0,
        INDEX_MAX,
      ),
    );
  }
  return specs;
}

/**
 * The Gladys device of a unit (inverter, battery or meter).
 * @param {object} gladys
 * @param {object} unit
 * @param {string} language
 */
export function buildDevice(gladys, unit, language) {
  const ids = deviceIds(gladys, unit.kind, unit.platformId);
  const params = [];
  if (unit.model) {
    params.push({ name: 'MODEL', value: unit.model });
  }
  if (unit.firmware) {
    params.push({ name: 'FIRMWARE', value: unit.firmware });
  }
  return {
    name: deviceName(unit, language),
    external_id: ids.device,
    // The container reads the dongle on its own timer (src/hub.js).
    should_poll: false,
    params,
    features: featureSpecs(unit, language).map(({ key, ...feature }) => ({
      ...feature,
      external_id: ids.feature(key),
    })),
  };
}

/**
 * The states of a reading: only the features of the device, only finite
 * values; the cumulative counters only when positive and not lower than the
 * last one published (`lastIndex`).
 * @param {object} gladys
 * @param {object} unit
 * @param {object | null} reading null when the device does not answer
 * @param {object} options
 * @param {boolean} options.online
 * @param {string} options.language
 * @param {(key: string) => number | undefined} [options.lastIndex]
 */
export function statesOf(gladys, unit, reading, { online, language, lastIndex = () => undefined }) {
  const ids = deviceIds(gladys, unit.kind, unit.platformId);
  const keys = new Set(featureSpecs(unit, language).map((spec) => spec.key));
  const states = [];
  const push = (key, value) => {
    if (!keys.has(key) || typeof value !== 'number' || !Number.isFinite(value)) {
      return;
    }
    if (INDEX_FEATURES.includes(key)) {
      const last = lastIndex(key);
      if (value <= 0 || (last !== undefined && value < last)) {
        return;
      }
    }
    states.push({ device_feature_external_id: ids.feature(key), state: value });
  };
  const pushText = (key, text) => {
    if (keys.has(key) && text) {
      states.push({ device_feature_external_id: ids.feature(key), text });
    }
  };

  if (unit.kind === 'inverter') {
    push(FEATURE.ONLINE, online ? 1 : 0);
    if (!online) {
      pushText(FEATURE.STATUS, statusLabel('offline', language));
      // A sleeping inverter produces nothing: the tiles and curves must not
      // keep the last value of the evening until sunrise.
      push(FEATURE.POWER, 0);
      push(FEATURE.PV_POWER, 0);
    }
  }
  if (!reading || !online) {
    return states;
  }
  if (unit.kind === 'inverter') {
    push(FEATURE.POWER, reading.power);
    push(FEATURE.PV_POWER, reading.pvPower);
    push(FEATURE.YIELD_TODAY, reading.yieldToday);
    push(FEATURE.YIELD_TOTAL, reading.yieldTotal);
    reading.inputs.forEach((input, index) => {
      push(FEATURE.PV_VOLTAGE(index + 1), input.voltage);
      push(FEATURE.PV_CURRENT(index + 1), input.current);
    });
    push(FEATURE.TEMPERATURE, reading.temperature);
    if (reading.status) {
      pushText(FEATURE.STATUS, statusText(reading, language));
    }
  } else if (unit.kind === 'battery') {
    push(FEATURE.BATTERY_LEVEL, reading.soc);
    push(FEATURE.CHARGE_POWER, reading.chargePower);
    push(FEATURE.DISCHARGE_POWER, reading.dischargePower);
    push(FEATURE.CHARGE_TOTAL, reading.chargeTotal);
    push(FEATURE.DISCHARGE_TOTAL, reading.dischargeTotal);
    push(FEATURE.TEMPERATURE, reading.temperature);
    if (reading.status) {
      pushText(FEATURE.STATUS, batteryLabel(reading.status, language));
    }
  } else {
    push(FEATURE.GRID_POWER, reading.gridPower);
    push(FEATURE.IMPORT_TOTAL, reading.importTotal);
    push(FEATURE.EXPORT_TOTAL, reading.exportTotal);
  }
  return states;
}

/** The label of an inverter state in a language. */
export function statusLabel(status, language) {
  const labels = STATUS_LABELS[language] ?? STATUS_LABELS.en;
  return labels[status] ?? labels.unknown;
}

/** The state of an inverter as its text feature shows it: with the error code. */
export function statusText(reading, language) {
  const label = statusLabel(reading.status, language);
  return reading.errorCode ? `${label} (${reading.errorCode})` : label;
}

/** The label of a battery state in a language. */
export function batteryLabel(status, language) {
  const labels = BATTERY_LABELS[language] ?? BATTERY_LABELS.en;
  return labels[status] ?? labels.unknown;
}
