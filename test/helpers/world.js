// -----------------------------------------------------------------------------
// A complete test world: the SDK's fake Gladys, fake dongles on 127.0.0.1, an
// in-memory /data, and the integration wired on top through registerHandlers
// — the same wiring as index.js.
// -----------------------------------------------------------------------------

import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { createLogger } from '@gladysassistant/integration-sdk';
import { registerHandlers } from '../../src/app.js';
import { createDongleClient } from '../../src/solplanet/client.js';
import { MemoryStore } from '../../src/store.js';
import { startDongle } from './fakeDongle.js';

// Keep the test output readable (LOG_LEVEL is read on every log call).
// LOG_LEVEL=debug npm test shows the integration logs.
process.env.LOG_LEVEL ??= 'silent';

/**
 * @param {object} [options]
 * @param {Array<object>} [options.dongles] options of startDongle, one per dongle
 * @param {object} [options.config] raw config, merged over the dongle addresses
 * @param {object} [options.store] a MemoryStore (a restart)
 * @param {boolean} [options.connect]
 * @param {boolean} [options.timers]
 * @param {number} [options.periodMs]
 * @param {Array<object>} [options.devices] devices already created in Gladys
 * @param {() => number} [options.now]
 * @param {number} [options.timeoutMs]
 */
export async function createWorld({
  dongles = [],
  config = {},
  store = new MemoryStore(),
  connect = true,
  timers = false,
  periodMs,
  devices = [],
  logger,
  now,
  timeoutMs = 1000,
} = {}) {
  const started = await Promise.all(dongles.map((options) => startDongle(options)));
  const rawConfig = { hosts: started.map((dongle) => dongle.host).join(','), ...config };
  const gladys = createFakeGladys({ config: rawConfig, devices });
  const app = registerHandlers(gladys, {
    store,
    client: createDongleClient({ timeoutMs }),
    timers,
    periodMs,
    now,
    logger: logger ?? createLogger({ name: 'solplanet-test' }),
  });
  const world = {
    gladys,
    fake: gladys.fake,
    app,
    hub: app.hub,
    dongles: started,
    store,
    async stop() {
      await app.stop();
      await Promise.all(started.map((dongle) => dongle.close().catch(() => {})));
    },
  };
  if (connect) {
    await gladys.connect();
    await app.ready;
  }
  return world;
}

/** Create every discovered device in Gladys, as the user would. */
export async function createAll(world) {
  for (const device of world.fake.discoveredDevices) {
    await world.fake.deviceCreated(device);
  }
}

/** The external id of a feature. */
export const featureId = (gladys, kind, platformId, key) =>
  gladys.externalIds(kind, platformId).feature(key);
