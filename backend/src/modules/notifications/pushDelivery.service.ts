import { PoolClient } from 'pg';

import { EXPO_PUSH_MAX_BATCH_SIZE } from './expoPush.client';
import { withServiceRolePaymentTransaction } from '../../config/db';
import { AppError } from '../../utils/errors';
import {
  createExpoPushClient,
  ExpoPushClient,
  ExpoPushMessage,
  ExpoPushTicket,
} from './expoPush.client';

export interface ClaimedPushDelivery {
  deliveryId: string;
  notificationId: string;
  devicePushTokenId: string;
  expoPushToken: string;
  platform: string;
  recipientUserId: string;
  notificationType: string;
  title: string;
  body: string;
  metadata: Record<string, unknown>;
  relatedEntityType: string | null;
  relatedEntityId: string | null;
  attemptCount: number;
  claimExpiresAt: string;
  workerId: string;
}

export interface PushDeliveryServiceDeps {
  expoPushClient?: ExpoPushClient;
  claimPushDeliveries?: (
    workerId: string,
    batchSize: number,
    leaseSeconds: number
  ) => Promise<ClaimedPushDelivery[]>;
  markPushDeliverySent?: (
    deliveryId: string,
    workerId: string,
    ticketId: string
  ) => Promise<void>;
  markPushDeliveryFailed?: (input: {
    deliveryId: string;
    workerId: string;
    errorCode: string;
    errorMessage: string | null;
    httpStatus: number | null;
    nextRetryAt: Date | null;
  }) => Promise<void>;
  random?: () => number;
  now?: () => Date;
}

export interface ProcessPushDeliveriesResult {
  claimed: number;
  sent: number;
  failed: number;
  retried: number;
}

const SAFE_METADATA_KEYS = new Set<string>([
  'order_id',
  'order_reference',
  'status',
  'payment_id',
  'tx_ref',
  'product_id',
  'product_name',
  'delivery_id',
  'milestone',
  'fulfillment_id',
  'order_item_id',
  'artisan_profile_id',
  'review_id',
  'submission_round',
  'decision',
  'event',
]);

const MAX_DELIVERY_ATTEMPTS = 8;
const MAX_RETRY_DELAY_MS = 30 * 60 * 1000;

function mapClaimRow(row: any): ClaimedPushDelivery {
  return {
    deliveryId: row.delivery_id,
    notificationId: row.notification_id,
    devicePushTokenId: row.device_push_token_id,
    expoPushToken: row.expo_push_token,
    platform: row.platform,
    recipientUserId: row.recipient_user_id,
    notificationType: row.notification_type,
    title: row.title,
    body: row.body,
    metadata:
      row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
        ? (row.metadata as Record<string, unknown>)
        : {},
    relatedEntityType: row.related_entity_type ?? null,
    relatedEntityId: row.related_entity_id ?? null,
    attemptCount: Number(row.attempt_count),
    claimExpiresAt: row.claim_expires_at,
    workerId: row.worker_id,
  };
}

export function buildExpoPushMessage(delivery: ClaimedPushDelivery): ExpoPushMessage {
  const data: Record<string, unknown> = {
    notification_id: delivery.notificationId,
    notification_type: delivery.notificationType,
  };

  for (const key of SAFE_METADATA_KEYS) {
    const value = delivery.metadata[key];
    if (
      value === null ||
      value === undefined ||
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      if (value !== undefined) {
        data[key] = value;
      }
    }
  }

  if (delivery.relatedEntityType && delivery.relatedEntityId) {
    data.related_entity_type = delivery.relatedEntityType;
    data.related_entity_id = delivery.relatedEntityId;
  }

  return {
    to: delivery.expoPushToken,
    title: delivery.title,
    body: delivery.body,
    data,
  };
}

export function classifyExpoPushTicketError(ticket: ExpoPushTicket): {
  retryable: boolean;
  errorCode: string;
  deactivateToken: boolean;
} {
  const code = ticket.details?.error;
  const errorCode = typeof code === 'string' && code.trim() ? code.trim() : 'EXPO_TICKET_ERROR';

  if (errorCode === 'DeviceNotRegistered') {
    return { retryable: false, errorCode, deactivateToken: true };
  }
  if (errorCode === 'MessageRateExceeded') {
    return { retryable: true, errorCode, deactivateToken: false };
  }
  if (errorCode === 'MessageTooBig') {
    return { retryable: false, errorCode, deactivateToken: false };
  }
  if (errorCode === 'MismatchSenderId') {
    return { retryable: false, errorCode, deactivateToken: false };
  }
  if (errorCode === 'InvalidCredentials') {
    return { retryable: false, errorCode, deactivateToken: false };
  }

  return { retryable: false, errorCode, deactivateToken: false };
}

