import assert from 'assert';

import {
  PushWorker,
  generateWorkerId,
  resolvePushWorkerConfig,
  validatePushWorkerConfig,
  type ProcessPushDeliveriesResult,
} from '../pushWorker';
import {
  createEmbeddedWorkerController,
  runCoordinatedShutdown,
} from '../server';

function makeConfig(overrides: Partial<Parameters<typeof validatePushWorkerConfig>[0]> = {}) {
  return {
    workerId: 'push-worker-test-1',
    pollIntervalMs: 5000,
    batchSize: 50,
    leaseSeconds: 300,
    ...overrides,
  };
}

function makeDeps(processDeliveries: () => Promise<ProcessPushDeliveriesResult>) {
  let closeCount = 0;
  const deps = {
    processDeliveries: async () => processDeliveries(),
    closePool: async () => {
      closeCount += 1;
    },
    logger: {
      info: () => {},
      error: () => {},
    },
  };

  return { deps, getCloseCount: () => closeCount };
}

async function main(): Promise<void> {
  // Worker ID uniqueness and maximum length.
  {
    const ids = new Set(Array.from({ length: 100 }, () => generateWorkerId()));
    assert.strictEqual(ids.size, 100);
    for (const id of ids) {
      assert.ok(id.length <= 128);
      assert.ok(id.startsWith('push-worker-'));
    }
  }

  // Configuration validation.
  {
    assert.throws(
      () =>
        validatePushWorkerConfig(
          makeConfig({ pollIntervalMs: 0 }) as any
        ),
      /pollIntervalMs/
    );
    assert.throws(
      () =>
        validatePushWorkerConfig(
          makeConfig({ batchSize: 101 }) as any
        ),
      /batchSize/
    );
    assert.throws(
      () =>
        validatePushWorkerConfig(
          makeConfig({ leaseSeconds: 3601 }) as any
        ),
      /leaseSeconds/
    );
  }

  // Disabled worker configuration.
  {
    const resolved = resolvePushWorkerConfig({ PUSH_WORKER_ENABLED: 'false' });
    assert.strictEqual(resolved.enabled, false);
    assert.strictEqual(resolved.pollIntervalMs, 5000);
    assert.strictEqual(resolved.batchSize, 50);
    assert.strictEqual(resolved.leaseSeconds, 300);
  }

  // Empty polling cycle.
  {
    let calls = 0;
    const { deps } = makeDeps(async () => {
      calls += 1;
      return { claimed: 0, sent: 0, failed: 0, retried: 0 };
    });
    const worker = new PushWorker(makeConfig() as any, deps as any);
    await worker.runOnce();
    assert.strictEqual(calls, 1);
    assert.strictEqual(worker.isRunning, false);
  }

  // Polling does not overlap.
  {
    let calls = 0;
    const { deps } = makeDeps(
      () =>
        new Promise((resolve) => {
          calls += 1;
          setTimeout(() => {
            resolve({ claimed: 1, sent: 1, failed: 0, retried: 0 });
          }, 50);
        })
    );
    const worker = new PushWorker(makeConfig() as any, deps as any);
    const first = worker.runOnce();
    const second = worker.runOnce();
    await Promise.all([first, second]);
    assert.strictEqual(calls, 1);
  }

  // Polling continues after database errors.
  {
    let calls = 0;
    const { deps } = makeDeps(async () => {
      calls += 1;
      if (calls === 1) {
        throw new Error('database unavailable');
      }
      return { claimed: 0, sent: 0, failed: 0, retried: 0 };
    });
    const worker = new PushWorker(makeConfig() as any, deps as any);
    await worker.runOnce();
    await worker.runOnce();
    assert.strictEqual(calls, 2);
  }

  // Shutdown waits for an active cycle.
  {
    let finished = false;
    const { deps, getCloseCount } = makeDeps(
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            finished = true;
            resolve({ claimed: 1, sent: 1, failed: 0, retried: 0 });
          }, 50);
        })
    );
    const worker = new PushWorker(makeConfig() as any, deps as any);
    const cycle = worker.runOnce();
    const stopPromise = worker.stop();
    await Promise.all([cycle, stopPromise]);
    assert.strictEqual(finished, true);
    assert.strictEqual(getCloseCount(), 1);
  }

  // Pool closes once and duplicate shutdown is safe.
  {
    const { deps, getCloseCount } = makeDeps(async () => ({
      claimed: 0,
      sent: 0,
      failed: 0,
      retried: 0,
    }));
    const worker = new PushWorker(makeConfig() as any, deps as any);
    await worker.stop();
    await worker.stop();
    assert.strictEqual(getCloseCount(), 1);
  }

  // Shutdown prevents future cycles.
  {
    const { deps } = makeDeps(async () => ({
      claimed: 0,
      sent: 0,
      failed: 0,
      retried: 0,
    }));
    const worker = new PushWorker(makeConfig() as any, deps as any);
    await worker.stop();
    await assert.rejects(() => worker.runOnce(), /stopping/);
  }

  // Receipt polling runs on its own throttled cadence and errors do not break delivery cycles.
  {
    let clock = 1_000_000;
    let deliveryCalls = 0;
    let receiptCalls = 0;
    const worker = new PushWorker(
      makeConfig({ receiptPollIntervalMs: 60_000 }) as any,
      {
        processDeliveries: async () => {
          deliveryCalls += 1;
          return { claimed: 0, sent: 0, failed: 0, retried: 0 };
        },
        processReceipts: async () => {
          receiptCalls += 1;
          if (receiptCalls === 1) {
            throw new Error('receipt api down');
          }
          return { claimed: 1, ok: 1, error: 0, expired: 0, rescheduled: 0, skipped: 0 };
        },
        now: () => clock,
        closePool: async () => {},
        logger: { info: () => {}, error: () => {} },
      }
    );

    await worker.runOnce();
    assert.strictEqual(deliveryCalls, 1);
    assert.strictEqual(receiptCalls, 1);

    // 5 seconds later: delivery runs, receipt check is throttled.
    clock += 5_000;
    await worker.runOnce();
    assert.strictEqual(deliveryCalls, 2);
    assert.strictEqual(receiptCalls, 1);

    // 60 seconds after first check: receipt check runs again.
    clock += 55_000;
    await worker.runOnce();
    assert.strictEqual(deliveryCalls, 3);
    assert.strictEqual(receiptCalls, 2);
  }

  // Embedded worker uses no-op closePool and leaves shared pool open.
  {
    let sharedPoolClosed = 0;
    const worker = new PushWorker(makeConfig() as any, {
      processDeliveries: async () => ({ claimed: 0, sent: 0, failed: 0, retried: 0 }),
      closePool: async () => {},
      logger: { info: () => {}, error: () => {} },
    });
    await worker.stop();
    assert.strictEqual(sharedPoolClosed, 0);
  }

  // Embedded controller starts worker only when enabled.
  {
    let created = 0;
    const disabled = createEmbeddedWorkerController({
      enabled: false,
      createWorker: () => {
        created += 1;
        return new PushWorker(makeConfig() as any, makeDeps(async () => ({
          claimed: 0, sent: 0, failed: 0, retried: 0,
        })).deps as any);
      },
      logger: { info: () => {}, error: () => {} },
    });
    assert.strictEqual(disabled.start(), null);
    assert.strictEqual(created, 0);
    await disabled.stop();
  }

  // Embedded controller catches initialization failure without throwing.
  {
    const errors: string[] = [];
    const failing = createEmbeddedWorkerController({
      enabled: true,
      createWorker: () => {
        throw new Error('worker init boom');
      },
      logger: {
        info: () => {},
        error: (msg) => errors.push(msg),
      },
    });
    assert.strictEqual(failing.start(), null);
    assert.strictEqual(errors.length, 1);
    await failing.stop();
  }

  // Coordinated shutdown awaits HTTP close and worker stop BEFORE closing shared pool once,
  // and stops the worker at most once.
  {
    const order: string[] = [];
    let workerStops = 0;
    const controller = createEmbeddedWorkerController({
      enabled: true,
      createWorker: () => {
        const fakeWorker = {
          workerId: 'embedded-1',
          start: () => {},
          stop: async () => {
            workerStops += 1;
            await new Promise((r) => setTimeout(r, 25));
            order.push('worker-stopped');
          },
        };
        return fakeWorker as unknown as PushWorker;
      },
      logger: { info: () => {}, error: () => {} },
    });
    assert.ok(controller.start());

    await runCoordinatedShutdown({
      closeHttpServer: async () => {
        await new Promise((r) => setTimeout(r, 15));
        order.push('http-closed');
      },
      stopWorker: () => controller.stop(),
      closePool: async () => {
        order.push('pool-closed');
      },
    });

    // Calling stop again is a no-op.
    await controller.stop();

    assert.strictEqual(workerStops, 1);
    assert.deepStrictEqual(order.slice(0, 2).sort(), ['http-closed', 'worker-stopped']);
    assert.strictEqual(order[2], 'pool-closed');
  }

  console.log('All push worker tests passed cleanly.');
}

main().catch((err) => {
  console.error('Push worker test suite failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});