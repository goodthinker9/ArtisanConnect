import { apiRequest, ApiError, ApiNetworkError } from '@/lib/api';
import {
  AddCartItemData,
  AddCartItemInput,
  ClearCartData,
  CustomerCartView,
  RemoveCartItemData,
  UpdateCartItemInput,
} from '@/types/cart';

export const EMPTY_CUSTOMER_CART: CustomerCartView = {
  id: null,
  status: 'active',
  currency: 'ETB',
  items: [],
  total_quantity: 0,
  available_item_count: 0,
  unavailable_item_count: 0,
  subtotal_etb: 0,
  has_unavailable_items: false,
};

function assertCartView(cart: unknown): CustomerCartView {
  if (!cart || typeof cart !== 'object') {
    throw new Error('Cart API returned an unexpected response.');
  }
  const candidate = cart as Partial<CustomerCartView>;
  if (
    candidate.status !== 'active' ||
    candidate.currency !== 'ETB' ||
    !Array.isArray(candidate.items) ||
    typeof candidate.total_quantity !== 'number' ||
    typeof candidate.available_item_count !== 'number' ||
    typeof candidate.unavailable_item_count !== 'number' ||
    typeof candidate.subtotal_etb !== 'number' ||
    typeof candidate.has_unavailable_items !== 'boolean'
  ) {
    throw new Error('Cart API returned an invalid cart payload.');
  }
  return candidate as CustomerCartView;
}

export function formatCartError(error: unknown): string {
  if (error instanceof ApiNetworkError) {
    return error.message;
  }

  if (error instanceof ApiError) {
    if (error.status === 401 || error.code === 'UNAUTHORIZED' || error.code === 'INVALID_TOKEN') {
      return 'Your session has expired. Please sign in again to manage your cart.';
    }
    if (error.code === 'ACCOUNT_INACTIVE') {
      return 'Your account is not active. Contact support for help.';
    }
    if (error.status === 403) {
      return 'Shopping cart actions require a customer account.';
    }
    if (error.code === 'VARIANT_NOT_FOUND') {
      return 'This product variant is no longer available.';
    }
    if (error.code === 'CART_ITEM_NOT_FOUND') {
      return 'This item is no longer in your cart.';
    }
    if (error.code === 'ARTISAN_NOT_ACCEPTING_ORDERS') {
      return 'This artisan is not currently accepting orders.';
    }
    if (error.code === 'VARIANT_UNAVAILABLE') {
      return 'Selected product variant is currently unavailable.';
    }
    if (
      error.code === 'INSUFFICIENT_STOCK' ||
      error.code === 'CART_VALIDATION_ERROR' ||
      error.code === 'VALIDATION_ERROR' ||
      error.status === 400 ||
      error.status === 409
    ) {
      return error.message || 'Your cart request could not be completed.';
    }
    if (error.status >= 500) {
      return 'Something went wrong on the server while updating your cart. Please try again.';
    }
    return error.message || 'Could not update your cart. Please try again.';
  }

  return 'Could not update your cart. Please try again.';
}

export async function getCart(
  accessToken: string,
  signal?: AbortSignal
): Promise<CustomerCartView> {
  const response = await apiRequest<{ data: { cart: CustomerCartView } }>('/api/v1/cart', {
    method: 'GET',
    accessToken,
    signal,
  });

  return assertCartView(response?.data?.cart);
}

export async function addCartItem(
  accessToken: string,
  input: AddCartItemInput,
  signal?: AbortSignal
): Promise<AddCartItemData> {
  const response = await apiRequest<{ data: AddCartItemData }>('/api/v1/cart/items', {
    method: 'POST',
    body: input,
    accessToken,
    signal,
  });

  const cart = assertCartView(response?.data?.cart);
  if (typeof response?.data?.item_id !== 'string') {
    throw new Error('Cart API returned an invalid cart item identifier.');
  }

  return {
    item_id: response.data.item_id,
    cart,
  };
}

export async function updateCartItem(
  accessToken: string,
  itemId: string,
  input: UpdateCartItemInput,
  signal?: AbortSignal
): Promise<CustomerCartView> {
  const response = await apiRequest<{ data: { cart: CustomerCartView } }>(
    `/api/v1/cart/items/${encodeURIComponent(itemId)}`,
    {
      method: 'PATCH',
      body: input,
      accessToken,
      signal,
    }
  );

  return assertCartView(response?.data?.cart);
}

export async function removeCartItem(
  accessToken: string,
  itemId: string,
  signal?: AbortSignal
): Promise<RemoveCartItemData> {
  const response = await apiRequest<{ data: RemoveCartItemData }>(
    `/api/v1/cart/items/${encodeURIComponent(itemId)}`,
    {
      method: 'DELETE',
      accessToken,
      signal,
    }
  );

  const cart = assertCartView(response?.data?.cart);
  if (typeof response?.data?.deleted_item_id !== 'string') {
    throw new Error('Cart API returned an invalid removed item identifier.');
  }

  return {
    deleted_item_id: response.data.deleted_item_id,
    cart,
  };
}

export async function clearCustomerCart(
  accessToken: string,
  signal?: AbortSignal
): Promise<ClearCartData> {
  const response = await apiRequest<{ data: ClearCartData }>('/api/v1/cart', {
    method: 'DELETE',
    accessToken,
    signal,
  });

  const cart = assertCartView(response?.data?.cart);
  if (response?.data?.cleared !== true) {
    throw new Error('Cart API returned an invalid clear-cart response.');
  }

  return {
    cleared: true,
    cart,
  };
}
