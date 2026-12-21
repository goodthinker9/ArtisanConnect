import { apiRequest, ApiError, ApiNetworkError, ApiTimeoutError } from '@/lib/api';
import {
  InitiatePaymentRequest,
  InitiatePaymentResult,
  VerifyPaymentResult,
} from '@/types/payment';

export const PAYMENT_REQUEST_TIMEOUT_MS = 25000;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TX_REF_REGEX = /^[A-Za-z0-9_-]{1,64}$/;

function isSafeReturnUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol === 'https:' &&
      !parsed.username &&
      !parsed.password &&
      parsed.hostname.length > 0
    );
  } catch {
    return false;
  }
}

function isHttpsCheckoutUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function assertInitiatePaymentResult(candidate: unknown): InitiatePaymentResult {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    throw new Error('Payments API returned an unexpected initiation payload.');
  }

  const data = candidate as Partial<InitiatePaymentResult>;
  if (
    typeof data.payment_id !== 'string' ||
    typeof data.order_id !== 'string' ||
    typeof data.order_reference !== 'string' ||
    typeof data.tx_ref !== 'string' ||
    !TX_REF_REGEX.test(data.tx_ref) ||
    typeof data.provider !== 'string' ||
    typeof data.amount_etb !== 'number' ||
    !Number.isFinite(data.amount_etb) ||
    data.amount_etb <= 0 ||
    typeof data.amount_minor !== 'number' ||
    !Number.isSafeInteger(data.amount_minor) ||
    data.amount_minor <= 0 ||
    typeof data.currency !== 'string' ||
    typeof data.payment_status !== 'string' ||
    typeof data.checkout_url !== 'string' ||
    !isHttpsCheckoutUrl(data.checkout_url) ||
    typeof data.is_replay !== 'boolean' ||
    typeof data.created_at !== 'string'
  ) {
    throw new Error('Payments API returned an invalid payment initiation response.');
  }

  return data as InitiatePaymentResult;
}

function assertVerifyPaymentResult(
  candidate: unknown,
  expectedTxRef: string
): VerifyPaymentResult {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    throw new Error('Payments API returned an unexpected verification payload.');
  }

  const data = candidate as Partial<VerifyPaymentResult>;
  if (
    typeof data.payment_id !== 'string' ||
    typeof data.order_id !== 'string' ||
    typeof data.order_reference !== 'string' ||
    typeof data.order_status !== 'string' ||
    typeof data.tx_ref !== 'string' ||
    data.tx_ref !== expectedTxRef ||
    !(data.provider_reference === null || typeof data.provider_reference === 'string') ||
    typeof data.amount_etb !== 'number' ||
    !Number.isFinite(data.amount_etb) ||
    data.amount_etb <= 0 ||
    typeof data.amount_minor !== 'number' ||
    !Number.isSafeInteger(data.amount_minor) ||
    data.amount_minor <= 0 ||
    typeof data.currency !== 'string' ||
    typeof data.payment_status !== 'string' ||
    typeof data.is_server_verified !== 'boolean' ||
    !(data.verified_at === null || typeof data.verified_at === 'string') ||
    typeof data.requires_refund_review !== 'boolean' ||
    !(
      data.refund_review_reason === null || typeof data.refund_review_reason === 'string'
    ) ||
    typeof data.outcome !== 'string'
  ) {
    throw new Error('Payments API returned an invalid payment verification response.');
  }

  return data as VerifyPaymentResult;
}

function buildInitiatePayload(input: InitiatePaymentRequest): InitiatePaymentRequest {
  const orderId = input.order_id?.trim() ?? '';
  if (!UUID_REGEX.test(orderId)) {
    throw new Error('Order ID must be a valid UUID.');
  }

  const payload: InitiatePaymentRequest = {
    order_id: orderId,
  };

  if (input.idempotency_key !== undefined) {
    const trimmedKey = input.idempotency_key.trim();
    if (trimmedKey.length < 1 || trimmedKey.length > 128) {
      throw new Error('Payment idempotency key must be between 1 and 128 characters.');
    }
    payload.idempotency_key = trimmedKey;
  }

  if (input.return_url !== undefined) {
    const trimmedUrl = input.return_url.trim();
    if (!trimmedUrl || trimmedUrl.length > 500 || !isSafeReturnUrl(trimmedUrl)) {
      throw new Error('Return URL must be a valid https:// URL.');
    }
    payload.return_url = trimmedUrl;
  }

  return payload;
}

