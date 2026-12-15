// -----------------------------------------------------------------------------
// Configuration: defaults (mirroring the manifest `config_schema`) and
// normalization of what the Gladys form sends (strings, empty values).
// test/manifest.test.js keeps both sides in sync.
// -----------------------------------------------------------------------------

import { parseAddress } from './solplanet/client.js';

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

// Seconds between two reads. 60 s is what the Home Assistant integration
// uses and recommends: the dongle is small, and the Solplanet app reads it too.
export const INTERVALS = ['30', '60', '120', '300'];

export const DEFAULT_CONFIG = {
  hosts: '',
  interval: '60',
  language: 'fr',
};

const list = (value) =>
  String(value ?? '')
    .split(/[,;\s]+/)
    .map((item) => item.trim())
    .filter(Boolean);

const pick = (value, allowed, fallback) => {
  const text = value === undefined || value === null ? '' : String(value).trim();
  return allowed.includes(text) ? text : fallback;
};

/**
 * @param {object} [raw] the config Gladys sends
 * @returns {{
 *   dongles: Array<{ id: string, address: object }>,
 *   invalidHosts: string[],
 *   intervalMs: number,
 *   language: string,
 * }}
 */
export function normalizeConfig(raw = {}) {
  const config = { ...DEFAULT_CONFIG, ...(raw ?? {}) };
  const dongles = [];
  const invalidHosts = [];
  for (const input of list(config.hosts)) {
    const address = parseAddress(input);
    if (!address) {
      invalidHosts.push(input);
      continue;
    }
    if (!dongles.some((dongle) => dongle.id === address.key)) {
      dongles.push({ id: address.key, address });
    }
  }
  return {
    dongles,
    invalidHosts,
    intervalMs: Number(pick(config.interval, INTERVALS, DEFAULT_CONFIG.interval)) * 1000,
    language: pick(config.language, LANGUAGES, DEFAULT_CONFIG.language),
  };
}

/** True when there is something to read. */
export const isConfigured = (config) => Boolean(config?.dongles.length);
