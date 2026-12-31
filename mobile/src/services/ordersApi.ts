import { apiRequest, ApiError, ApiNetworkError } from '@/lib/api';
import {
  CreateCustomerOrderInput,
  CreateInlineAddressOrderInput,
  CreateSavedAddressOrderInput,
  CustomerOrderDetailResult,
  CustomerOrderItem,
  CustomerOrderListData,
  CustomerOrdersQueryParams,
} from '@/types/order';
import { CustomerReviewRecord } from '@/types/review';

function normalizeHydratedReview(
  candidate: unknown,
  expectedOrderItemId: string
): CustomerReviewRecord | null {
  if (!candidate || typeof candidate !== 'object') {
    return null;
  }

  const record = candidate as Record<string, unknown>;
  const rating = Number(record.rating);

  if (
    typeof record.id !== 'string' ||
    record.id.trim().length === 0 ||
    typeof record.order_item_id !== 'string' ||
    record.order_item_id !== expectedOrderItemId ||
    typeof record.product_id !== 'string' ||
    record.product_id.trim().length === 0 ||
    !Number.isInteger(rating) ||
    rating < 1 ||
    rating > 5 ||
    (record.title !== null && record.title !== undefined && typeof record.title !== 'string') ||
    (record.comment !== null &&
      record.comment !== undefined &&
      typeof record.comment !== 'string') ||
    typeof record.is_visible !== 'boolean' ||
    typeof record.created_at !== 'string' ||
    typeof record.updated_at !== 'string'
  ) {
    return null;
  }

  return {
    id: record.id,
    order_item_id: record.order_item_id,
    product_id: record.product_id,
    rating,
    title: typeof record.title === 'string' ? record.title : null,
    comment: typeof record.comment === 'string' ? record.comment : null,
    is_visible: record.is_visible,
    created_at: record.created_at,
    updated_at: record.updated_at,
  };
}

function assertOrderDetailResult(candidate: unknown): CustomerOrderDetailResult {
  if (!candidate || typeof candidate !== 'object') {
    throw new Error('Orders API returned an unexpected response.');
  }

  const detail = candidate as Partial<CustomerOrderDetailResult>;
  if (
    !detail.order ||
    typeof detail.order.id !== 'string' ||
    typeof detail.order.order_reference !== 'string' ||
    !Array.isArray(detail.items) ||
    !Array.isArray(detail.payments) ||
    !Array.isArray(detail.tracking_events)
  ) {
    throw new Error('Orders API returned an invalid order detail payload.');
  }

  const normalizedItems: CustomerOrderItem[] = detail.items.map((item) => ({
    ...item,
    review: normalizeHydratedReview(item?.review, item?.id),
  }));

  return {
    ...(detail as CustomerOrderDetailResult),
    items: normalizedItems,
  };
}

function assertOrderListData(candidate: unknown): CustomerOrderListData {
  if (!candidate || typeof candidate !== 'object') {
    throw new Error('Orders API returned an unexpected response.');
  }

  const list = candidate as Partial<CustomerOrderListData>;
  if (
    !Array.isArray(list.orders) ||
    !list.pagination ||
    typeof list.pagination.page !== 'number' ||
    typeof list.pagination.limit !== 'number' ||
    typeof list.pagination.total !== 'number' ||
    typeof list.pagination.total_pages !== 'number'
  ) {
    throw new Error('Orders API returned an invalid order history payload.');
  }

  return list as CustomerOrderListData;
}

function buildOrdersQueryString(params: CustomerOrdersQueryParams = {}): string {
  const parts: string[] = [];

  if (params.status) {
    parts.push(`status=${encodeURIComponent(params.status)}`);
  }

  const trimmedSearch = params.search?.trim().slice(0, 100);
  if (trimmedSearch) {
    parts.push(`search=${encodeURIComponent(trimmedSearch)}`);
  }

  if (params.page !== undefined) {
    parts.push(`page=${encodeURIComponent(String(Math.max(1, Math.floor(params.page))))}`);
  }

  if (params.limit !== undefined) {
    parts.push(
      `limit=${encodeURIComponent(
        String(Math.max(1, Math.min(100, Math.floor(params.limit))))
      )}`
    );
  }

  return parts.length > 0 ? `?${parts.join('&')}` : '';
}