export function isValidPaymentTxRef(txRef: string): boolean {
  return TX_REF_REGEX.test(txRef.trim());
}

export function formatPaymentError(error: unknown): string {
  if (error instanceof ApiTimeoutError) {
    return 'The payment request timed out. Check your connection and retry or verify your payment status before starting a new attempt.';
  }

  if (error instanceof ApiNetworkError) {
    return error.message;
  }

  if (error instanceof ApiError) {
    if (error.status === 401 || error.code === 'UNAUTHORIZED' || error.code === 'INVALID_TOKEN') {
      return 'Your session has expired. Please sign in again to continue with payment.';
    }
    if (error.code === 'ACCOUNT_INACTIVE') {
      return 'Your account is not active. Contact support for help.';
    }
    if (error.status === 403 || error.code === 'FORBIDDEN_ROLE') {
      return 'Order payments are available for active customer accounts only.';
    }
    if (error.code === 'ORDER_NOT_FOUND') {
      return 'This order could not be found.';
    }
    if (error.code === 'PAYMENT_NOT_FOUND') {
      return 'This payment transaction could not be found.';
    }
    if (error.code === 'ORDER_ALREADY_PAID') {
      return 'This order has already been paid.';
    }
    if (error.code === 'ORDER_NOT_ELIGIBLE_FOR_PAYMENT') {
      return 'This order is no longer pending payment.';
    }
    if (error.code === 'ACTIVE_PAYMENT_EXISTS') {
      return 'A payment attempt is already in progress for this order. Verify its status before starting another attempt.';
    }
    if (error.code === 'PAYMENT_ATTEMPT_ENDED') {
      return 'This payment attempt has already ended. Start a new payment retry.';
    }
    if (error.code === 'PAYMENT_GATEWAY_NOT_CONFIGURED') {
      return 'Online payment is temporarily unavailable on the server. Please try again later.';
    }
    if (error.code === 'PAYMENT_GATEWAY_TIMEOUT' || error.status === 504) {
      return 'The payment provider took too long to respond. Retry safely or check your payment status.';
    }
    if (
      error.code === 'PAYMENT_GATEWAY_ERROR' ||
      error.code === 'PAYMENT_AMOUNT_MISMATCH' ||
      error.code === 'PAYMENT_CURRENCY_MISMATCH' ||
      error.code === 'PAYMENT_REFERENCE_MISMATCH'
    ) {
      return 'We could not confirm this transaction with Chapa right now. Please try verifying again shortly.';
    }
    if (error.code === 'VALIDATION_ERROR' || error.status === 400) {
      return error.message || 'Please check your payment request details.';
    }
    if (error.status >= 500) {
      return 'Something went wrong on the server while processing payment. Please try again.';
    }
    return error.message || 'Could not complete your payment request.';
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return 'Could not complete your payment request.';
}

export async function initiateOrderPayment(
  accessToken: string,
  input: InitiatePaymentRequest,
  signal?: AbortSignal
): Promise<InitiatePaymentResult> {
  const token = accessToken.trim();
  if (!token) {
    throw new Error('Authentication token is required to initiate payment.');
  }

  const payload = buildInitiatePayload(input);

  const response = await apiRequest<{ data: InitiatePaymentResult }>(
    '/api/v1/payments/initiate',
    {
      method: 'POST',
      body: payload,
      accessToken: token,
      signal,
      timeoutMs: PAYMENT_REQUEST_TIMEOUT_MS,
    }
  );

  return assertInitiatePaymentResult(response?.data);
}

export async function verifyOrderPayment(
  accessToken: string,
  txRef: string,
  signal?: AbortSignal
): Promise<VerifyPaymentResult> {
  const token = accessToken.trim();
  if (!token) {
    throw new Error('Authentication token is required to verify payment.');
  }

  const trimmedTxRef = txRef.trim();
  if (!TX_REF_REGEX.test(trimmedTxRef)) {
    throw new Error('Invalid payment transaction reference.');
  }

  const response = await apiRequest<{ data: VerifyPaymentResult }>(
    `/api/v1/payments/${encodeURIComponent(trimmedTxRef)}/verify`,
    {
      method: 'POST',
      accessToken: token,
      signal,
      timeoutMs: PAYMENT_REQUEST_TIMEOUT_MS,
    }
  );

  return assertVerifyPaymentResult(response?.data, trimmedTxRef);
}
