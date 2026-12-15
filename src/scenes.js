// -----------------------------------------------------------------------------
// Scene actions (manifest `scene_actions`, Gladys 5.1+).
//
// `get_solar_summary`: the last reading of an inverter (with its battery and
// the meter of its dongle) as scene variables, and a ready-made sentence in
// the language of the configuration — for "every evening at 21:00, send me
// today's production" — without a single extra call to the dongle.
// A scene action does not receive the user's language: the sentence follows
// the `language` field of the configuration.
//
// The trigger `inverter_status_changed` is fired by the hub (src/hub.js) on
// each change of the inverter state (normal, fault, offline...): a text state
// Gladys cannot trigger a scene on by itself.
// -----------------------------------------------------------------------------

import { ActionFailure, TEXT, formatEnergy, formatPower } from './i18n.js';
import { IDLE_W, resolveInverter } from './widgets.js';

export const SUMMARY_ACTION = 'get_solar_summary';

/** The figures of an inverter's system, from the last readings. */
export function summaryOf(hub, inverter) {
  const units = hub.unitsOf(inverter.dongleId);
  const battery = units.find(
    (unit) => unit.kind === 'battery' && unit.platformId === inverter.platformId,
  );
  const meter = units.find((unit) => unit.kind === 'meter');
  const online = Boolean(inverter.online);
  return {
    online,
    power: online ? (inverter.reading.power ?? 0) : 0,
    yieldToday: inverter.reading.yieldToday ?? 0,
    gridPower: meter?.online ? (meter.reading?.gridPower ?? null) : null,
    batteryLevel: battery?.reading?.soc ?? null,
  };
}

/** The sentence of a summary, in a language. */
export function summaryText(summary, language) {
  const parts = {
    power: formatPower(summary.power, language),
    today: formatEnergy(summary.yieldToday, language),
  };
  if (typeof summary.gridPower === 'number') {
    const grid = summary.gridPower;
    parts.grid =
      Math.abs(grid) < IDLE_W
        ? TEXT.balanced[language].toLowerCase()
        : `${(grid < 0 ? TEXT.exporting : TEXT.importing)[language].toLowerCase()} ${formatPower(grid, language)}`;
  }
  if (typeof summary.batteryLevel === 'number') {
    parts.battery = `${Math.round(summary.batteryLevel)} %`;
  }
  return TEXT.summary[language](parts);
}

export const SCENE_ACTIONS = {
  async [SUMMARY_ACTION](hub, { fields }) {
    const inverter = fields?.device ? resolveInverter(hub, { device: fields.device }) : undefined;
    if (!inverter) {
      throw new ActionFailure(TEXT.unknownInverter);
    }
    if (!inverter.reading) {
      throw new ActionFailure(TEXT.noReading);
    }
    const summary = summaryOf(hub, inverter);
    return {
      summary: summaryText(summary, hub.config.language),
      online: summary.online,
      power: summary.power,
      yield_today: summary.yieldToday,
      grid_power: summary.gridPower ?? 0,
      battery_level: summary.batteryLevel ?? 0,
    };
  },
};
