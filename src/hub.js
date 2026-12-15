// -----------------------------------------------------------------------------
// The Solplanet hub: reads every configured dongle, publishes the devices it
// serves (inverters, batteries, meter) and their states, and serves the
// widget, the scene action and the "Test the connection" action from what it
// read.
//
// Refreshing: the container polls by itself, on its own timer (30 s to
// 5 min). The devices are published with `should_poll: false`: the core does
// not reliably poll external devices (GladysAssistant/Gladys#3198), and the
// dongle should not be read twice. `onPoll` stays as a fallback, skipped
// while the timer is on time.
//
// What is read: the dongles not detected yet (to publish their devices), and
// the dongles one device of which the user added to Gladys — the core drops
// the states of a device it does not know. One request at a time per dongle
// (src/solplanet/client.js).
//
// Night: a solar-only inverter sleeps, and its dongle often with it. Its
// devices go "Offline" (badge `unreachable`), the connection status stays
// true as soon as a device is known (otherwise the configuration screen
// would complain every night), and the devices come back from /data after a
// restart.
//
// Logs: the lifecycle at info (start, a device found, a dongle lost and
// back, one line per user action), everything per cycle at debug. A failure
// that lasts is one warning, its end one info line (src/issues.js).
// -----------------------------------------------------------------------------

import { DEVICE_TRANSPORTS, createLogger } from '@gladysassistant/integration-sdk';
import { isConfigured } from './config.js';
import {
  buildDevice,
  capabilitiesOf,
  deviceIds,
  INDEX_FEATURES,
  mergeCapabilities,
  statesOf,
  statusLabel,
} from './devices.js';
import { ActionFailure, TEXT, perLanguage } from './i18n.js';
import { createIssueLog } from './issues.js';
import { DongleError, ENDPOINTS, createDongleClient } from './solplanet/client.js';
import {
  decodeBattery,
  decodeInverter,
  decodeMeter,
  parseInverterList,
  parseMeterInfo,
} from './solplanet/decode.js';

export const WIDGET_KEY = 'solar_overview';
export const STATUS_TRIGGER = 'inverter_status_changed';
// A value that does not change is published again at least this often, so
// Gladys never shows "no recent value" (48 h) on a stable counter.
export const HEARTBEAT_MS = 6 * 60 * 60 * 1000;
// Consecutive refusals of a known protocol before the dongle is probed again
// (a firmware update may move it from port 8484 to HTTPS).
const REDETECT_AFTER = 3;
const STORE_VERSION = 1;

/** A reading worth publishing: the dongle may answer an empty stub. */
const hasData = (reading) =>
  reading.power !== undefined || reading.status !== undefined || reading.yieldToday !== undefined;

/** The last characters of a serial, enough to tell devices apart in a log. */
export const tail = (serial) => `…${String(serial).slice(-4)}`;

