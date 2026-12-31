import { apiRequest, ApiError, ApiNetworkError } from '@/lib/api';
import {
  AddWishlistItemResult,
  RemoveWishlistItemResult,
  WishlistItemRecord,
  WishlistResult,
} from '@/types/wishlist';

function normalizeWishlistItem(candidate: unknown): WishlistItemRecord | null {
  if (!candidate || typeof candidate !== 'object') {
    return null;
  }

  const row = candidate as Record<string, unknown>;
  const price = Number(row.price_etb);
  if (
    typeof row.product_id !== 'string' ||
    row.product_id.trim().length === 0 ||
    typeof row.name !== 'string' ||
    typeof row.artisan_name !== 'string' ||
    !Number.isFinite(price)
  ) {
    return null;
  }

  return {
    product_id: row.product_id,
    name: row.name,
    artisan_name: row.artisan_name,
    price_etb: price,
    image_url: typeof row.image_url === 'string' ? row.image_url : null,
    image_alt: typeof row.image_alt === 'string' ? row.image_alt : row.name,
    in_stock: Boolean(row.in_stock),
    saved_at: typeof row.saved_at === 'string' ? row.saved_at : '',
  };
}

function assertWishlistResult(candidate: unknown): WishlistResult {
  if (!candidate || typeof candidate !== 'object') {
    throw new Error('Wishlist API returned an unexpected response.');
  }

  const raw = candidate as Record<string, unknown>;
  if (!Array.isArray(raw.items) || !Array.isArray(raw.unavailable_product_ids)) {
    throw new Error('Wishlist API returned an invalid wishlist payload.');
  }

  const items: WishlistItemRecord[] = [];
  for (const entry of raw.items) {
    const normalized = normalizeWishlistItem(entry);
    if (normalized) {
      items.push(normalized);
    }
  }

  const unavailable_product_ids = raw.unavailable_product_ids.filter(
    (id): id is string => typeof id === 'string' && id.trim().length > 0
  );

  const product_ids = Array.isArray(raw.product_ids)
    ? raw.product_ids.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    : [...items.map((item) => item.product_id), ...unavailable_product_ids];

  return {
    items,
    unavailable_product_ids,
    product_ids,
  };
}

export function formatWishlistError(
  error: unknown,
  fallback = 'Could not update your wishlist. Please try again.'
): string {
  if (error instanceof ApiNetworkError) {
    return error.message || 'Could not reach the ArtisanConnect server.';
  }

  if (error instanceof ApiError) {
    if (
      error.status === 401 ||
      error.code === 'UNAUTHORIZED' ||
      error.code === 'INVALID_TOKEN'
    ) {
      return 'Your session has expired. Please sign in again to save items.';
    }
    if (error.code === 'PRODUCT_NOT_FOUND' || error.status === 404) {
      return 'This product is no longer available to save.';
    }
    if (error.status >= 500) {
      return 'Something went wrong on the server while updating your wishlist.';
    }
    return error.message || fallback;
  }

  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }

  return fallback;
}

export async function listWishlist(
  accessToken: string,
  signal?: AbortSignal
): Promise<WishlistResult> {
  const response = await apiRequest<{ data: WishlistResult }>('/api/v1/wishlist', {
    method: 'GET',
    accessToken,
    signal,
  });

  return assertWishlistResult(response?.data);
}

export async function addWishlistItem(
  accessToken: string,
  productId: string,
  signal?: AbortSignal
): Promise<AddWishlistItemResult> {
  const response = await apiRequest<{ data: AddWishlistItemResult }>(
    `/api/v1/wishlist/${encodeURIComponent(productId.trim())}`,
    {
      method: 'PUT',
      accessToken,
      signal,
    }
  );

  if (!response?.data || typeof response.data.product_id !== 'string') {
    throw new Error('Wishlist API returned an unexpected add response.');
  }

  return response.data;
}

export async function removeWishlistItem(
  accessToken: string,
  productId: string,
  signal?: AbortSignal
): Promise<RemoveWishlistItemResult> {
  const response = await apiRequest<{ data: RemoveWishlistItemResult }>(
    `/api/v1/wishlist/${encodeURIComponent(productId.trim())}`,
    {
      method: 'DELETE',
      accessToken,
      signal,
    }
  );

  if (!response?.data || typeof response.data.removed_product_id !== 'string') {
    throw new Error('Wishlist API returned an unexpected remove response.');
  }

  return response.data;
}
