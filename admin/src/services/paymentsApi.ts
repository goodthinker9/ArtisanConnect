import { ApiError, ApiNetworkError, apiRequest } from '../lib/api';
import {
  AdminPaymentDetail,
  AdminPaymentDetailResponse,
  AdminPaymentsListResponse,
  AdminPaymentsQuery,
  AdminReverifyPaymentResult,
  AdminRefundPaymentResult,
  RefundPaymentInput,
} from '../types/payment';

function extractValidationDetails(details: unknown): string | null {
  if (!Array.isArray(details)) return null;
  const messages = details
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const msg = (item as { message?: unknown }).message;
      return typeof msg === 'string' && msg.trim().length > 0 ? msg.trim() : null;
    })
    .filter((msg): msg is string => msg !== null);

  if (messages.length === 0) return null;
  return messages.join(' ');
}

export function formatPaymentError(error: unknown): string {
  if (error instanceof ApiNetworkError) {
    return error.message;
  }
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return 'Your session has expired. Sign in again and retry.';
    }
    if (error.status === 403) {
      return error.message || 'Administrator privileges are required.';
    }
    if (error.status === 404) {
      return error.message || 'Payment not found.';
    }
    if (error.status === 409) {
      return error.message || 'This payment action conflicts with the current state.';
    }
    if (error.status === 422) {
      const detailMessage = extractValidationDetails(error.details);
      if (detailMessage) {
        return detailMessage;
      }
      return (
        error.message ||
        'The payment request could not be processed. No local payment status change was recorded.'
      );
    }
    if (error.status === 502) {
      return error.message || 'Payment provider verification failed. No local payment status change was recorded.';
    }
    if (error.status === 503) {
      return (
        error.message ||
        'Payment verification is currently unavailable because the gateway is not configured.'
      );
    }
    if (error.status === 504) {
      return (
        error.message ||
        'Payment provider verification timed out. No local payment status change was confirmed.'
      );
    }
    if (error.status === 400 && error.code === 'VALIDATION_ERROR') {
      const detailMessage = extractValidationDetails(error.details);
      if (detailMessage) {
        return detailMessage;
      }
    }
    return error.message || 'Could not complete the payment request.';
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return 'Could not complete the payment request.';
}

export async function listAdminPayments(
  params: AdminPaymentsQuery,
  signal?: AbortSignal
): Promise<AdminPaymentsListResponse> {
  const safePage = Math.max(1, Math.floor(params.page));
  const clampedLimit = Math.max(1, Math.min(100, Math.floor(params.limit)));

  const query = new URLSearchParams({
    page: String(safePage),
    limit: String(clampedLimit),
  });

  if (params.provider) {
    query.set('provider', params.provider);
  }

  if (params.payment_status) {
    query.set('payment_status', params.payment_status);
  }

  if (params.is_server_verified !== undefined) {
    query.set('is_server_verified', String(params.is_server_verified));
  }

  if (params.requires_refund_review !== undefined) {
    query.set('requires_refund_review', String(params.requires_refund_review));
  }

  const trimmedSearch = params.search?.trim();
  if (trimmedSearch) {
    query.set('search', trimmedSearch);
  }

  const result = await apiRequest<AdminPaymentsListResponse>(
    `/api/v1/admin/payments?${query.toString()}`,
    { signal }
  );

  if (
    !result ||
    !Array.isArray(result.payments) ||
    !result.pagination ||
    typeof result.pagination.page !== 'number' ||
    typeof result.pagination.limit !== 'number' ||
    typeof result.pagination.total !== 'number' ||
    typeof result.pagination.total_pages !== 'number'
  ) {
    throw new Error('Admin payments API returned an unexpected list response.');
  }

  return result;
}

export async function getAdminPaymentById(
  paymentId: string,
  signal?: AbortSignal
): Promise<AdminPaymentDetail> {
  const result = await apiRequest<AdminPaymentDetailResponse>(
    `/api/v1/admin/payments/${encodeURIComponent(paymentId)}`,
    { signal }
  );

  if (!result || !result.payment || typeof result.payment.id !== 'string') {
    throw new Error('Admin payments API returned an unexpected payment detail response.');
  }

  return result.payment;
}

export async function verifyAdminPayment(
  paymentId: string
): Promise<AdminReverifyPaymentResult> {
  const result = await apiRequest<AdminReverifyPaymentResult>(
    `/api/v1/admin/payments/${encodeURIComponent(paymentId)}/verify`,
    {
      method: 'POST',
      body: {},
    }
  );

  if (!result || !result.payment || !result.verification) {
    throw new Error('Admin payments API returned an unexpected verification response.');
  }

  return result;
}

export async function recordAdminPaymentRefund(
  paymentId: string,
  input: RefundPaymentInput,
  signal?: AbortSignal
): Promise<AdminRefundPaymentResult> {
  const result = await apiRequest<AdminRefundPaymentResult>(
    `/api/v1/admin/payments/${encodeURIComponent(paymentId)}/refund`,
    {
      method: 'POST',
      body: input,
      signal,
    }
  );

  if (!result || !result.payment || typeof result.history_id !== 'string') {
    throw new Error('Admin payments API returned an unexpected refund response.');
  }

  return result;
}