export function calculatePushRetryDelayMs(
  attemptCount: number,
  randomValue: number = Math.random()
): number {
  const safeAttempt = Math.max(1, Math.floor(attemptCount));
  const exponential = Math.min(
    MAX_RETRY_DELAY_MS,
    1000 * Math.pow(2, safeAttempt - 1)
  );
  const normalizedRandom = Number.isFinite(randomValue)
    ? Math.min(1, Math.max(0, randomValue))
    : Math.random();
  return Math.round(exponential * normalizedRandom);
}

function isRetryableClientError(err: unknown): boolean {
  if (err instanceof AppError) {
    if (err.code === 'EXPO_PUSH_TIMEOUT' || err.code === 'EXPO_PUSH_NETWORK_ERROR') {
      return true;
    }
    if (err.statusCode === 429 || err.statusCode >= 500) {
      return true;
    }
    return false;
  }
  return true;
}

function clientErrorCode(err: unknown): string {
  if (err instanceof AppError) {
    return err.code;
  }
  return 'EXPO_PUSH_CLIENT_ERROR';
}

async function defaultClaimPushDeliveries(
  workerId: string,
  batchSize: number,
  leaseSeconds: number
): Promise<ClaimedPushDelivery[]> {
  return withServiceRolePaymentTransaction(async (client: PoolClient) => {
    const res = await client.query(
      `SELECT delivery_id, notification_id, device_push_token_id, expo_push_token, platform,
              recipient_user_id, notification_type, title, body, metadata,
              related_entity_type, related_entity_id, attempt_count, claim_expires_at, worker_id
       FROM public.claim_push_deliveries($1::text, $2::integer, $3::integer)`,
      [workerId, batchSize, leaseSeconds]
    );
    return res.rows.map(mapClaimRow);
  });
}

async function defaultMarkPushDeliverySent(
  deliveryId: string,
  workerId: string,
  ticketId: string
): Promise<void> {
  await withServiceRolePaymentTransaction(async (client: PoolClient) => {
    await client.query('SELECT public.mark_push_delivery_sent($1::uuid, $2::text, $3::text)', [
      deliveryId,
      workerId,
      ticketId,
    ]);
  });
}

async function defaultMarkPushDeliveryFailed(input: {
  deliveryId: string;
  workerId: string;
  errorCode: string;
  errorMessage: string | null;
  httpStatus: number | null;
  nextRetryAt: Date | null;
}): Promise<void> {
  await withServiceRolePaymentTransaction(async (client: PoolClient) => {
    await client.query(
      'SELECT public.mark_push_delivery_failed($1::uuid, $2::text, $3::text, $4::text, $5::integer, $6::timestamptz)',
      [
        input.deliveryId,
        input.workerId,
        input.errorCode,
        input.errorMessage,
        input.httpStatus,
        input.nextRetryAt ? input.nextRetryAt.toISOString() : null,
      ]
    );
  });
}

