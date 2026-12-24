import { apiRequest, ApiError, ApiNetworkError } from '@/lib/api';
import {
  ArtisanFulfillmentActionInput,
  ArtisanFulfillmentStatus,
  ArtisanFulfillmentTransitionResult,
  ArtisanOrderDetail,
  ArtisanOrderListData,
  ArtisanOrdersQueryParams,
  RejectFulfillmentInput,
} from '@/types/artisanOrder';

const MAX_NOTES_LENGTH = 500;
const MAX_REASON_LENGTH = 500;
const MIN_REASON_LENGTH = 3;
const MAX_SEARCH_LENGTH = 100;
const MAX_IDEMPOTENCY_KEY_LENGTH = 128;

function assertOrderListData(candidate: unknown): ArtisanOrderListData {
  if (!candidate || typeof candidate !== 'object') {
    throw new Error('Artisan orders API returned an unexpected response.');
  }

  const list = candidate as Partial<ArtisanOrderListData>;
  if (
    !Array.isArray(list.items) ||
    typeof list.page !== 'number' ||
    typeof list.limit !== 'number' ||
    typeof list.total !== 'number'
  ) {
    throw new Error('Artisan orders API returned an invalid order list payload.');
  }

  return list as ArtisanOrderListData;
}

function assertOrderDetail(candidate: unknown): ArtisanOrderDetail {
  if (!candidate || typeof candidate !== 'object') {
    throw new Error('Artisan orders API returned an unexpected response.');
  }

  const detail = candidate as Partial<ArtisanOrderDetail>;
  if (
    typeof detail.id !== 'string' ||
    typeof detail.order_reference !== 'string' ||
    !Array.isArray(detail.items)
  ) {
    throw new Error('Artisan orders API returned an invalid order detail payload.');
  }

  return detail as ArtisanOrderDetail;
}

function assertTransitionResult(
  candidate: unknown
): ArtisanFulfillmentTransitionResult {
  if (!candidate || typeof candidate !== 'object') {
    throw new Error('Artisan orders API returned an unexpected response.');
  }

  const result = candidate as Partial<ArtisanFulfillmentTransitionResult>;
  if (
    typeof result.fulfillment_id !== 'string' ||
    typeof result.order_id !== 'string' ||
    typeof result.order_item_id !== 'string' ||
    typeof result.fulfillment_status !== 'string' ||
    typeof result.outcome !== 'string' ||
    typeof result.event_id !== 'string'
  ) {
    throw new Error('Artisan orders API returned an invalid transition payload.');
  }

  return result as ArtisanFulfillmentTransitionResult;
}

function serializeNotes(notes: string | null | undefined): string | null | undefined {
  if (notes === undefined) return undefined;
  if (notes === null) return null;
  const trimmed = notes.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > MAX_NOTES_LENGTH) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Notes cannot exceed 500 characters.');
  }
  return trimmed;
}

function serializeIdempotencyKey(key: string | undefined): string | undefined {
  if (key === undefined) return undefined;
  const trimmed = key.trim();
  if (trimmed.length === 0) return undefined;
  if (trimmed.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'Idempotency key must be between 1 and 128 characters.'
    );
  }
  return trimmed;
}

function serializeActionInput(
  input: ArtisanFulfillmentActionInput | undefined
): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  const notes = serializeNotes(input?.notes);
  if (notes !== undefined) {
    body.notes = notes;
  }
  const key = serializeIdempotencyKey(input?.idempotency_key);
  if (key !== undefined) {
    body.idempotency_key = key;
  }
  return body;
}

function serializeRejectInput(input: RejectFulfillmentInput): Record<string, unknown> {
  const reason = input.reason.trim();
  if (reason.length < MIN_REASON_LENGTH || reason.length > MAX_REASON_LENGTH) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'Rejection reason must be between 3 and 500 characters.'
    );
  }

  const body: Record<string, unknown> = { reason };
  const notes = serializeNotes(input.notes);
  if (notes !== undefined) {
    body.notes = notes;
  }
  const key = serializeIdempotencyKey(input.idempotency_key);
  if (key !== undefined) {
    body.idempotency_key = key;
  }
  return body;
}

