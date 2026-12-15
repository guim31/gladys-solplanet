// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.1+): `solar_overview`.
//
// A Solplanet system at a glance: production now and today, the grid
// exchange (when the dongle reads a meter) and the battery (hybrids) as live
// tiles bound to the device features, the 24 h curve of production and grid,
// and a short status list (exporting or importing, charging or discharging,
// inverter state, last reading).
//
// Settings: the inverter (any device of the integration: a battery or a
// meter leads to the inverter of the same dongle), and a switch for each
// optional block (chart, status list).
//
// Budget (8 components, 2 texts): a caption, up to five tiles, the chart and
// the status list — 8 at most. No button: the integration is read only.
// -----------------------------------------------------------------------------

import { WIDGET_CHART_INTERVALS, WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { FEATURE, deviceIds, statusLabel } from './devices.js';
import { WIDGET_KEY } from './hub.js';
import { TEXT, formatPower, t } from './i18n.js';

// Below this, a power is noise (standby consumption, meter rounding).
export const IDLE_W = 30;

const fit = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

function message(text, language) {
  return {
    ttl_seconds: 300,
    components: [{ type: 'text', variant: 'body', text: t(text, language) }],
  };
}

/** The inverter a widget shows: its setting, else the only one there is. */
export function resolveInverter(hub, settings) {
  const units = hub.units().filter((unit) => unit.capabilities);
  const inverters = units.filter((unit) => unit.kind === 'inverter');
  if (settings?.device) {
    const chosen = units.find((unit) => hub.idOf(unit) === settings.device);
    if (!chosen) {
      return undefined;
    }
    if (chosen.kind === 'inverter') {
      return chosen;
    }
    // A battery is keyed on its inverter's serial; a meter belongs to a dongle.
    return chosen.kind === 'battery'
      ? inverters.find((inv) => inv.platformId === chosen.platformId)
      : inverters.find((inv) => inv.dongleId === chosen.dongleId);
  }
  return inverters.length === 1 ? inverters[0] : undefined;
}

function time(at, language) {
  try {
    return new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit' }).format(at);
  } catch {
    return new Date(at).toISOString().slice(11, 16);
  }
}

/** The name the user gave the device in Gladys, else the published one. */
function nameOf(hub, unit) {
  const id = hub.idOf(unit);
  return (hub.gladys.devices ?? []).find((device) => device.external_id === id)?.name;
}

/**
 * The content of the widget for one inverter.
 * @param {object} hub
 * @param {object} inverter a unit of kind `inverter`
 * @param {object} options `{ language, showChart, showStatus }`
 */
export function buildContent(hub, inverter, { language, showChart = true, showStatus = true }) {
  const gladys = hub.gladys;
  const ids = deviceIds(gladys, 'inverter', inverter.platformId);
  // Only the devices added to Gladys: a tile bound to a feature Gladys does
  // not know stays empty.
  const units = hub.unitsOf(inverter.dongleId).filter((unit) => hub.isCreated(unit));
  const battery = units.find(
    (unit) => unit.kind === 'battery' && unit.platformId === inverter.platformId,
  );
  const meter = units.find((unit) => unit.kind === 'meter');
  const reading = inverter.reading;
  const status = inverter.online ? reading?.status : 'offline';

  const caption = [
    nameOf(hub, inverter) ?? `Solplanet ${inverter.model ?? ''} ${inverter.platformId.slice(-4)}`,
  ];
  if (status) {
    caption.push(statusLabel(status, language));
  }
  const components = [
    { type: 'text', variant: 'caption', text: fit(caption.join(' · ').replace(/\s+/g, ' '), 80) },
  ];

  if (!reading) {
    components.push({ type: 'text', variant: 'body', text: t(TEXT.noData, language) });
    return { ttl_seconds: 120, components };
  }

  const tile = (unit, key, label) => ({
    type: 'value',
    label: t(label, language),
    device_feature: deviceIds(gladys, unit.kind, unit.platformId).feature(key),
  });
  components.push(
    tile(inverter, FEATURE.POWER, TEXT.production),
    tile(inverter, FEATURE.YIELD_TODAY, TEXT.today),
  );
  if (meter) {
    components.push(tile(meter, FEATURE.GRID_POWER, TEXT.grid));
  }
  if (battery) {
    components.push({
      type: 'gauge',
      label: t(TEXT.battery, language),
      device_feature: deviceIds(gladys, 'battery', battery.platformId).feature(
        FEATURE.BATTERY_LEVEL,
      ),
    });
    const discharging = battery.reading?.status === 'discharging';
    components.push(
      tile(
        battery,
        discharging ? FEATURE.DISCHARGE_POWER : FEATURE.CHARGE_POWER,
        discharging ? TEXT.discharging : TEXT.charging,
      ),
    );
  }

  if (showChart) {
    const curves = [ids.feature(FEATURE.POWER)];
    if (meter) {
      curves.push(deviceIds(gladys, 'meter', meter.platformId).feature(FEATURE.GRID_POWER));
    }
    components.push({
      type: 'chart',
      title: t(TEXT.chart, language),
      device_features: curves,
      interval: WIDGET_CHART_INTERVALS.LAST_DAY,
      chart_type: 'line',
    });
  }

  if (showStatus) {
    const items = [];
    const grid = meter?.online ? meter.reading?.gridPower : undefined;
    if (typeof grid === 'number') {
      items.push({
        label: t(TEXT.grid, language),
        value:
          Math.abs(grid) < IDLE_W
            ? t(TEXT.balanced, language)
            : `${t(grid < 0 ? TEXT.exporting : TEXT.importing, language)} ${formatPower(grid, language)}`,
        color: grid <= -IDLE_W ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.NEUTRAL,
      });
    }
    const bat = battery?.online ? battery.reading : null;
    if (bat && typeof bat.chargePower === 'number') {
      const power = bat.chargePower - bat.dischargePower;
      items.push({
        label: t(TEXT.battery, language),
        value:
          Math.abs(power) < IDLE_W
            ? t(TEXT.resting, language)
            : `${t(power > 0 ? TEXT.charging : TEXT.discharging, language)} ${formatPower(power, language)}`,
        color: WIDGET_COLORS.INFO,
      });
    }
    if (status) {
      items.push({
        label: t(TEXT.inverter, language),
        value: fit(statusLabel(status, language), 40),
        color:
          status === 'fault'
            ? WIDGET_COLORS.DANGER
            : status === 'normal'
              ? WIDGET_COLORS.SUCCESS
              : WIDGET_COLORS.WARNING,
      });
    }
    if (inverter.at) {
      items.push({ label: t(TEXT.updated, language), value: time(inverter.at, language) });
    }
    if (items.length > 0) {
      components.push({ type: 'status', items });
    }
  }
  // The tiles and the chart are live; the status rows follow the readings.
  return { ttl_seconds: 60, components };
}

const enabled = (value) => value !== false && value !== 'false';

export const WIDGETS = {
  [WIDGET_KEY]: {
    async get(hub, { settings, language = 'en' } = {}) {
      const inverter = resolveInverter(hub, settings);
      if (!inverter) {
        return message(TEXT.pickInverter, language);
      }
      return buildContent(hub, inverter, {
        language,
        showChart: enabled(settings?.show_chart),
        showStatus: enabled(settings?.show_status),
      });
    },
  },
};
