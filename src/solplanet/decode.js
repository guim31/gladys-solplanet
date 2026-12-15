// -----------------------------------------------------------------------------
// Decoding of the dongle answers into readings, in SI units.
//
// Field names, scales and "no value" markers follow the Home Assistant
// integration zbigniewmotyka/home-assistant-solplanet (MIT) and its maintained
// fork calvinbui/home-assistant-solplanet:
//   inverter  pac W, etd/eto 0.1 kWh, tmp 0.1 °C, vpv 0.1 V, ipv 0.01 A,
//             flg state (0 wait, 1 normal, 2 fault, 4 checking), err code;
//   battery   soc %, pb W, bst state (1 idle, 2 charging, 3 discharging,
//             4 fault), tb 0.1 °C, ebi/ebo 0.1 kWh, ppv W (PV of a hybrid);
//   meter     pac W (import +, export −), iet/oet 0.1 kWh.
// A firmware marks a missing value with the all-ones of its register
// (0xFFFF, 0xFFFFFFFF) or the signed minimum (−32768): such values are
// dropped, never published.
// -----------------------------------------------------------------------------

const U16 = 0xffff;
const U32 = 0xffffffff;
const S16_MIN = -32768;
const S16_MAX = 0x7fff;
const S32_MIN = -2147483648;
const S32_MAX = 0x7fffffff;

/** Inverter state codes (`flg`). Keys are scene filter values: permanent. */
export const INVERTER_STATES = { 0: 'waiting', 1: 'normal', 2: 'fault', 4: 'checking' };
/** Every inverter state the scene trigger offers. */
export const STATUS_KEYS = ['waiting', 'normal', 'fault', 'checking', 'offline'];
export const UNKNOWN_STATUS = 'unknown';
/** Battery state codes (`bst`). */
export const BATTERY_STATES = { 1: 'idle', 2: 'charging', 3: 'discharging', 4: 'fault' };
export const BATTERY_STATUS_KEYS = ['idle', 'charging', 'discharging', 'fault', 'unknown'];

/** A number of the answer, scaled, or undefined when absent or a marker. */
export function scaled(raw, scale = 1, markers = []) {
  const value = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
  if (typeof value !== 'number' || !Number.isFinite(value) || markers.includes(value)) {
    return undefined;
  }
  // Rounded to the resolution of the field: 0.1 × 3 is 0.30000000000000004.
  const decimals = Math.max(0, Math.round(-Math.log10(scale)));
  return Number((value * scale).toFixed(decimals));
}

const positive = (value) => (value === undefined ? undefined : Math.max(0, value));

const SERIAL = /^[A-Za-z0-9_-]{4,40}$/;

/**
 * The inverters a dongle lists (`getdev.cgi?device=2` / `invinfo.cgi`).
 * Before sunrise some dongles list a placeholder — the serial of a former
 * inverter, no model, no firmware, model type 0 — and answer 404 for its
 * data (home-assistant-solplanet#100): it is skipped.
 * @returns {Array<{ serial: string, model: string | null, firmware: string | null, storage: boolean }>}
 */
export function parseInverterList(answer) {
  const list = Array.isArray(answer?.inv) ? answer.inv : [];
  const seen = new Set();
  const inverters = [];
  for (const entry of list) {
    const serial = typeof entry?.isn === 'string' ? entry.isn.trim() : '';
    if (!SERIAL.test(serial) || seen.has(serial)) {
      continue;
    }
    const model = typeof entry.model === 'string' ? entry.model.trim() : '';
    const firmware = typeof entry.msw === 'string' ? entry.msw.trim() : '';
    if (entry.model === '' && firmware === '' && !Number(entry.mty)) {
      continue;
    }
    seen.add(serial);
    const mty = Number(entry.mty);
    inverters.push({
      serial,
      model: model || null,
      firmware: firmware || null,
      // Storage (hybrid) models: model types 11 to 20, or a "BE" serial.
      storage: (mty >= 11 && mty <= 20) || serial.startsWith('BE'),
    });
  }
  return inverters;
}

