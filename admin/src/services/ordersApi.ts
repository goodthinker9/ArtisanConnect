import { ApiError, ApiNetworkError, apiRequest } from '../lib/api';
import {
  AdminOrderDetails,
  AdminOrderTransitionResult,
  AdminOrdersQuery,
  AdminOrdersQueueResponse,
  CancelOrderInput,
  TransitionOrderStatusInput,
} from '../types/order';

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

export function formatOrderError(error: unknown): string {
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
    if (error.status === 404 && error.code === 'ORDER_NOT_FOUND') {
      return error.message || 'Order not found.';
    }
    if (error.status === 400 && error.code === 'VALIDATION_ERROR') {
      const detailMessage = extractValidationDetails(error.details);
      if (detailMessage) {
        return detailMessage;
      }
    }
    return error.message || 'Could not load orders from the backend.';
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return 'Could not load orders from the backend.';
}

/**
 * Fetches paginated orders for the admin orders queue.
 * Omits status when undefined ("All orders") and omits search when empty/whitespace.
 */
export async function listAdminOrders(
  params: AdminOrdersQuery,
  signal?: AbortSignal
): Promise<AdminOrdersQueueResponse> {
  const safePage = Math.max(1, Math.floor(params.page));
  const clampedLimit = Math.max(1, Math.min(100, Math.floor(params.limit)));

  const query = new URLSearchParams({
    page: String(safePage),
    limit: String(clampedLimit),
  });

  if (params.status) {
    query.set('status', params.status);
  }

  if (params.payment_status) {
    query.set('payment_status', params.payment_status);
  }

  if (params.requires_refund_review !== undefined) {
    query.set('requires_refund_review', String(params.requires_refund_review));
  }

  const trimmedSearch = params.search?.trim();
  if (trimmedSearch) {
    query.set('search', trimmedSearch);
  }

  const result = await apiRequest<AdminOrdersQueueResponse>(
    `/api/v1/admin/orders?${query.toString()}`,
    { signal }
  );

  if (
    !result ||
    !Array.isArray(result.orders) ||
    !result.pagination ||
    typeof result.pagination.page !== 'number' ||
    typeof result.pagination.limit !== 'number' ||
    typeof result.pagination.total !== 'number' ||
    typeof result.pagination.total_pages !== 'number'
  ) {
    throw new Error('Admin orders API returned an unexpected queue response.');
  }

  return result;
}

/**
 * Fetches full read-only order details, item snapshots, address snapshot,
 * payment attempts, delivery record, and tracking timeline.
 */
export async function getAdminOrderById(
  orderId: string,
  signal?: AbortSignal
): Promise<AdminOrderDetails> {
  const result = await apiRequest<AdminOrderDetails>(
    `/api/v1/admin/orders/${encodeURIComponent(orderId)}`,
    { signal }
  );

  if (
    !result ||
    !result.order ||
    typeof result.order.id !== 'string' ||
    typeof result.order.order_reference !== 'string' ||
    !result.order.customer ||
    typeof result.order.customer.full_name !== 'string' ||
    !Array.isArray(result.items) ||
    !Array.isArray(result.payments) ||
    !Array.isArray(result.tracking_events)
  ) {
    throw new Error('Admin orders API returned an unexpected order details response.');
  }

  return result;
}

/**
 * Transitions an order to a new status (processing, shipped, or delivered).
 */
export async function transitionAdminOrderStatus(
  orderId: string,
  input: TransitionOrderStatusInput
): Promise<AdminOrderTransitionResult> {
  const result = await apiRequest<AdminOrderTransitionResult>(
    `/api/v1/admin/orders/${encodeURIComponent(orderId)}/status`,
    {
      method: 'POST',
      body: input,
    }
  );

  if (!result || !result.order || !result.transition) {
    throw new Error('Admin orders API returned an unexpected transition response.');
  }

  return result;
}

/**
 * Cancels an order with a required reason.
 */
export async function cancelAdminOrder(
  orderId: string,
  input: CancelOrderInput
): Promise<AdminOrderTransitionResult> {
  const result = await apiRequest<AdminOrderTransitionResult>(
    `/api/v1/admin/orders/${encodeURIComponent(orderId)}/cancel`,
    {
      method: 'POST',
      body: input,
    }
  );

  if (!result || !result.order || !result.transition) {
    throw new Error('Admin orders API returned an unexpected cancellation response.');
  }

  return result;
}