export async function processClaimedPushDeliveries(
  deliveries: ClaimedPushDelivery[],
  deps: PushDeliveryServiceDeps = {}
): Promise<ProcessPushDeliveriesResult> {
  const client = deps.expoPushClient ?? createExpoPushClient();
  const markSent = deps.markPushDeliverySent ?? defaultMarkPushDeliverySent;
  const markFailed = deps.markPushDeliveryFailed ?? defaultMarkPushDeliveryFailed;
  const random = deps.random ?? Math.random;
  const now = deps.now ?? (() => new Date());

  const result: ProcessPushDeliveriesResult = {
    claimed: deliveries.length,
    sent: 0,
    failed: 0,
    retried: 0,
  };

  const unsent: ClaimedPushDelivery[] = [];
  const messages: ExpoPushMessage[] = [];
  const messageDeliveryIds: string[] = [];

  for (const delivery of deliveries) {
    if (!delivery.expoPushToken || delivery.attemptCount >= MAX_DELIVERY_ATTEMPTS) {
      try {
        await markFailed({
          deliveryId: delivery.deliveryId,
          workerId: delivery.workerId,
          errorCode: 'MAX_DELIVERY_ATTEMPTS_EXCEEDED',
          errorMessage: 'Delivery reached the maximum attempt count.',
          httpStatus: null,
          nextRetryAt: null,
        });
        result.failed += 1;
      } catch {
        // Keep processing other deliveries.
      }
      continue;
    }

    try {
      const message = buildExpoPushMessage(delivery);
      // Validate before sending so invalid local data is a permanent failure.
      if (message.to && !/^(Expo|Exponent)PushToken\[[^\]]+\]$/.test(message.to)) {
        throw new Error('invalid token');
      }
      messages.push(message);
      messageDeliveryIds.push(delivery.deliveryId);
      unsent.push(delivery);
    } catch {
      try {
        await markFailed({
          deliveryId: delivery.deliveryId,
          workerId: delivery.workerId,
          errorCode: 'INVALID_EXPO_PUSH_TOKEN',
          errorMessage: 'Invalid Expo push token.',
          httpStatus: null,
          nextRetryAt: null,
        });
        result.failed += 1;
      } catch {
        // Keep processing other deliveries.
      }
    }
  }

  if (messages.length === 0) {
    return result;
  }

  const groupSize = EXPO_PUSH_MAX_BATCH_SIZE;

  for (let groupStart = 0; groupStart < unsent.length; groupStart += groupSize) {
    const groupDeliveries = unsent.slice(groupStart, groupStart + groupSize);
    const groupMessages = messages.slice(groupStart, groupStart + groupSize);

    let tickets: ExpoPushTicket[] = [];
    let requestError: unknown = null;
    try {
      const sendResult = await client.sendMessages(groupMessages);
      tickets = sendResult.tickets;
    } catch (err) {
      requestError = err;
    }

    if (requestError) {
      const retryable = isRetryableClientError(requestError);
      const errorCode = clientErrorCode(requestError);
      const httpStatus =
        requestError instanceof AppError ? requestError.statusCode ?? null : null;

      for (const delivery of groupDeliveries) {
        const nextRetryAt = retryable
          ? new Date(now().getTime() + calculatePushRetryDelayMs(delivery.attemptCount, random()))
          : null;
        if (retryable) {
          result.retried += 1;
        } else {
          result.failed += 1;
        }

        try {
          await markFailed({
            deliveryId: delivery.deliveryId,
            workerId: delivery.workerId,
            errorCode,
            errorMessage: 'Expo push request failed.',
            httpStatus,
            nextRetryAt,
          });
        } catch {
          // Keep processing other deliveries.
        }
      }

      continue;
    }

    for (let i = 0; i < groupDeliveries.length; i += 1) {
      const delivery = groupDeliveries[i];
      const ticket = tickets[i];

      if (!ticket) {
        try {
          await markFailed({
            deliveryId: delivery.deliveryId,
            workerId: delivery.workerId,
            errorCode: 'MISSING_EXPO_TICKET',
            errorMessage: 'Expo push response did not include a ticket.',
            httpStatus: null,
            nextRetryAt: new Date(
              now().getTime() + calculatePushRetryDelayMs(delivery.attemptCount, random())
            ),
          });
          result.retried += 1;
        } catch {
          // Keep processing other deliveries.
        }
        continue;
      }

      if (ticket.status === 'ok' && typeof ticket.id === 'string' && ticket.id.trim()) {
        try {
          await markSent(delivery.deliveryId, delivery.workerId, ticket.id.trim());
          result.sent += 1;
        } catch {
          // Keep processing other deliveries.
        }
        continue;
      }

      const classification = classifyExpoPushTicketError(ticket);
      const retryable =
        classification.retryable && delivery.attemptCount < MAX_DELIVERY_ATTEMPTS;
      const nextRetryAt = retryable
        ? new Date(now().getTime() + calculatePushRetryDelayMs(delivery.attemptCount, random()))
        : null;

      if (retryable) {
        result.retried += 1;
      } else {
        result.failed += 1;
      }

      try {
        await markFailed({
          deliveryId: delivery.deliveryId,
          workerId: delivery.workerId,
          errorCode: classification.errorCode,
          errorMessage: ticket.message ?? 'Expo push ticket was rejected.',
          httpStatus: null,
          nextRetryAt,
        });
      } catch {
        // Keep processing other deliveries.
      }
    }
  }

  return result;
}

export async function processPushDeliveries(
  workerId: string,
  batchSize: number = 50,
  leaseSeconds: number = 300,
  deps: PushDeliveryServiceDeps = {}
): Promise<ProcessPushDeliveriesResult> {
  const claim = deps.claimPushDeliveries ?? defaultClaimPushDeliveries;
  const claimed = await claim(workerId, batchSize, leaseSeconds);
  return processClaimedPushDeliveries(claimed, deps);
}
