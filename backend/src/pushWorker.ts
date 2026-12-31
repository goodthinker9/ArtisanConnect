import crypto from 'node:crypto';
import os from 'node:os';

import { pool } from './config/db';
import { env } from './config/env';
import {
  processPushDeliveries,
  processPushReceipts,
  type ProcessPushDeliveriesResult,
  type ProcessPushReceiptsResult,
} from './modules/notifications/pushDelivery.service';

export type {
  ProcessPushDeliveriesResult,
  ProcessPushReceiptsResult,
} from './modules/notifications/pushDelivery.service';
import { createExpoPushClient } from './modules/notifications/expoPush.client';

export const DEFAULT_RECEIPT_POLL_INTERVAL_MS = 60_000;
export const DEFAULT_RECEIPT_BATCH_SIZE = 200;
export const DEFAULT_RECEIPT_MIN_AGE_SECONDS = 15 * 60;

export interface PushWorkerConfig {
  workerId: string;
  pollIntervalMs: number;
  batchSize: number;
  leaseSeconds: number;
  receiptPollIntervalMs?: number;
  receiptBatchSize?: number;
  receiptMinAgeSeconds?: number;
  enabled?: boolean;
}

export interface PushWorkerLogger {
  info(message: string): void;
  error(message: string, error?: unknown): void;
}

export interface PushWorkerDeps {
  processDeliveries: (
    workerId: string,
    batchSize: number,
    leaseSeconds: number
  ) => Promise<ProcessPushDeliveriesResult>;
  processReceipts?: (
    batchSize: number,
    minAgeSeconds: number,
    leaseSeconds: number
  ) => Promise<ProcessPushReceiptsResult>;
  now?: () => number;
  closePool: () => Promise<void>;
  logger?: PushWorkerLogger;
  setTimeoutFn?: (callback: () => void, delayMs: number) => NodeJS.Timeout;
  clearTimeoutFn?: (timer: NodeJS.Timeout) => void;
}

export interface ResolvedPushWorkerConfig {
  enabled: boolean;
  pollIntervalMs: number;
  batchSize: number;
  leaseSeconds: number;
}

export function generateWorkerId(): string {
  const host = (os.hostname().replace(/[^a-zA-Z0-9-]/g, '') || 'host').slice(0, 32);
  const randomPart = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  let workerId = `push-worker-${host}-${process.pid}-${randomPart}`;

  if (workerId.length > 128) {
    workerId = workerId.slice(0, 128);
  }

  return workerId;
}

export function validatePushWorkerConfig(config: PushWorkerConfig): void {
  if (!config.workerId || config.workerId.length > 128) {
    throw new Error('workerId must be between 1 and 128 characters.');
  }

  if (
    !Number.isInteger(config.pollIntervalMs) ||
    config.pollIntervalMs < 1 ||
    config.pollIntervalMs > 300000
  ) {
    throw new Error('pollIntervalMs must be an integer between 1 and 300000.');
  }

  if (
    !Number.isInteger(config.batchSize) ||
    config.batchSize < 1 ||
    config.batchSize > 100
  ) {
    throw new Error('batchSize must be an integer between 1 and 100.');
  }

  if (
    !Number.isInteger(config.leaseSeconds) ||
    config.leaseSeconds < 1 ||
    config.leaseSeconds > 3600
  ) {
    throw new Error('leaseSeconds must be an integer between 1 and 3600.');
  }
}

export function resolvePushWorkerConfig(source: {
  PUSH_WORKER_ENABLED?: boolean | string;
  PUSH_WORKER_POLL_INTERVAL_MS?: number | string;
  PUSH_WORKER_BATCH_SIZE?: number | string;
  PUSH_WORKER_LEASE_SECONDS?: number | string;
}): ResolvedPushWorkerConfig {
  const enabled =
    source.PUSH_WORKER_ENABLED === true ||
    source.PUSH_WORKER_ENABLED === 'true';

  const pollIntervalMs = Number(source.PUSH_WORKER_POLL_INTERVAL_MS ?? 5000);
  const batchSize = Number(source.PUSH_WORKER_BATCH_SIZE ?? 50);
  const leaseSeconds = Number(source.PUSH_WORKER_LEASE_SECONDS ?? 300);

  return {
    enabled,
    pollIntervalMs,
    batchSize,
    leaseSeconds,
  };
}

