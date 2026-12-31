import { PoolClient } from 'pg';

import {
  EXPO_PUSH_MAX_BATCH_SIZE,
  EXPO_PUSH_MAX_RECEIPT_BATCH_SIZE,
  type ExpoPushReceipt,
} from './expoPush.client';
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

export interface ClaimedPushReceipt {
  deliveryId: string;
  notificationId: string;
  devicePushTokenId: string;
  expoPushTicketId: string;
  sentAt: string;
  receiptAttemptCount: number;
}

export interface ProcessPushReceiptsResult {
  claimed: number;
  ok: number;
  error: number;
  expired: number;
  rescheduled: number;
  skipped: number;
}

export interface PushReceiptServiceDeps {
  expoPushClient?: Pick<ExpoPushClient, 'getReceipts'>;
  claimPushReceiptChecks?: (
    batchSize: number,
    minAgeSeconds: number,
    leaseSeconds: number
  ) => Promise<ClaimedPushReceipt[]>;
  markPushReceiptResult?: (input: {
    deliveryId: string;
    receiptStatus: 'pending' | 'ok' | 'error' | 'expired';
    errorCode: string | null;
    errorMessage: string | null;
    nextCheckAt: Date | null;
  }) => Promise<boolean>;
  random?: () => number;
  now?: () => Date;
  expiryMs?: number;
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
const RECEIPT_EXPIRY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_RECEIPT_MIN_AGE_SECONDS = 15 * 60;
const DEFAULT_RECEIPT_LEASE_SECONDS = 300;
const DEFAULT_RECEIPT_BATCH_SIZE = 200;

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

export function classifyExpoPushReceiptError(receipt: ExpoPushReceipt): {
  retryable: boolean;
  errorCode: string;
  deactivateToken: boolean;
} {
  const code = receipt.details?.error;
  const errorCode =
    typeof code === 'string' && code.trim() ? code.trim().slice(0, 128) : 'EXPO_RECEIPT_ERROR';

  if (errorCode === 'DeviceNotRegistered') {
    return { retryable: false, errorCode, deactivateToken: true };
  }
  if (errorCode === 'MessageRateExceeded') {
    return { retryable: true, errorCode, deactivateToken: false };
  }
  if (
    errorCode === 'MessageTooBig' ||
    errorCode === 'MismatchSenderId' ||
    errorCode === 'InvalidCredentials'
  ) {
    return { retryable: false, errorCode, deactivateToken: false };
  }

  return { retryable: false, errorCode, deactivateToken: false };
}

function mapClaimReceiptRow(row: any): ClaimedPushReceipt {
  return {
    deliveryId: row.delivery_id,
    notificationId: row.notification_id,
    devicePushTokenId: row.device_push_token_id,
    expoPushTicketId: row.expo_push_ticket_id,
    sentAt: row.sent_at instanceof Date ? row.sent_at.toISOString() : String(row.sent_at),
    receiptAttemptCount: Number(row.receipt_attempt_count),
  };
}

async function defaultClaimPushReceiptChecks(
  batchSize: number,
  minAgeSeconds: number,
  leaseSeconds: number
): Promise<ClaimedPushReceipt[]> {
  return withServiceRolePaymentTransaction(async (client: PoolClient) => {
    const res = await client.query(
      `SELECT delivery_id, notification_id, device_push_token_id,
              expo_push_ticket_id, sent_at, receipt_attempt_count
       FROM public.claim_push_receipt_checks($1::integer, $2::integer, $3::integer)`,
      [batchSize, minAgeSeconds, leaseSeconds]
    );
    return res.rows.map(mapClaimReceiptRow);
  });
}

async function defaultMarkPushReceiptResult(input: {
  deliveryId: string;
  receiptStatus: 'pending' | 'ok' | 'error' | 'expired';
  errorCode: string | null;
  errorMessage: string | null;
  nextCheckAt: Date | null;
}): Promise<boolean> {
  return withServiceRolePaymentTransaction(async (client: PoolClient) => {
    const res = await client.query<{ result: string | null }>(
      `SELECT public.mark_push_receipt_result(
         $1::uuid,
         $2::text,
         $3::text,
         $4::text,
         $5::timestamptz
       ) AS result`,
      [
        input.deliveryId,
        input.receiptStatus,
        input.errorCode,
        input.errorMessage,
        input.nextCheckAt ? input.nextCheckAt.toISOString() : null,
      ]
    );
    return Boolean(res.rows[0]?.result);
  });
}

function isReceiptExpired(sentAtIso: string, nowMs: number, expiryMs: number): boolean {
  const sentMs = Date.parse(sentAtIso);
  if (!Number.isFinite(sentMs)) {
    return false;
  }
  return nowMs - sentMs >= expiryMs;
}

function computeReceiptNextCheckAt(
  attemptCount: number,
  nowMs: number,
  randomValue: number
): Date {
  // Minimum 5s backoff scaling with existing bounded exponential jitter up to 30 min.
  const delayMs = Math.max(5000, calculatePushRetryDelayMs(attemptCount + 3, randomValue));
  return new Date(nowMs + delayMs);
}

export async function processClaimedPushReceipts(
  claimed: ClaimedPushReceipt[],
  deps: PushReceiptServiceDeps = {}
): Promise<ProcessPushReceiptsResult> {
  const client = deps.expoPushClient ?? createExpoPushClient();
  const markResult = deps.markPushReceiptResult ?? defaultMarkPushReceiptResult;
  const random = deps.random ?? Math.random;
  const now = deps.now ?? (() => new Date());
  const expiryMs = deps.expiryMs ?? RECEIPT_EXPIRY_MS;

  const result: ProcessPushReceiptsResult = {
    claimed: claimed.length,
    ok: 0,
    error: 0,
    expired: 0,
    rescheduled: 0,
    skipped: 0,
  };

  if (claimed.length === 0) {
    return result;
  }

  for (let start = 0; start < claimed.length; start += EXPO_PUSH_MAX_RECEIPT_BATCH_SIZE) {
    const group = claimed.slice(start, start + EXPO_PUSH_MAX_RECEIPT_BATCH_SIZE);
    const ticketIds = group.map((item) => item.expoPushTicketId);

    let receiptMap: Record<string, ExpoPushReceipt> = {};
    let requestError: unknown = null;
    try {
      const response = await client.getReceipts(ticketIds);
      receiptMap = response.receipts;
    } catch (err) {
      requestError = err;
    }

    const nowMs = now().getTime();

    if (requestError) {
      const errorCode = clientErrorCode(requestError);
      const retryable = isRetryableClientError(requestError);

      for (const item of group) {
        try {
          if (isReceiptExpired(item.sentAt, nowMs, expiryMs)) {
            const updated = await markResult({
              deliveryId: item.deliveryId,
              receiptStatus: 'expired',
              errorCode: 'EXPO_RECEIPT_EXPIRED',
              errorMessage: 'Expo push receipt expired after 24 hours.',
              nextCheckAt: null,
            });
            if (updated) result.expired += 1;
            else result.skipped += 1;
            continue;
          }

          if (retryable) {
            const updated = await markResult({
              deliveryId: item.deliveryId,
              receiptStatus: 'pending',
              errorCode,
              errorMessage: 'Expo push receipt request failed; rescheduled.',
              nextCheckAt: computeReceiptNextCheckAt(item.receiptAttemptCount, nowMs, random()),
            });
            if (updated) result.rescheduled += 1;
            else result.skipped += 1;
          } else {
            const updated = await markResult({
              deliveryId: item.deliveryId,
              receiptStatus: 'error',
              errorCode,
              errorMessage: 'Expo push receipt request failed permanently.',
              nextCheckAt: null,
            });
            if (updated) result.error += 1;
            else result.skipped += 1;
          }
        } catch {
          // Keep processing other receipts.
        }
      }
      continue;
    }

    for (const item of group) {
      const receipt = receiptMap[item.expoPushTicketId];

      try {
        if (!receipt) {
          if (isReceiptExpired(item.sentAt, nowMs, expiryMs)) {
            const updated = await markResult({
              deliveryId: item.deliveryId,
              receiptStatus: 'expired',
              errorCode: 'EXPO_RECEIPT_EXPIRED',
              errorMessage: 'Expo push receipt was not available before expiry.',
              nextCheckAt: null,
            });
            if (updated) result.expired += 1;
            else result.skipped += 1;
          } else {
            const updated = await markResult({
              deliveryId: item.deliveryId,
              receiptStatus: 'pending',
              errorCode: null,
              errorMessage: null,
              nextCheckAt: computeReceiptNextCheckAt(item.receiptAttemptCount, nowMs, random()),
            });
            if (updated) result.rescheduled += 1;
            else result.skipped += 1;
          }
          continue;
        }

        if (receipt.status === 'ok') {
          const updated = await markResult({
            deliveryId: item.deliveryId,
            receiptStatus: 'ok',
            errorCode: null,
            errorMessage: null,
            nextCheckAt: null,
          });
          if (updated) result.ok += 1;
          else result.skipped += 1;
          continue;
        }

        const classification = classifyExpoPushReceiptError(receipt);
        if (classification.retryable && !isReceiptExpired(item.sentAt, nowMs, expiryMs)) {
          const updated = await markResult({
            deliveryId: item.deliveryId,
            receiptStatus: 'pending',
            errorCode: classification.errorCode,
            errorMessage: receipt.message ?? 'Expo push receipt temporarily rate limited.',
            nextCheckAt: computeReceiptNextCheckAt(item.receiptAttemptCount, nowMs, random()),
          });
          if (updated) result.rescheduled += 1;
          else result.skipped += 1;
        } else {
          const updated = await markResult({
            deliveryId: item.deliveryId,
            receiptStatus: 'error',
            errorCode: classification.errorCode,
            errorMessage: receipt.message ?? 'Expo push receipt reported an error.',
            nextCheckAt: null,
          });
          if (updated) result.error += 1;
          else result.skipped += 1;
        }
      } catch {
        // Keep processing remaining receipts even if one DB update fails.
      }
    }
  }

  return result;
}

export async function processPushReceipts(
  batchSize: number = DEFAULT_RECEIPT_BATCH_SIZE,
  minAgeSeconds: number = DEFAULT_RECEIPT_MIN_AGE_SECONDS,
  leaseSeconds: number = DEFAULT_RECEIPT_LEASE_SECONDS,
  deps: PushReceiptServiceDeps = {}
): Promise<ProcessPushReceiptsResult> {
  const claim = deps.claimPushReceiptChecks ?? defaultClaimPushReceiptChecks;
  const claimed = await claim(batchSize, minAgeSeconds, leaseSeconds);
  return processClaimedPushReceipts(claimed, deps);
}
