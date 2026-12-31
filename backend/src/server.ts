import { createApp } from './app';
import { pool } from './config/db';
import { env } from './config/env';
import {
  createPushWorkerFromEnv,
  resolvePushWorkerConfig,
  type PushWorker,
} from './pushWorker';

export interface EmbeddedWorkerController {
  start(): PushWorker | null;
  stop(): Promise<void>;
}

export function createEmbeddedWorkerController(deps: {
  enabled: boolean;
  createWorker: () => PushWorker;
  logger?: { info(msg: string): void; error(msg: string, err?: unknown): void };
}): EmbeddedWorkerController {
  const logger = deps.logger ?? {
    info: (msg: string) => console.log(msg),
    error: (msg: string, err?: unknown) => console.error(msg, err),
  };

  let worker: PushWorker | null = null;
  let stopPromise: Promise<void> | null = null;

  return {
    start(): PushWorker | null {
      if (!deps.enabled) {
        return null;
      }
      if (worker) {
        return worker;
      }
      try {
        const instance = deps.createWorker();
        instance.start();
        worker = instance;
        logger.info(`Embedded push worker started (worker_id=${instance.workerId}).`);
        return instance;
      } catch (err) {
        logger.error('Failed to start embedded push worker; HTTP API remains running.', err);
        worker = null;
        return null;
      }
    },
    stop(): Promise<void> {
      if (!worker) {
        return Promise.resolve();
      }
      if (!stopPromise) {
        const current = worker;
        stopPromise = current.stop().catch((err) => {
          logger.error('Embedded push worker shutdown failed.', err);
        });
      }
      return stopPromise;
    },
  };
}

export async function runCoordinatedShutdown(deps: {
  closeHttpServer: () => Promise<void>;
  stopWorker: () => Promise<void>;
  closePool: () => Promise<void>;
}): Promise<void> {
  await Promise.allSettled([
    deps.closeHttpServer(),
    deps.stopWorker(),
  ]);
  await deps.closePool().catch(() => {});
}

const isEntryPoint =
  typeof process.argv[1] === 'string' &&
  (process.argv[1].endsWith('server.ts') || process.argv[1].endsWith('server.js'));

if (isEntryPoint) {
  const app = createApp();
  const workerConfig = resolvePushWorkerConfig(env);
  const embeddedWorker = createEmbeddedWorkerController({
    enabled: workerConfig.enabled,
    createWorker: () => createPushWorkerFromEnv({ closePool: async () => {} }),
  });

  const onListening = () => {
    if (env.NODE_ENV === 'production') {
      console.log(`ArtisanConnect backend listening on port ${env.PORT} (${env.NODE_ENV})`);
    } else {
      console.log(`ArtisanConnect backend listening on 0.0.0.0:${env.PORT} (${env.NODE_ENV})`);
    }
    embeddedWorker.start();
  };

  const server =
    env.NODE_ENV === 'production'
      ? app.listen(env.PORT, onListening)
      : app.listen(env.PORT, '0.0.0.0', onListening);

  let isShuttingDown = false;
  let poolClosed = false;

  const closePoolOnce = async (): Promise<void> => {
    if (poolClosed) return;
    poolClosed = true;
    await pool.end().catch(() => {});
  };

  const shutdown = async (signal: string): Promise<void> => {
    if (isShuttingDown) {
      return;
    }
    isShuttingDown = true;
    console.log(`Received ${signal}, shutting down server...`);

    const forceTimer = setTimeout(() => {
      console.error('Forced shutdown after timeout.');
      process.exit(1);
    }, 10_000);
    forceTimer.unref();

    await runCoordinatedShutdown({
      closeHttpServer: () =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
        }),
      stopWorker: () => embeddedWorker.stop(),
      closePool: closePoolOnce,
    });

    clearTimeout(forceTimer);
    console.log('Server shutdown complete.');
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });

  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}
