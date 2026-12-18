import { createApp } from './app';
import { pool } from './config/db';
import { env } from './config/env';

const app = createApp();

const onListening = () => {
  if (env.NODE_ENV === 'production') {
    console.log(`ArtisanConnect backend listening on port ${env.PORT} (${env.NODE_ENV})`);
    return;
  }
  console.log(`ArtisanConnect backend listening on 0.0.0.0:${env.PORT} (${env.NODE_ENV})`);
};

const server =
  env.NODE_ENV === 'production'
    ? app.listen(env.PORT, onListening)
    : app.listen(env.PORT, '0.0.0.0', onListening);

let isShuttingDown = false;

async function shutdown(signal: string): Promise<void> {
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

  server.close(async () => {
    clearTimeout(forceTimer);
    await pool.end().catch(() => {});
    process.exit(0);
  });
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