/** An inverter reading (`getdevdata.cgi?device=2&sn=` / `invdata.cgi?sn=`). */
export function decodeInverter(answer) {
  const flg = scaled(answer?.flg, 1, [0xff]);
  const vpv = Array.isArray(answer?.vpv) ? answer.vpv : [];
  const ipv = Array.isArray(answer?.ipv) ? answer.ipv : [];
  const inputs = vpv.map((voltage, index) => ({
    voltage: scaled(voltage, 0.1, [U16]),
    current: scaled(ipv[index], 0.01, [U16]),
  }));
  const error = scaled(answer?.err, 1, [U16]);
  return {
    // A few negative watts at night (own consumption): no production.
    power: positive(scaled(answer?.pac, 1, [U32, S32_MAX, S32_MIN])),
    yieldToday: scaled(answer?.etd, 0.1, [U32]),
    yieldTotal: scaled(answer?.eto, 0.1, [U32]),
    temperature: scaled(answer?.tmp, 0.1, [S16_MIN, S16_MAX, U16]),
    inputs,
    status: flg === undefined ? undefined : (INVERTER_STATES[flg] ?? UNKNOWN_STATUS),
    errorCode: error,
  };
}

/** A battery reading (`getdevdata.cgi?device=4&sn=`, V2 hybrids only). */
export function decodeBattery(answer) {
  const soc = scaled(answer?.soc, 1, [U16]);
  const power = scaled(answer?.pb, 1, [U32, S32_MAX, S32_MIN, S16_MIN]);
  const bst = scaled(answer?.bst, 1, [U16]);
  const status = bst === undefined ? undefined : (BATTERY_STATES[bst] ?? 'unknown');
  // The sign of `pb` is not documented and differs between reports: the
  // battery state says the direction, `pb` only the magnitude.
  let charge;
  let discharge;
  if (power !== undefined && status !== undefined) {
    charge = status === 'charging' ? Math.abs(power) : 0;
    discharge = status === 'discharging' ? Math.abs(power) : 0;
  }
  return {
    soc: soc !== undefined && soc >= 0 && soc <= 100 ? soc : undefined,
    chargePower: charge,
    dischargePower: discharge,
    status,
    temperature: scaled(answer?.tb, 0.1, [S16_MIN, S16_MAX, U16]),
    chargeTotal: scaled(answer?.ebi, 0.1, [U32]),
    dischargeTotal: scaled(answer?.ebo, 0.1, [U32]),
    pvPower: scaled(answer?.ppv, 1, [U32, U16]),
  };
}

/**
 * A meter reading (`getdevdata.cgi?device=3` / `emeter.cgi`), or null when
 * the dongle has no meter (no power, or the meter disabled).
 */
export function decodeMeter(answer) {
  if (!answer || typeof answer !== 'object' || Number(answer.enb) === 0) {
    return null;
  }
  const gridPower = scaled(answer.pac, 1, [U32, S32_MAX, S32_MIN]);
  if (gridPower === undefined) {
    return null;
  }
  // A dongle without meter may answer a zero-filled stub: a real meter has a
  // timestamp or a non-zero value (same check as the maintained HA fork).
  const timed = typeof answer.tim === 'string' && answer.tim.trim() !== '';
  const anyValue = ['pac', 'itd', 'otd', 'iet', 'oet'].some(
    (key) => Number(answer[key]) !== 0 && answer[key] !== undefined,
  );
  if (!timed && !anyValue) {
    return null;
  }
  return {
    gridPower,
    importTotal: scaled(answer.iet, 0.1, [U32]),
    exportTotal: scaled(answer.oet, 0.1, [U32]),
  };
}

/** What the dongle tells about its meter (`getdev.cgi?device=3` / `pwrlim.cgi`). */
export function parseMeterInfo(answer) {
  const text = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);
  const serial = text(answer?.sn);
  return {
    serial: serial && SERIAL.test(serial) ? serial : null,
    name: [text(answer?.manufactory), text(answer?.name)].filter(Boolean).join(' ') || null,
  };
}
