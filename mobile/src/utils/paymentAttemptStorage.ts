import Constants from 'expo-constants';
import * as Linking from 'expo-linking';

import { authStorage } from '@/lib/authStorage';
import {
  CustomerOrderDetailResult,
  CustomerOrderPayment,
} from '@/types/order';
import { VerifyPaymentResult } from '@/types/payment';

export const CONFIRMED_ORDER_STATUSES: ReadonlySet<string> = new Set([
  'confirmed',
  'processing',
  'shipped',
  'delivered',
]);

export interface StoredPaymentAttempt {
  customerId: string;
  orderId: string;
  idempotencyKey: string;
  txRef: string | null;
  updatedAt: string;
}

const PAYMENT_ATTEMPT_KEY_PREFIX = 'artisanconnect.payment_attempt';

function buildPaymentAttemptStorageKey(customerId: string, orderId: string): string {
  return `${PAYMENT_ATTEMPT_KEY_PREFIX}.${customerId}.${orderId}`;
}

function isValidStoredIdempotencyKey(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length >= 8 &&
    value.trim().length <= 128
  );
}

/**
 * Reads only non-sensitive per-order attempt correlation metadata
 * (`idempotencyKey` and `txRef`) strictly scoped to `customerId` + `orderId`.
 */
export async function readStoredPaymentAttempt(
  customerId: string,
  orderId: string
): Promise<StoredPaymentAttempt | null> {
  if (!customerId || !orderId) {
    return null;
  }

  try {
    const raw = await authStorage.getItem(
      buildPaymentAttemptStorageKey(customerId, orderId)
    );
    if (!raw) {
      return null;
    }

    const parsed = JSON.parse(raw) as Partial<StoredPaymentAttempt> | null;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.customerId !== customerId ||
      parsed.orderId !== orderId ||
      !isValidStoredIdempotencyKey(parsed.idempotencyKey)
    ) {
      return null;
    }

    const txRef =
      typeof parsed.txRef === 'string' && parsed.txRef.trim().length > 0
        ? parsed.txRef.trim()
        : null;

    return {
      customerId,
      orderId,
      idempotencyKey: parsed.idempotencyKey.trim(),
      txRef,
      updatedAt:
        typeof parsed.updatedAt === 'string'
          ? parsed.updatedAt
          : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function saveStoredPaymentAttempt(input: {
  customerId: string;
  orderId: string;
  idempotencyKey: string;
  txRef: string | null;
}): Promise<void> {
  if (
    !input.customerId ||
    !input.orderId ||
    !isValidStoredIdempotencyKey(input.idempotencyKey)
  ) {
    return;
  }

  const record: StoredPaymentAttempt = {
    customerId: input.customerId,
    orderId: input.orderId,
    idempotencyKey: input.idempotencyKey.trim(),
    txRef: input.txRef ? input.txRef.trim() : null,
    updatedAt: new Date().toISOString(),
  };

  try {
    await authStorage.setItem(
      buildPaymentAttemptStorageKey(input.customerId, input.orderId),
      JSON.stringify(record)
    );
  } catch {
    // Non-fatal: in-memory session ref remains active for current screen.
  }
}

export async function clearStoredPaymentAttempt(
  customerId: string,
  orderId: string
): Promise<void> {
  if (!customerId || !orderId) {
    return;
  }

  try {
    await authStorage.removeItem(buildPaymentAttemptStorageKey(customerId, orderId));
  } catch {
    // Ignore storage cleanup error.
  }
}

export function isValidHttpsCheckoutUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function isPublicHttpsReturnUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (
      parsed.protocol !== 'https:' ||
      parsed.username ||
      parsed.password ||
      !parsed.hostname
    ) {
      return false;
    }

    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '[::1]' ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export function resolveConfiguredHttpsReturnUrl(): string | undefined {
  const extra = Constants.expoConfig?.extra as { paymentReturnUrl?: unknown } | undefined;
  if (typeof extra?.paymentReturnUrl !== 'string') {
    return undefined;
  }
  const candidate = extra.paymentReturnUrl.trim();
  return candidate && isPublicHttpsReturnUrl(candidate) ? candidate : undefined;
}

export function isMatchingPaymentDeepLink(
  url: string,
  expectedOrderId: string
): boolean {
  try {
    const parsed = Linking.parse(url);
    const normalizedPath = (parsed.path ?? '').replace(/^\/+|\/+$/g, '').toLowerCase();
    const normalizedHost = (parsed.hostname ?? '').toLowerCase();
    const targetsPayment = normalizedPath === 'payment' || normalizedHost === 'payment';
    if (!targetsPayment) {
      return false;
    }

    const rawParamOrderId = parsed.queryParams?.orderId;
    const linkOrderId = Array.isArray(rawParamOrderId)
      ? rawParamOrderId[0]
      : rawParamOrderId;

    if (typeof linkOrderId === 'string' && linkOrderId.trim()) {
      return linkOrderId.trim().toLowerCase() === expectedOrderId.toLowerCase();
    }

    return true;
  } catch {
    return false;
  }
}

export function applyVerifyResultToOrderDetail(
  prev: CustomerOrderDetailResult | null,
  result: VerifyPaymentResult
): CustomerOrderDetailResult | null {
  if (!prev || prev.order.id !== result.order_id) {
    return prev;
  }

  const existingIndex = prev.payments.findIndex(
    (payment) => payment.id === result.payment_id || payment.tx_ref === result.tx_ref
  );

  const syncedPayment: CustomerOrderPayment = {
    id: result.payment_id,
    provider: existingIndex >= 0 ? prev.payments[existingIndex].provider : 'chapa',
    tx_ref: result.tx_ref,
    provider_reference: result.provider_reference,
    amount_etb: result.amount_etb,
    currency: result.currency,
    payment_status: result.payment_status,
    is_server_verified: result.is_server_verified,
    verified_at: result.verified_at,
    failure_reason:
      existingIndex >= 0 ? prev.payments[existingIndex].failure_reason : null,
    requires_refund_review: result.requires_refund_review,
    refund_review_reason: result.refund_review_reason,
    created_at:
      existingIndex >= 0
        ? prev.payments[existingIndex].created_at
        : new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  const nextPayments =
    existingIndex >= 0
      ? prev.payments.map((payment, index) =>
          index === existingIndex ? syncedPayment : payment
        )
      : [syncedPayment, ...prev.payments];

  return {
    ...prev,
    order: {
      ...prev.order,
      order_status: result.order_status,
    },
    payments: nextPayments,
  };
}