export class SolplanetHub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake)
   * @param {object} options.store src/store.js
   * @param {object} [options.client] src/solplanet/client.js
   * @param {boolean} [options.timers] run the polling timer (tests turn it off)
   * @param {() => number} [options.now]
   * @param {object} [options.logger]
   * @param {number} [options.periodMs] polling period (tests)
   */
  constructor({ gladys, store, client, timers = true, now = () => Date.now(), logger, periodMs }) {
    this.gladys = gladys;
    this.store = store;
    this.client = client ?? createDongleClient();
    this.timersEnabled = timers;
    this.now = now;
    this.forcedPeriodMs = periodMs;
    this.logger = logger ?? createLogger({ name: 'solplanet' });
    this.issues = createIssueLog(this.logger);
    this.config = null;
    /** What is known of each dongle, persisted: dongleId → record. */
    this.records = new Map();
    /** The last value of each cumulative counter: device external id → { key: value }. */
    this.indexes = {};
    /** What the last read gave: dongleId → { answered, at, error, refusals, readings }. */
    this.runtime = new Map();
    /** The last inverter state seen: device external id → status key. */
    this.lastStatus = new Map();
    /** Consecutive cycles an inverter was offline: device external id → count. */
    this.offlineStreak = new Map();
    this.lastPolledAt = new Map();
    this.inFlight = new Map();
    this.timer = null;
    this.lastDevicesJson = null;
    this.lastTransports = new Map();
    this.lastConnection = null;
    this.stopped = false;
  }

  // --- Lifecycle --------------------------------------------------------------

  async start(config) {
    const saved = await this.store.load();
    if (saved.version === STORE_VERSION) {
      for (const [id, record] of Object.entries(saved.dongles ?? {})) {
        this.records.set(id, record);
      }
      this.indexes = saved.indexes ?? {};
    }
    await this.reconfigure(config, { initial: true });
  }

  async reconfigure(config, { initial = false } = {}) {
    this.config = config;
    for (const host of config.invalidHosts) {
      this.logger.warn(`Ignored address "${host}": not an IP address or a host name`);
    }
    const summary = `${config.dongles.length} dongle(s), every ${config.intervalMs / 1000} s`;
    this.logger.info(initial ? `Configuration: ${summary}` : `New configuration: ${summary}`);
    this.lastDevicesJson = null;
    await this.publishDevices();
    this.stopped = false;
    this.lastPolledAt.clear();
    await this.cycle({ force: true });
    this.schedule();
    await this.updateConnectionStatus();
  }

  /** A reconnection: Gladys may have restarted and lost the published states. */
  async resync() {
    this.lastDevicesJson = null;
    this.lastTransports.clear();
    this.lastConnection = null;
    this.gladys.forgetPublishedStates?.();
    await this.publishDevices();
    for (const dongle of this.dongles()) {
      await this.publishDongle(dongle);
    }
    await this.updateConnectionStatus();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.timer = null;
    return this.store.flush();
  }

  // --- Dongles and units ------------------------------------------------------

  dongles() {
    return this.config?.dongles ?? [];
  }

  periodMs() {
    return this.forcedPeriodMs ?? this.config.intervalMs;
  }

  /**
   * The devices a dongle serves, from what it answered so far.
   * @returns {Array<object>} units `{ kind, platformId, dongleId, capabilities, ... }`
   */
  unitsOf(dongleId) {
    const record = this.records.get(dongleId);
    if (!record) {
      return [];
    }
    const runtime = this.runtime.get(dongleId);
    const units = [];
    for (const [serial, inverter] of Object.entries(record.inverters ?? {})) {
      const reading = runtime?.readings?.[`inverter:${serial}`];
      units.push({
        kind: 'inverter',
        platformId: serial,
        dongleId,
        model: inverter.model,
        firmware: inverter.firmware,
        capabilities: inverter.capabilities,
        reading: reading?.value ?? null,
        online: Boolean(reading?.online),
        at: reading?.at ?? null,
      });
      if (inverter.battery) {
        const battery = runtime?.readings?.[`battery:${serial}`];
        units.push({
          kind: 'battery',
          platformId: serial,
          dongleId,
          capabilities: inverter.battery.capabilities,
          reading: battery?.value ?? null,
          online: Boolean(battery?.online),
          at: battery?.at ?? null,
        });
      }
    }
    if (record.meter) {
      const meter = runtime?.readings?.meter;
      units.push({
        kind: 'meter',
        platformId: record.meter.platformId,
        dongleId,
        name: record.meter.name,
        capabilities: record.meter.capabilities,
        reading: meter?.value ?? null,
        online: Boolean(meter?.online),
        at: meter?.at ?? null,
      });
    }
    return units;
  }

  /** Every unit of the configured dongles, one per device id. */
  units() {
    const seen = new Set();
    const units = [];
    for (const dongle of this.dongles()) {
      for (const unit of this.unitsOf(dongle.id)) {
        const id = this.idOf(unit);
        if (!seen.has(id)) {
          seen.add(id);
          units.push(unit);
        }
      }
    }
    return units;
  }

  idOf(unit) {
    return deviceIds(this.gladys, unit.kind, unit.platformId).device;
  }

  findUnit(externalId) {
    return this.units().find((unit) => this.idOf(unit) === externalId);
  }

  isCreated(unit) {
    const id = this.idOf(unit);
    return (this.gladys.devices ?? []).some((device) => device.external_id === id);
  }

  // --- Polling ----------------------------------------------------------------

  schedule() {
    clearTimeout(this.timer);
    this.timer = null;
    if (!this.timersEnabled || this.stopped || this.dongles().length === 0) {
      return;
    }
    this.timer = setTimeout(async () => {
      this.timer = null;
      try {
        await this.cycle();
        await this.updateConnectionStatus();
      } catch (err) {
        this.logger.error(`Polling cycle failed (${err.message})`);
      } finally {
        this.schedule();
      }
    }, this.periodMs());
    this.timer.unref?.();
  }

  /** One cycle: every dongle due, together. Errors are logged, never thrown. */
  async cycle({ force = false } = {}) {
    if (this.gladys.connected === false) {
      this.logger.debug('Gladys unreachable: poll skipped');
      return;
    }
    const due = this.dongles().filter((dongle) => {
      const units = this.unitsOf(dongle.id);
      return force || units.length === 0 || units.some((unit) => this.isCreated(unit));
    });
    await Promise.all(due.map((dongle) => this.pollDongle(dongle, { force }).catch(() => {})));
  }

  /** The core's onPoll (fallback): skipped while the timer is on time. */
  async pollFromCore(device) {
    const unit = this.findUnit(device.external_id);
    if (!unit) {
      this.logger.debug(`onPoll ignored for ${device.external_id}: not configured`);
      return;
    }
    const dongle = this.dongles().find((d) => d.id === unit.dongleId);
    await this.pollDongle(dongle, { minGap: 0.9 });
  }

  /**
   * Read one dongle and publish what it gives, unless it was read less than
   * `minGap` periods ago. A read in progress is shared.
   */
  async pollDongle(dongle, { force = false, minGap = 0.5 } = {}) {
    const running = this.inFlight.get(dongle.id);
    if (running) {
      return running;
    }
    const last = this.lastPolledAt.get(dongle.id);
    if (!force && last !== undefined && this.now() - last < this.periodMs() * minGap) {
      this.logger.debug(`Dongle ${dongle.address.host}: read ${this.now() - last} ms ago, skipped`);
      return undefined;
    }
    this.lastPolledAt.set(dongle.id, this.now());
    const run = this.readDongle(dongle).finally(() => this.inFlight.delete(dongle.id));
    this.inFlight.set(dongle.id, run);
    return run;
  }

  /** The protocol of a dongle: the one kept, or found now. */
  async protocolOf(dongle) {
    const record = this.records.get(dongle.id);
    if (record?.protocol) {
      return record.protocol;
    }
    const protocol = await this.client.detect(dongle.address);
    const updated = { inverters: {}, meter: null, ...record, protocol };
    this.records.set(dongle.id, updated);
    this.logger.info(
      `Dongle ${dongle.address.host}: API ${protocol.api} over ${protocol.scheme} on port ${protocol.port}`,
    );
    this.saveStore();
    return protocol;
  }

  async readDongle(dongle) {
    const host = dongle.address.host;
    const runtime = this.runtime.get(dongle.id) ?? { readings: {}, refusals: 0 };
    this.runtime.set(dongle.id, runtime);
    let readings;
    try {
      const protocol = await this.protocolOf(dongle);
      try {
        readings = await this.readAll(dongle, protocol);
      } catch (err) {
        if (!(err instanceof DongleError)) {
          throw err;
        }
        runtime.refusals += 1;
        if (runtime.refusals < REDETECT_AFTER) {
          throw err;
        }
        // The protocol kept no longer answers: probe again.
        delete this.records.get(dongle.id).protocol;
        readings = await this.readAll(dongle, await this.protocolOf(dongle));
      }
    } catch (err) {
      runtime.answered = false;
      runtime.error = err;
      const detail = err.message.startsWith(host) ? err.message : `${host}: ${err.message}`;
      this.issues.fail(dongle.id, `Dongle ${detail}`);
      for (const key of Object.keys(runtime.readings)) {
        runtime.readings[key] = { ...runtime.readings[key], online: false };
      }
      await this.publishDongle(dongle).catch(() => {});
      throw err;
    }
    runtime.refusals = 0;
    runtime.answered = true;
    runtime.error = null;
    runtime.at = this.now();
    this.issues.ok(dongle.id, `Dongle ${host}: answers again`);
    await this.accept(dongle, readings);
  }

  /**
   * Every request of one cycle, in sequence: the inverter list, each
   * inverter, each battery of a hybrid, the meter.
   * @returns {Promise<{ inverters: Array, meter: object | null, meterInfo?: object }>}
   */
  async readAll(dongle, protocol) {
    const host = dongle.address.host;
    const endpoints = ENDPOINTS[protocol.api];
    const get = (endpoint) => this.client.get(host, protocol, endpoint);
    const listed = parseInverterList(await get(endpoints.inverters));
    const inverters = [];
    // Past the list, a failed request only costs its own device this cycle:
    // what the other requests gave is kept (a refusal is a 404 before
    // sunrise, a timeout a dongle that hiccups).
    let answered = 0;
    let lost = null;
    const optional = async (what, endpoint) => {
      try {
        const answer = await get(endpoint);
        answered += 1;
        return { answer };
      } catch (err) {
        this.logger.debug(`${what}: ${err.message}`);
        if (err instanceof DongleError) {
          answered += 1;
        } else {
          lost ??= err;
        }
        return { error: err };
      }
    };
    for (const entry of listed) {
      let reading = null;
      let battery = null;
      const data = await optional(
        `Inverter ${tail(entry.serial)}`,
        endpoints.inverter(entry.serial),
      );
      if (data.answer) {
        const decoded = decodeInverter(data.answer);
        // An answer without power, state nor production is not a reading.
        if (hasData(decoded)) {
          reading = decoded;
        }
      }
      if (reading && entry.storage && endpoints.battery) {
        const answer = await optional(
          `Battery ${tail(entry.serial)}`,
          endpoints.battery(entry.serial),
        );
        const decoded = answer.answer ? decodeBattery(answer.answer) : null;
        if (decoded?.soc !== undefined) {
          battery = decoded;
          reading.pvPower = decoded.pvPower;
        }
      }
      inverters.push({ entry, reading, battery });
    }
    let meter = null;
    let meterInfo;
    const meterAnswer = await optional(`Dongle ${host}: meter`, endpoints.meter);
    if (meterAnswer.answer) {
      meter = decodeMeter(meterAnswer.answer);
    }
    if (meter && !this.records.get(dongle.id)?.meter) {
      const info = await optional(`Dongle ${host}: meter info`, endpoints.meterInfo);
      if (info.answer) {
        meterInfo = parseMeterInfo(info.answer);
      } else if (info.error instanceof DongleError) {
        // A definite refusal: the dongle does not tell the meter's serial.
        meterInfo = { serial: null, name: null };
      } else {
        // A timeout: do not freeze a fallback id, try again next cycle.
        meter = null;
      }
    }
    if (answered === 0 && lost) {
      // The list answered, then nothing did: the dongle is gone, say it.
      throw lost;
    }
    return { inverters, meter, meterInfo };
  }

  /** A successful read: records, devices, states, transports, scene events. */
  async accept(dongle, { inverters, meter, meterInfo }) {
    const record = this.records.get(dongle.id);
    const runtime = this.runtime.get(dongle.id);
    const before = JSON.stringify(record);
    const at = this.now();
    const seen = new Set();
    for (const { entry, reading, battery } of inverters) {
      seen.add(entry.serial);
      const known = record.inverters[entry.serial];
      if (!reading && !known) {
        // Listed, never read: wait for its first data to know its features.
        continue;
      }
      const inverter = (record.inverters[entry.serial] ??= {});
      if (!known) {
        this.logger.info(
          `Found Solplanet inverter ${entry.model ?? ''} ${tail(entry.serial)} on ${dongle.address.host}`,
        );
      }
      inverter.model = entry.model ?? inverter.model ?? null;
      inverter.firmware = entry.firmware ?? inverter.firmware ?? null;
      if (reading) {
        inverter.capabilities = mergeCapabilities(
          inverter.capabilities,
          capabilitiesOf('inverter', reading),
        );
      }
      runtime.readings[`inverter:${entry.serial}`] = reading
        ? { value: reading, online: true, at }
        : { ...runtime.readings[`inverter:${entry.serial}`], online: false };
      if (battery) {
        if (!inverter.battery) {
          this.logger.info(`Found the battery of inverter ${tail(entry.serial)}`);
        }
        inverter.battery = {
          capabilities: mergeCapabilities(
            inverter.battery?.capabilities,
            capabilitiesOf('battery', battery),
          ),
        };
        runtime.readings[`battery:${entry.serial}`] = { value: battery, online: true, at };
      } else if (inverter.battery) {
        runtime.readings[`battery:${entry.serial}`] = {
          ...runtime.readings[`battery:${entry.serial}`],
          online: false,
        };
      }
    }
    // Known inverters the dongle no longer lists (asleep): offline.
    for (const serial of Object.keys(record.inverters)) {
      if (!seen.has(serial)) {
        for (const key of [`inverter:${serial}`, `battery:${serial}`]) {
          if (runtime.readings[key]) {
            runtime.readings[key] = { ...runtime.readings[key], online: false };
          }
        }
      }
    }
    if (meter) {
      if (!record.meter) {
        // The meter's own serial when the dongle tells it, else the first
        // inverter's: kept in /data, so it never changes afterwards.
        const platformId = meterInfo
          ? (meterInfo.serial ?? Object.keys(record.inverters)[0])
          : null;
        if (platformId) {
          record.meter = { platformId, name: meterInfo?.name ?? null };
          this.logger.info(`Found the energy meter ${tail(platformId)} on ${dongle.address.host}`);
        }
      }
      if (record.meter) {
        record.meter.capabilities = mergeCapabilities(
          record.meter.capabilities,
          capabilitiesOf('meter', meter),
        );
        runtime.readings.meter = { value: meter, online: true, at };
      }
    } else if (runtime.readings.meter) {
      runtime.readings.meter = { ...runtime.readings.meter, online: false };
    }
    if (JSON.stringify(record) !== before) {
      this.saveStore();
    }
    await this.publishDevices();
    await this.publishDongle(dongle);
  }

  // --- Publication ------------------------------------------------------------

  async publishDevices() {
    if (!this.config) {
      return;
    }
    const devices = this.units()
      .filter((unit) => unit.capabilities)
      .map((unit) => buildDevice(this.gladys, unit, this.config.language));
    const json = JSON.stringify(devices);
    if (json === this.lastDevicesJson) {
      return;
    }
    await this.gladys.publishDiscoveredDevices(devices);
    this.lastDevicesJson = json;
  }

  /** States, transport and scene event of every created device of a dongle. */
  async publishDongle(dongle) {
    let changed = false;
    for (const unit of this.unitsOf(dongle.id)) {
      if (!unit.capabilities) {
        continue;
      }
      const id = this.idOf(unit);
      if (unit.kind === 'inverter') {
        const status = unit.online ? unit.reading?.status : 'offline';
        const previous = this.lastStatus.get(id);
        // Offline is believed after two failed cycles in a row (one hiccup of
        // the dongle is not a state change), and never seeds the state: a
        // start at night does not fire "offline -> normal" in the morning
        // as if something had happened.
        const streak = status === 'offline' ? (this.offlineStreak.get(id) ?? 0) + 1 : 0;
        this.offlineStreak.set(id, streak);
        const settled = status !== 'offline' || (previous !== undefined && streak >= 2);
        if (status && settled && previous !== status) {
          this.lastStatus.set(id, status);
          changed = true;
          if (previous && this.isCreated(unit)) {
            await this.fireStatusChange(unit, previous, status);
          }
        }
      }
      if (this.isCreated(unit)) {
        await this.publishUnit(unit);
      }
    }
    if (changed) {
      this.gladys.requestWidgetRefresh?.(WIDGET_KEY);
    }
  }

  async publishUnit(unit) {
    const id = this.idOf(unit);
    const indexes = (this.indexes[id] ??= {});
    const states = statesOf(this.gladys, unit, unit.reading, {
      online: unit.online,
      language: this.config.language,
      lastIndex: (key) => indexes[key],
    });
    if (states.length > 0) {
      await this.gladys.publishChangedStates(states, { heartbeat: HEARTBEAT_MS });
      const ids = deviceIds(this.gladys, unit.kind, unit.platformId);
      let changed = false;
      for (const key of INDEX_FEATURES) {
        const state = states.find((s) => s.device_feature_external_id === ids.feature(key));
        if (state && indexes[key] !== state.state) {
          indexes[key] = state.state;
          changed = true;
        }
      }
      if (changed) {
        this.saveStore();
      }
      this.logger.debug(`${id}: ${states.length} state(s) handed to the SDK`);
    }
    const transport = unit.online ? DEVICE_TRANSPORTS.LOCAL : DEVICE_TRANSPORTS.UNREACHABLE;
    if (this.lastTransports.get(id) !== transport) {
      await this.gladys.publishTransports([{ external_id: id, transport }]);
      this.lastTransports.set(id, transport);
    }
  }

  async fireStatusChange(unit, previous, status) {
    const language = this.config.language;
    this.logger.info(`Inverter ${tail(unit.platformId)}: state ${previous} -> ${status}`);
    await this.gladys
      .publishSceneEvent(STATUS_TRIGGER, {
        device: this.idOf(unit),
        status,
        previous_status: previous,
        status_label: statusLabel(status, language),
        error_code: String(unit.online ? (unit.reading?.errorCode ?? 0) : 0),
      })
      .catch((err) => this.logger.warn(`Scene event not accepted: ${err.message}`));
  }

  /**
   * The user added (or updated) a device: the SDK forgot what it had
   * published for it, and Gladys dropped the states sent before. Send them
   * all again from the last reading, or read the dongle now.
   */
  async onDeviceCreated(device) {
    const unit = this.findUnit(device.external_id);
    if (!unit) {
      return;
    }
    this.lastTransports.delete(device.external_id);
    if (unit.reading || this.runtime.get(unit.dongleId)) {
      await this.publishUnit(unit);
    } else {
      const dongle = this.dongles().find((d) => d.id === unit.dongleId);
      await this.pollDongle(dongle, { force: true }).catch(() => {});
    }
    this.gladys.requestWidgetRefresh?.(WIDGET_KEY);
  }

  async updateConnectionStatus() {
    let status;
    if (!isConfigured(this.config)) {
      status = { connected: false, message: TEXT.notConfigured };
    } else if (this.units().some((unit) => unit.capabilities)) {
      // Devices known: a dongle asleep at night is not a broken integration.
      status = { connected: true };
    } else {
      const tried = this.dongles().every((dongle) => this.runtime.has(dongle.id));
      status = tried ? { connected: false, message: TEXT.noneAnswers } : { connected: true };
    }
    const json = JSON.stringify(status);
    if (json === this.lastConnection) {
      return;
    }
    await this.gladys.setConnectionStatus(status.connected, status.message);
    this.lastConnection = json;
  }

  saveStore() {
    this.store.save({
      version: STORE_VERSION,
      dongles: Object.fromEntries(this.records),
      indexes: this.indexes,
    });
  }

  // --- The "Test the connection" action ---------------------------------------

  /**
   * Read every dongle now, probing the protocol again, and say what each one
   * serves. Throws (shown in red) when no dongle answers.
   */
  async testConnection() {
    const dongles = this.dongles();
    const invalid = this.config?.invalidHosts ?? [];
    if (dongles.length === 0) {
      throw new ActionFailure(
        invalid.length > 0
          ? perLanguage(
              (language) => `${TEXT.invalidHosts[language]} ${invalid.slice(0, 3).join(', ')}`,
            )
          : TEXT.nothingToTest,
      );
    }
    const lines = [];
    let answered = 0;
    for (const dongle of dongles) {
      // A read already running keeps the protocol it started with: let it end.
      await this.inFlight.get(dongle.id)?.catch(() => {});
      const record = this.records.get(dongle.id);
      if (record) {
        // A real test: the dongle may have changed protocol.
        delete record.protocol;
      }
      let error = null;
      try {
        await this.pollDongle(dongle, { force: true });
        answered += 1;
      } catch (err) {
        error = err;
      }
      lines.push(this.reportLine(dongle, error));
    }
    await this.updateConnectionStatus();
    const text = perLanguage((language) => {
      const parts = lines.map((line) => line(language));
      if (invalid.length > 0) {
        parts.push(`${TEXT.invalidHosts[language]} ${invalid.slice(0, 3).join(', ')}`);
      }
      return parts.join(' · ').slice(0, 1000);
    });
    if (answered === 0) {
      throw new ActionFailure(text);
    }
    return text;
  }

  reportLine(dongle, error) {
    const host = dongle.address.host;
    const record = this.records.get(dongle.id);
    const runtime = this.runtime.get(dongle.id);
    return (language) => {
      if (error) {
        return `${host}: ${(error instanceof DongleError ? TEXT.refused : TEXT.unreachable)[language]}`;
      }
      const protocol = record?.protocol;
      if (!protocol) {
        return `${host}: ${TEXT.unreachable[language]}`;
      }
      const via = `API ${protocol.api}, ${protocol.scheme}:${protocol.port}`;
      const serials = Object.keys(record.inverters ?? {});
      const awake = serials.filter((s) => runtime.readings[`inverter:${s}`]?.online);
      if (serials.length === 0 || awake.length === 0) {
        return `${host} (${via}): ${TEXT.asleep[language]}`;
      }
      const found = TEXT.found[language]({
        inverters: awake.length,
        batteries: serials.filter((s) => runtime.readings[`battery:${s}`]?.online).length,
        meter: (runtime.readings.meter?.online ? TEXT.yes : TEXT.no)[language],
      });
      return `${host} (${via}): ${found}`;
    };
  }
}
