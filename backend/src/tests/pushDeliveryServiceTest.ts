import assert from 'assert';

import { AppError } from '../utils/errors';
import {
  buildExpoPushMessage,
  calculatePushRetryDelayMs,
  classifyExpoPushTicketError,
  processClaimedPushDeliveries,
  processPushDeliveries,
  type ClaimedPushDelivery,
} from '../modules/notifications/pushDelivery.service';
import { createExpoPushClient } from '../modules/notifications/expoPush.client';

function makeDelivery(overrides: Partial<ClaimedPushDelivery> = {}): ClaimedPushDelivery {
  return {
    deliveryId: 'delivery-1',
    notificationId: 'notification-1',
    devicePushTokenId: 'token-row-1',
    expoPushToken: 'ExponentPushToken[abc123]',
    platform: 'android',
    recipientUserId: 'user-1',
    notificationType: 'order_status_changed',
    title: 'Order shipped',
    body: 'Your order AC-1 has been shipped.',
    metadata: {
      order_id: 'order-1',
      order_reference: 'AC-1',
      status: 'shipped',
      password: 'secret',
      address: 'sensitive address',
      user_email: 'user@example.com',
    },
    relatedEntityType: 'order',
    relatedEntityId: 'order-1',
    attemptCount: 1,
    claimExpiresAt: new Date(Date.now() + 60_000).toISOString(),
    workerId: 'worker-1',
    ...overrides,
  };
}