export class PushWorker {
  private readonly config: PushWorkerConfig;
  private readonly deps: PushWorkerDeps;
  private readonly logger: PushWorkerLogger;
  private readonly setTimeoutFn: (callback: () => void, delayMs: number) => NodeJS.Timeout;
  private readonly clearTimeoutFn: (timer: NodeJS.Timeout) => void;
  private readonly now: () => number;
  private readonly receiptPollIntervalMs: number;
  private readonly receiptBatchSize: number;
  private readonly receiptMinAgeSeconds: number;

  private timer: NodeJS.Timeout | null = null;
  private activeCycle: Promise<void> | null = null;
  private lastReceiptCheckAtMs: number = 0;
  private stopping = false;
  private poolClosed = false;

  constructor(config: PushWorkerConfig, deps: PushWorkerDeps) {
    validatePushWorkerConfig(config);

    this.config = config;
    this.deps = deps;
    this.logger = deps.logger ?? {
      info: (message: string) => console.log(message),
      error: (message: string, error?: unknown) => console.error(message, error),
    };
    this.setTimeoutFn = deps.setTimeoutFn ?? ((callback, delayMs) => setTimeout(callback, delayMs));
    this.clearTimeoutFn = deps.clearTimeoutFn ?? ((timer) => clearTimeout(timer));
    this.now = deps.now ?? (() => Date.now());
    this.receiptPollIntervalMs = config.receiptPollIntervalMs ?? DEFAULT_RECEIPT_POLL_INTERVAL_MS;
    this.receiptBatchSize = config.receiptBatchSize ?? DEFAULT_RECEIPT_BATCH_SIZE;
    this.receiptMinAgeSeconds = config.receiptMinAgeSeconds ?? DEFAULT_RECEIPT_MIN_AGE_SECONDS;
  }

  get isRunning(): boolean {
    return this.activeCycle !== null;
  }

  get isStopping(): boolean {
    return this.stopping;
  }

  get workerId(): string {
    return this.config.workerId;
  }

  async runOnce(): Promise<void> {
    if (this.stopping) {
      throw new Error('Push worker is stopping.');
    }

    if (this.activeCycle) {
      return this.activeCycle;
    }

    this.activeCycle = this.executeCycle();

    try {
      await this.activeCycle;
    } finally {
      this.activeCycle = null;
    }
  }

  start(): void {
    if (this.stopping) {
      throw new Error('Push worker is stopping.');
    }

    if (this.timer) {
      return;
    }

    this.timer = this.setTimeoutFn(() => {
      void this.handleScheduledCycle();
    }, 0);
  }

  async stop(): Promise<void> {
    if (this.stopping) {
      if (this.activeCycle) {
        await this.activeCycle.catch(() => {});
      }
      return;
    }

    this.stopping = true;

    if (this.timer) {
      this.clearTimeoutFn(this.timer);
      this.timer = null;
    }

    if (this.activeCycle) {
      await this.activeCycle.catch(() => {});
    }

    if (!this.poolClosed) {
      this.poolClosed = true;
      await this.deps.closePool().catch((error) => {
        this.logger.error('Push worker failed to close the database pool.', error);
      });
    }
  }

  private async handleScheduledCycle(): Promise<void> {
    this.timer = null;

    try {
      await this.runOnce();
    } catch {
      // runOnce handles its own cycle errors; this guard prevents unhandled rejections.
    }

    if (!this.stopping) {
      this.timer = this.setTimeoutFn(() => {
        void this.handleScheduledCycle();
      }, this.config.pollIntervalMs);
    }
  }