function buildArtisanOrdersQueryString(params: ArtisanOrdersQueryParams = {}): string {
  const parts: string[] = [];

  if (params.order_status) {
    parts.push(`order_status=${encodeURIComponent(params.order_status)}`);
  }

  if (params.fulfillment_status) {
    parts.push(
      `fulfillment_status=${encodeURIComponent(params.fulfillment_status)}`
    );
  }

  const trimmedSearch = params.search?.trim().slice(0, MAX_SEARCH_LENGTH);
  if (trimmedSearch) {
    parts.push(`search=${encodeURIComponent(trimmedSearch)}`);
  }

  if (params.page !== undefined) {
    const page = Math.max(1, Math.floor(params.page));
    parts.push(`page=${encodeURIComponent(String(page))}`);
  }

  if (params.limit !== undefined) {
    const limit = Math.max(1, Math.min(100, Math.floor(params.limit)));
    parts.push(`limit=${encodeURIComponent(String(limit))}`);
  }

  return parts.length > 0 ? `?${parts.join('&')}` : '';
}

export async function listArtisanOrders(
  accessToken: string,
  params: ArtisanOrdersQueryParams = {},
  signal?: AbortSignal
): Promise<ArtisanOrderListData> {
  const queryString = buildArtisanOrdersQueryString(params);

  const response = await apiRequest<ArtisanOrderListData>(
    `/api/v1/artisans/me/orders${queryString}`,
    {
      method: 'GET',
      accessToken,
      signal,
    }
  );

  return assertOrderListData(response);
}

export async function getArtisanOrder(
  accessToken: string,
  orderId: string,
  signal?: AbortSignal
): Promise<ArtisanOrderDetail> {
  const response = await apiRequest<ArtisanOrderDetail>(
    `/api/v1/artisans/me/orders/${encodeURIComponent(orderId.trim())}`,
    {
      method: 'GET',
      accessToken,
      signal,
    }
  );

  return assertOrderDetail(response);
}

export async function acceptArtisanFulfillment(
  accessToken: string,
  orderId: string,
  orderItemId: string,
  input?: ArtisanFulfillmentActionInput,
  signal?: AbortSignal
): Promise<ArtisanFulfillmentTransitionResult> {
  const response = await apiRequest<ArtisanFulfillmentTransitionResult>(
    `/api/v1/artisans/me/orders/${encodeURIComponent(
      orderId.trim()
    )}/items/${encodeURIComponent(orderItemId.trim())}/accept`,
    {
      method: 'POST',
      accessToken,
      body: serializeActionInput(input),
      signal,
    }
  );

  return assertTransitionResult(response);
}

export async function rejectArtisanFulfillment(
  accessToken: string,
  orderId: string,
  orderItemId: string,
  input: RejectFulfillmentInput,
  signal?: AbortSignal
): Promise<ArtisanFulfillmentTransitionResult> {
  const response = await apiRequest<ArtisanFulfillmentTransitionResult>(
    `/api/v1/artisans/me/orders/${encodeURIComponent(
      orderId.trim()
    )}/items/${encodeURIComponent(orderItemId.trim())}/reject`,
    {
      method: 'POST',
      accessToken,
      body: serializeRejectInput(input),
      signal,
    }
  );

  return assertTransitionResult(response);
}

export async function prepareArtisanFulfillment(
  accessToken: string,
  orderId: string,
  orderItemId: string,
  input?: ArtisanFulfillmentActionInput,
  signal?: AbortSignal
): Promise<ArtisanFulfillmentTransitionResult> {
  const response = await apiRequest<ArtisanFulfillmentTransitionResult>(
    `/api/v1/artisans/me/orders/${encodeURIComponent(
      orderId.trim()
    )}/items/${encodeURIComponent(orderItemId.trim())}/preparing`,
    {
      method: 'POST',
      accessToken,
      body: serializeActionInput(input),
      signal,
    }
  );

  return assertTransitionResult(response);
}

export async function markArtisanFulfillmentReady(
  accessToken: string,
  orderId: string,
  orderItemId: string,
  input?: ArtisanFulfillmentActionInput,
  signal?: AbortSignal
): Promise<ArtisanFulfillmentTransitionResult> {
  const response = await apiRequest<ArtisanFulfillmentTransitionResult>(
    `/api/v1/artisans/me/orders/${encodeURIComponent(
      orderId.trim()
    )}/items/${encodeURIComponent(orderItemId.trim())}/ready-for-shipment`,
    {
      method: 'POST',
      accessToken,
      body: serializeActionInput(input),
      signal,
    }
  );

  return assertTransitionResult(response);
}

export { ApiError, ApiNetworkError };
export type { ArtisanFulfillmentStatus };