async function main(): Promise<void> {
  // Privacy-safe payload construction.
  {
    const message = buildExpoPushMessage(makeDelivery());
    assert.deepStrictEqual(message.data, {
      notification_id: 'notification-1',
      notification_type: 'order_status_changed',
      order_id: 'order-1',
      order_reference: 'AC-1',
      status: 'shipped',
      related_entity_type: 'order',
      related_entity_id: 'order-1',
    });
    assert.ok(!('password' in (message.data as any)));
    assert.ok(!('address' in (message.data as any)));
    assert.ok(!('user_email' in (message.data as any)));
  }

  // Retry delay and jitter.
  {
    assert.strictEqual(calculatePushRetryDelayMs(1, 0.25), 250);
    assert.strictEqual(calculatePushRetryDelayMs(2, 0.5), 1000);
    assert.ok(calculatePushRetryDelayMs(8, 1) <= 30 * 60 * 1000);
  }

  // Ticket classification.
  {
    const device = classifyExpoPushTicketError({ status: 'error', details: { error: 'DeviceNotRegistered' } } as any);
    assert.deepStrictEqual(device, { retryable: false, errorCode: 'DeviceNotRegistered', deactivateToken: true });

    const rate = classifyExpoPushTicketError({ status: 'error', details: { error: 'MessageRateExceeded' } } as any);
    assert.deepStrictEqual(rate, { retryable: true, errorCode: 'MessageRateExceeded', deactivateToken: false });

    const big = classifyExpoPushTicketError({ status: 'error', details: { error: 'MessageTooBig' } } as any);
    assert.deepStrictEqual(big, { retryable: false, errorCode: 'MessageTooBig', deactivateToken: false });

    const sender = classifyExpoPushTicketError({ status: 'error', details: { error: 'MismatchSenderId' } } as any);
    assert.deepStrictEqual(sender, { retryable: false, errorCode: 'MismatchSenderId', deactivateToken: false });

    const creds = classifyExpoPushTicketError({ status: 'error', details: { error: 'InvalidCredentials' } } as any);
    assert.deepStrictEqual(creds, { retryable: false, errorCode: 'InvalidCredentials', deactivateToken: false });
  }

  // Successful delivery and sent-state update.
  {
    const delivery = makeDelivery();
    const sentCalls: any[] = [];
    const failedCalls: any[] = [];
    const client = {
      async sendMessages() {
        return {
          tickets: [{ status: 'ok' as const, id: 'ticket-success' }],
          data: [{ status: 'ok' as const, id: 'ticket-success' }],
          httpStatus: 200,
        };
      },
    };

    const result = await processClaimedPushDeliveries([delivery], {
      expoPushClient: client as any,
      markPushDeliverySent: async (deliveryId, workerId, ticketId) => {
        sentCalls.push({ deliveryId, workerId, ticketId });
      },
      markPushDeliveryFailed: async (input) => {
        failedCalls.push(input);
      },
      random: () => 0.5,
    });

    assert.deepStrictEqual(result, { claimed: 1, sent: 1, failed: 0, retried: 0 });
    assert.deepStrictEqual(sentCalls, [
      { deliveryId: 'delivery-1', workerId: 'worker-1', ticketId: 'ticket-success' },
    ]);
    assert.strictEqual(failedCalls.length, 0);
  }

  // Permanent ticket failure.
  {
    const delivery = makeDelivery();
    const failedCalls: any[] = [];
    const client = {
      async sendMessages() {
        return {
          tickets: [{ status: 'error' as const, message: 'too big', details: { error: 'MessageTooBig' } }],
          data: [{ status: 'error' as const, message: 'too big', details: { error: 'MessageTooBig' } }],
          httpStatus: 200,
        };
      },
    };

    const result = await processClaimedPushDeliveries([delivery], {
      expoPushClient: client as any,
      markPushDeliverySent: async () => {},
      markPushDeliveryFailed: async (input) => {
        failedCalls.push(input);
      },
      random: () => 0.5,
    });

    assert.deepStrictEqual(result, { claimed: 1, sent: 0, failed: 1, retried: 0 });
    assert.strictEqual(failedCalls[0].errorCode, 'MessageTooBig');
    assert.strictEqual(failedCalls[0].nextRetryAt, null);
  }

  // Retryable ticket failure.
  {
    const delivery = makeDelivery();
    const failedCalls: any[] = [];
    const client = {
      async sendMessages() {
        return {
          tickets: [{ status: 'error' as const, message: 'rate limited', details: { error: 'MessageRateExceeded' } }],
          data: [{ status: 'error' as const, message: 'rate limited', details: { error: 'MessageRateExceeded' } }],
          httpStatus: 200,
        };
      },
    };

    const result = await processClaimedPushDeliveries([delivery], {
      expoPushClient: client as any,
      markPushDeliverySent: async () => {},
      markPushDeliveryFailed: async (input) => {
        failedCalls.push(input);
      },
      random: () => 0.5,
      now: () => new Date('2026-01-01T00:00:00.000Z'),
    });

    assert.deepStrictEqual(result, { claimed: 1, sent: 0, failed: 0, retried: 1 });
    assert.strictEqual(failedCalls[0].errorCode, 'MessageRateExceeded');
    assert.ok(failedCalls[0].nextRetryAt instanceof Date);
  }

  // DeviceNotRegistered deactivation is represented by the error code.
  {
    const delivery = makeDelivery();
    const failedCalls: any[] = [];
    const client = {
      async sendMessages() {
        return {
          tickets: [{ status: 'error' as const, message: 'gone', details: { error: 'DeviceNotRegistered' } }],
          data: [{ status: 'error' as const, message: 'gone', details: { error: 'DeviceNotRegistered' } }],
          httpStatus: 200,
        };
      },
    };

    const result = await processClaimedPushDeliveries([delivery], {
      expoPushClient: client as any,
      markPushDeliverySent: async () => {},
      markPushDeliveryFailed: async (input) => {
        failedCalls.push(input);
      },
      random: () => 0.5,
    });

    assert.deepStrictEqual(result, { claimed: 1, sent: 0, failed: 1, retried: 0 });
    assert.strictEqual(failedCalls[0].errorCode, 'DeviceNotRegistered');
    assert.strictEqual(failedCalls[0].nextRetryAt, null);
  }

  // Other permanent errors never deactivate tokens; service only records failure.
  {
    const delivery = makeDelivery();
    const failedCalls: any[] = [];
    const client = {
      async sendMessages() {
        return {
          tickets: [{ status: 'error' as const, message: 'bad creds', details: { error: 'InvalidCredentials' } }],
          data: [{ status: 'error' as const, message: 'bad creds', details: { error: 'InvalidCredentials' } }],
          httpStatus: 200,
        };
      },
    };

    await processClaimedPushDeliveries([delivery], {
      expoPushClient: client as any,
      markPushDeliverySent: async () => {},
      markPushDeliveryFailed: async (input) => {
        failedCalls.push(input);
      },
      random: () => 0.5,
    });

    assert.strictEqual(failedCalls[0].errorCode, 'InvalidCredentials');
    assert.strictEqual(failedCalls[0].nextRetryAt, null);
  }

  // Maximum-attempt handling.
  {
    const delivery = makeDelivery({ attemptCount: 8 });
    const failedCalls: any[] = [];
    let sendCalled = false;
    const client = {
      async sendMessages() {
        sendCalled = true;
        return { tickets: [], data: [], httpStatus: 200 };
      },
    };

    const result = await processClaimedPushDeliveries([delivery], {
      expoPushClient: client as any,
      markPushDeliverySent: async () => {},
      markPushDeliveryFailed: async (input) => {
        failedCalls.push(input);
      },
      random: () => 0.5,
    });

    assert.deepStrictEqual(result, { claimed: 1, sent: 0, failed: 1, retried: 0 });
    assert.strictEqual(sendCalled, false);
    assert.strictEqual(failedCalls[0].errorCode, 'MAX_DELIVERY_ATTEMPTS_EXCEEDED');
    assert.strictEqual(failedCalls[0].nextRetryAt, null);
  }

  // One device failure does not stop other devices.
  {
    const first = makeDelivery({ deliveryId: 'delivery-1' });
    const second = makeDelivery({ deliveryId: 'delivery-2', expoPushToken: 'ExponentPushToken[second]' });
    const sentCalls: string[] = [];
    const failedCalls: string[] = [];
    const client = {
      async sendMessages() {
        return {
          tickets: [
            { status: 'ok' as const, id: 'ticket-1' },
            { status: 'error' as const, message: 'gone', details: { error: 'DeviceNotRegistered' } },
          ],
          data: [
            { status: 'ok' as const, id: 'ticket-1' },
            { status: 'error' as const, message: 'gone', details: { error: 'DeviceNotRegistered' } },
          ],
          httpStatus: 200,
        };
      },
    };

    const result = await processClaimedPushDeliveries([first, second], {
      expoPushClient: client as any,
      markPushDeliverySent: async (deliveryId) => {
        sentCalls.push(deliveryId);
      },
      markPushDeliveryFailed: async (input) => {
        failedCalls.push(input.deliveryId);
      },
      random: () => 0.5,
    });

    assert.deepStrictEqual(result, { claimed: 2, sent: 1, failed: 1, retried: 0 });
    assert.deepStrictEqual(sentCalls, ['delivery-1']);
    assert.deepStrictEqual(failedCalls, ['delivery-2']);
  }

  // Request-level failure marks all claimed deliveries.
  {
    const first = makeDelivery({ deliveryId: 'delivery-1' });
    const second = makeDelivery({ deliveryId: 'delivery-2', expoPushToken: 'ExponentPushToken[second]' });
    const failedCalls: any[] = [];
    const client = {
      async sendMessages() {
        throw new AppError(429, 'EXPO_PUSH_HTTP_ERROR', 'rate limited');
      },
    };

    const result = await processClaimedPushDeliveries([first, second], {
      expoPushClient: client as any,
      markPushDeliverySent: async () => {},
      markPushDeliveryFailed: async (input) => {
        failedCalls.push(input);
      },
      random: () => 0.5,
      now: () => new Date('2026-01-01T00:00:00.000Z'),
    });

    assert.deepStrictEqual(result, { claimed: 2, sent: 0, failed: 0, retried: 2 });
    assert.strictEqual(failedCalls.length, 2);
    assert.ok(failedCalls.every((call) => call.nextRetryAt instanceof Date));
  }

  // processPushDeliveries claims before processing.
  {
    const delivery = makeDelivery();
    const claimCalls: any[] = [];
    const result = await processPushDeliveries('worker-9', 10, 120, {
      claimPushDeliveries: async (workerId, batchSize, leaseSeconds) => {
        claimCalls.push({ workerId, batchSize, leaseSeconds });
        return [delivery];
      },
      expoPushClient: {
        async sendMessages() {
          return {
            tickets: [{ status: 'ok' as const, id: 'ticket-claimed' }],
            data: [{ status: 'ok' as const, id: 'ticket-claimed' }],
            httpStatus: 200,
          };
        },
      } as any,
      markPushDeliverySent: async () => {},
      markPushDeliveryFailed: async () => {},
    });

    assert.deepStrictEqual(claimCalls, [{ workerId: 'worker-9', batchSize: 10, leaseSeconds: 120 }]);
    assert.deepStrictEqual(result, { claimed: 1, sent: 1, failed: 0, retried: 0 });
  }

  // createExpoPushClient is still importable from the client module.
  {
    const client = createExpoPushClient({ timeoutMs: 1000 });
    assert.ok(client);
  }

  // Partial batch failure preserves earlier successful tickets.
  {
    const deliveries = Array.from({ length: 101 }, (_, index) =>
      makeDelivery({ deliveryId: `partial-${index + 1}` })
    );
    const sentCalls: string[] = [];
    const failedCalls: any[] = [];
    let clientCalls = 0;
    const client = {
      async sendMessages(messages: any[]) {
        clientCalls += 1;
        if (clientCalls === 1) {
          return {
            tickets: messages.map((_, index) => ({
              status: 'ok' as const,
              id: `ticket-${index + 1}`,
            })),
            data: messages.map((_, index) => ({
              status: 'ok' as const,
              id: `ticket-${index + 1}`,
            })),
            httpStatus: 200,
          };
        }
        throw new AppError(429, 'EXPO_PUSH_HTTP_ERROR', 'rate limited');
      },
    };

    const result = await processClaimedPushDeliveries(deliveries, {
      expoPushClient: client as any,
      markPushDeliverySent: async (deliveryId) => {
        sentCalls.push(deliveryId);
      },
      markPushDeliveryFailed: async (input) => {
        failedCalls.push(input);
      },
      random: () => 0.5,
      now: () => new Date('2026-01-01T00:00:00.000Z'),
    });

    assert.deepStrictEqual(result, { claimed: 101, sent: 100, failed: 0, retried: 1 });
    assert.strictEqual(clientCalls, 2);
    assert.strictEqual(sentCalls.length, 100);
    assert.strictEqual(failedCalls.length, 1);
    assert.ok(!sentCalls.includes('partial-101'));
  }

  // Mixed valid and invalid ticket responses are handled per delivery.
  {
    const delivery = makeDelivery();
    const failedCalls: any[] = [];
    const client = {
      async sendMessages() {
        return {
          tickets: [
            { status: 'ok' as const, id: 'ticket-ok' },
            { status: 'error' as const, message: 'gone', details: { error: 'DeviceNotRegistered' } },
          ],
          data: [
            { status: 'ok' as const, id: 'ticket-ok' },
            { status: 'error' as const, message: 'gone', details: { error: 'DeviceNotRegistered' } },
          ],
          httpStatus: 200,
        };
      },
    };

    const second = makeDelivery({ deliveryId: 'delivery-2', expoPushToken: 'ExponentPushToken[second]' });
    const result = await processClaimedPushDeliveries([delivery, second], {
      expoPushClient: client as any,
      markPushDeliverySent: async () => {},
      markPushDeliveryFailed: async (input) => {
        failedCalls.push(input);
      },
      random: () => 0.5,
    });

    assert.deepStrictEqual(result, { claimed: 2, sent: 1, failed: 1, retried: 0 });
    assert.strictEqual(failedCalls[0].errorCode, 'DeviceNotRegistered');
  }

  // A stale lease completion error does not count as sent.
  {
    const delivery = makeDelivery();
    const client = {
      async sendMessages() {
        return {
          tickets: [{ status: 'ok' as const, id: 'ticket-stale' }],
          data: [{ status: 'ok' as const, id: 'ticket-stale' }],
          httpStatus: 200,
        };
      },
    };

    const result = await processClaimedPushDeliveries([delivery], {
      expoPushClient: client as any,
      markPushDeliverySent: async () => {
        throw new Error('stale lease');
      },
      markPushDeliveryFailed: async () => {},
      random: () => 0.5,
    });

    assert.deepStrictEqual(result, { claimed: 1, sent: 0, failed: 0, retried: 0 });
  }

  // HTTP 500 is retryable at the request level.
  {
    const delivery = makeDelivery();
    const failedCalls: any[] = [];
    const client = {
      async sendMessages() {
        throw new AppError(500, 'EXPO_PUSH_HTTP_ERROR', 'server error');
      },
    };

    const result = await processClaimedPushDeliveries([delivery], {
      expoPushClient: client as any,
      markPushDeliverySent: async () => {},
      markPushDeliveryFailed: async (input) => {
        failedCalls.push(input);
      },
      random: () => 0.5,
      now: () => new Date('2026-01-01T00:00:00.000Z'),
    });

    assert.deepStrictEqual(result, { claimed: 1, sent: 0, failed: 0, retried: 1 });
    assert.ok(failedCalls[0].nextRetryAt instanceof Date);
  }

  // HTTP 400 is permanent at the request level.
  {
    const delivery = makeDelivery();
    const failedCalls: any[] = [];
    const client = {
      async sendMessages() {
        throw new AppError(400, 'EXPO_PUSH_HTTP_ERROR', 'bad request');
      },
    };

    const result = await processClaimedPushDeliveries([delivery], {
      expoPushClient: client as any,
      markPushDeliverySent: async () => {},
      markPushDeliveryFailed: async (input) => {
        failedCalls.push(input);
      },
      random: () => 0.5,
    });

    assert.deepStrictEqual(result, { claimed: 1, sent: 0, failed: 1, retried: 0 });
    assert.strictEqual(failedCalls[0].nextRetryAt, null);
  }

  console.log('All push delivery service tests passed cleanly.');
}

main().catch((err) => {
  console.error('Push delivery service test suite failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