  private async executeCycle(): Promise<void> {
    this.logger.info(`Push worker cycle started (worker_id=${this.config.workerId}).`);

    try {
      const result = await this.deps.processDeliveries(
        this.config.workerId,
        this.config.batchSize,
        this.config.leaseSeconds
      );

      this.logger.info(
        `Push worker cycle completed (worker_id=${this.config.workerId}): claimed=${result.claimed} sent=${result.sent} failed=${result.failed} retried=${result.retried}.`
      );
    } catch (error) {
      this.logger.error('Push worker cycle failed.', error);
    }

    if (!this.stopping && this.deps.processReceipts) {
      const currentMs = this.now();
      const due =
        this.lastReceiptCheckAtMs === 0 ||
        currentMs - this.lastReceiptCheckAtMs >= this.receiptPollIntervalMs;

      if (due) {
        this.lastReceiptCheckAtMs = currentMs;
        try {
          const receiptResult = await this.deps.processReceipts(
            this.receiptBatchSize,
            this.receiptMinAgeSeconds,
            this.config.leaseSeconds
          );
          this.logger.info(
            `Push receipt poll completed (worker_id=${this.config.workerId}): claimed=${receiptResult.claimed} ok=${receiptResult.ok} error=${receiptResult.error} expired=${receiptResult.expired} rescheduled=${receiptResult.rescheduled} skipped=${receiptResult.skipped}.`
          );
        } catch (error) {
          this.logger.error('Push receipt poll failed.', error);
        }
      }
    }
  }
}

export interface CreatePushWorkerOptions {
  closePool?: () => Promise<void>;
}

export function createPushWorkerFromEnv(options: CreatePushWorkerOptions = {}): PushWorker {
  const resolved = resolvePushWorkerConfig(env);

  if (!resolved.enabled) {
    throw new Error('Push worker is disabled. Set PUSH_WORKER_ENABLED=true to start it.');
  }

  const config: PushWorkerConfig = {
    workerId: generateWorkerId(),
    pollIntervalMs: resolved.pollIntervalMs,
    batchSize: resolved.batchSize,
    leaseSeconds: resolved.leaseSeconds,
    enabled: resolved.enabled,
  };

  validatePushWorkerConfig(config);

  const expoPushClient = createExpoPushClient({
    accessToken: env.EXPO_ACCESS_TOKEN,
  });

  return new PushWorker(config, {
    processDeliveries: (workerId, batchSize, leaseSeconds) =>
      processPushDeliveries(workerId, batchSize, leaseSeconds, {
        expoPushClient,
      }),
    processReceipts: (batchSize, minAgeSeconds, leaseSeconds) =>
      processPushReceipts(batchSize, minAgeSeconds, leaseSeconds, {
        expoPushClient,
      }),
    closePool: options.closePool ?? (() => pool.end()),
    logger: {
      info: (message: string) => console.log(message),
      error: (message: string, error?: unknown) => console.error(message, error),
    },
  });
}

async function main(): Promise<void> {
  const resolved = resolvePushWorkerConfig(env);

  if (!resolved.enabled) {
    console.error('Push worker is disabled. Set PUSH_WORKER_ENABLED=true to start it.');
    process.exit(1);
  }

  const worker = createPushWorkerFromEnv();
  let shuttingDown = false;

  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) {
      return;
    }

    shuttingDown = true;
    console.log(`Received ${signal}, shutting down push worker...`);

    const forceTimer = setTimeout(() => {
      console.error('Forced push worker shutdown after timeout.');
      process.exit(1);
    }, 10_000);
    forceTimer.unref();

    await worker.stop().catch((error) => {
      console.error('Push worker shutdown failed.', error);
    });

    clearTimeout(forceTimer);
    console.log('Push worker shutdown complete.');
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });

  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  worker.start();
  console.log(
    `Push worker started (worker_id=${worker.workerId}, poll_interval_ms=${resolved.pollIntervalMs}, batch_size=${resolved.batchSize}, lease_seconds=${resolved.leaseSeconds}).`
  );
}

const isEntryPoint =
  typeof process.argv[1] === 'string' &&
  (process.argv[1].endsWith('pushWorker.ts') ||
    process.argv[1].endsWith('pushWorker.js'));

if (isEntryPoint) {
  void main();
}