function buildCreateOrderPayload(
  input: CreateCustomerOrderInput
): CreateSavedAddressOrderInput | CreateInlineAddressOrderInput {
  const hasAddressId = 'address_id' in input && input.address_id !== undefined;
  const hasInlineAddress =
    'delivery_address' in input && input.delivery_address !== undefined;

  if (hasAddressId === hasInlineAddress) {
    throw new Error('Provide either address_id or delivery_address.');
  }

  const trimmedIdempotencyKey = input.idempotency_key?.trim();

  if (hasAddressId) {
    const savedInput = input as CreateSavedAddressOrderInput;
    return {
      address_id: savedInput.address_id.trim(),
      ...(trimmedIdempotencyKey ? { idempotency_key: trimmedIdempotencyKey } : {}),
    };
  }

  const inlineInput = input as CreateInlineAddressOrderInput;
  const addr = inlineInput.delivery_address;

  return {
    delivery_address: {
      recipient_name: addr.recipient_name.trim(),
      phone_number: addr.phone_number.trim(),
      region: addr.region.trim(),
      city: addr.city.trim(),
      street_address: addr.street_address.trim(),
      ...(addr.delivery_instructions !== undefined
        ? {
            delivery_instructions:
              addr.delivery_instructions === null
                ? null
                : addr.delivery_instructions.trim(),
          }
        : {}),
    },
    ...(trimmedIdempotencyKey ? { idempotency_key: trimmedIdempotencyKey } : {}),
  };
}

export function formatOrderError(error: unknown): string {
  if (error instanceof ApiNetworkError) {
    return error.message;
  }

  if (error instanceof ApiError) {
    if (error.status === 401 || error.code === 'UNAUTHORIZED' || error.code === 'INVALID_TOKEN') {
      return 'Your session has expired. Please sign in again to place or view orders.';
    }
    if (error.code === 'ACCOUNT_INACTIVE') {
      return 'Your account is not active. Contact support for help.';
    }
    if (error.status === 403 || error.code === 'FORBIDDEN_ROLE') {
      return 'Order placement and customer order history require a customer account.';
    }
    if (error.code === 'ORDER_NOT_FOUND') {
      return 'This order could not be found.';
    }
    if (error.code === 'ADDRESS_NOT_FOUND') {
      return 'The selected delivery address was not found. Please select or enter another address.';
    }
    if (error.code === 'CART_EMPTY') {
      return 'Your shopping cart is empty.';
    }
    if (error.code === 'ARTISAN_NOT_ACCEPTING_ORDERS') {
      return 'One or more artisans in your cart are not currently accepting orders.';
    }
    if (error.code === 'ITEM_UNAVAILABLE') {
      return 'One or more items in your cart are no longer available for purchase.';
    }
    if (error.code === 'INSUFFICIENT_STOCK') {
      return 'One or more items in your cart no longer have enough stock remaining.';
    }
    if (error.code === 'IDEMPOTENCY_CONFLICT') {
      return 'This checkout request conflicted with an earlier submission. Refresh your cart or check My Orders.';
    }
    if (error.code === 'ORDER_ALREADY_PAID') {
      return 'Paid orders cannot be cancelled directly. Please contact support for assistance.';
    }
    if (error.code === 'ORDER_NOT_CANCELLABLE') {
      return 'Only pending unpaid orders can be cancelled.';
    }
    if (error.code === 'VALIDATION_ERROR' || error.status === 400) {
      return error.message || 'Please check your order request details.';
    }
    if (error.status >= 500) {
      return 'Something went wrong on the server while processing your order. Please try again.';
    }
    return error.message || 'Could not process your order request.';
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return 'Could not process your order request.';
}

export async function createCustomerOrder(
  accessToken: string,
  input: CreateCustomerOrderInput,
  signal?: AbortSignal
): Promise<CustomerOrderDetailResult> {
  const payload = buildCreateOrderPayload(input);

  const response = await apiRequest<{ data: CustomerOrderDetailResult }>('/api/v1/orders', {
    method: 'POST',
    body: payload,
    accessToken,
    signal,
  });

  return assertOrderDetailResult(response?.data);
}

export async function listCustomerOrders(
  accessToken: string,
  params: CustomerOrdersQueryParams = {},
  signal?: AbortSignal
): Promise<CustomerOrderListData> {
  const queryString = buildOrdersQueryString(params);

  const response = await apiRequest<{ data: CustomerOrderListData }>(
    `/api/v1/orders${queryString}`,
    {
      method: 'GET',
      accessToken,
      signal,
    }
  );

  return assertOrderListData(response?.data);
}

export async function getCustomerOrder(
  accessToken: string,
  orderId: string,
  signal?: AbortSignal
): Promise<CustomerOrderDetailResult> {
  const response = await apiRequest<{ data: CustomerOrderDetailResult }>(
    `/api/v1/orders/${encodeURIComponent(orderId.trim())}`,
    {
      method: 'GET',
      accessToken,
      signal,
    }
  );

  return assertOrderDetailResult(response?.data);
}

export async function cancelCustomerOrder(
  accessToken: string,
  orderId: string,
  reason?: string | null,
  signal?: AbortSignal
): Promise<CustomerOrderDetailResult> {
  const body: { reason?: string | null } = {};
  if (reason !== undefined) {
    const trimmed = reason === null ? null : reason.trim();
    body.reason = trimmed && trimmed.length > 0 ? trimmed : null;
  }

  const response = await apiRequest<{ data: CustomerOrderDetailResult }>(
    `/api/v1/orders/${encodeURIComponent(orderId.trim())}/cancel`,
    {
      method: 'POST',
      body,
      accessToken,
      signal,
    }
  );

  return assertOrderDetailResult(response?.data);
}
