// -----------------------------------------------------------------------------
// Registers every SDK handler on a GladysIntegration (or the SDK's fake) and
// returns the hub, so index.js stays a few lines and the tests drive the very
// same wiring.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { normalizeConfig } from './config.js';
import { SolplanetHub, WIDGET_KEY } from './hub.js';
import { TEXT } from './i18n.js';
import { SCENE_ACTIONS } from './scenes.js';
import { Store } from './store.js';
import { WIDGETS } from './widgets.js';

export const TEST_ACTION = 'test_connection';

/**
 * @param {object} gladys GladysIntegration instance
 * @param {object} [options] test seams: store, client, timers, now, logger, periodMs
 */
export function registerHandlers(gladys, options = {}) {
  const logger = options.logger ?? createLogger({ name: 'solplanet-app' });
  const hub = new SolplanetHub({
    gladys,
    store: options.store ?? new Store(),
    client: options.client,
    timers: options.timers ?? true,
    now: options.now,
    logger: options.logger,
    periodMs: options.periodMs,
  });

  // Resolved once the hub has started; every handler waits for it, so a
  // request arriving during the first reads is not lost.
  let resolveReady;
  const ready = new Promise((resolve) => {
    resolveReady = resolve;
  });
  let started = false;
  const whenReady =
    (fn) =>
    async (...args) => {
      await ready;
      return fn(...args);
    };

  gladys.on('connected', async () => {
    try {
      if (started) {
        // A reconnection (Gladys restarted): re-send what Gladys may have lost.
        await hub.resync();
        return;
      }
      started = true;
      await hub.start(normalizeConfig(await gladys.getConfig()));
    } catch (err) {
      logger.error(`Initialization failed: ${err.message}`);
      await gladys.setConnectionStatus(false, TEXT.initFailed).catch(() => {});
    } finally {
      resolveReady();
    }
  });

  gladys.onScanRequest(
    whenReady(async () => {
      logger.info('Search requested: reading every dongle');
      hub.lastDevicesJson = null;
      await hub.cycle({ force: true });
      await hub.publishDevices();
      await hub.updateConnectionStatus();
    }),
  );

  gladys.onPoll(whenReady((device) => hub.pollFromCore(device)));
  gladys.onDeviceCreated(whenReady((device) => hub.onDeviceCreated(device)));
  gladys.onDeviceUpdated(whenReady((device) => hub.onDeviceCreated(device)));
  gladys.onDeviceDeleted(
    whenReady(async () => {
      gladys.requestWidgetRefresh?.(WIDGET_KEY);
    }),
  );

  gladys.onConfigUpdated(
    whenReady(async (newConfig) => {
      logger.info('Configuration updated');
      await hub.reconfigure(normalizeConfig(newConfig));
    }),
  );

  gladys.onAction(
    TEST_ACTION,
    whenReady(async () => {
      logger.info('Connection test requested');
      return hub.testConnection();
    }),
  );

  for (const [key, handler] of Object.entries(SCENE_ACTIONS)) {
    gladys.onSceneAction(
      key,
      whenReady((fields) => handler(hub, { fields })),
    );
  }

  for (const [key, widget] of Object.entries(WIDGETS)) {
    gladys.onWidgetGet(
      key,
      whenReady((request) => widget.get(hub, request)),
    );
  }

  return { hub, ready, stop: () => hub.stop() };
}
