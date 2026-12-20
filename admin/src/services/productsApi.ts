import { ApiError, ApiNetworkError, apiRequest } from '../lib/api';
import {
  AdminProductDetailResponse,
  AdminProductRecord,
  AdminProductsQueueResponse,
  ApproveProductInput,
  ListAdminProductsParams,
  ProductOverviewStatus,
  RejectProductInput,
} from '../types/product';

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

export function formatProductError(error: unknown): string {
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
    if (error.status === 400 && error.code === 'VALIDATION_ERROR') {
      const detailMessage = extractValidationDetails(error.details);
      if (detailMessage) {
        return detailMessage;
      }
    }
    return error.message || 'Could not load products from the moderation queue.';
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return 'Could not load products from the moderation queue.';
}

/**
 * Fetches paginated products for the admin moderation queue.
 * Omits status when undefined ("All products") and omits search when empty/whitespace.
 */
export async function listAdminProducts(
  params: ListAdminProductsParams,
  signal?: AbortSignal
): Promise<AdminProductsQueueResponse> {
  const query = new URLSearchParams({
    page: String(params.page),
    limit: String(params.limit),
  });

  if (params.status) {
    query.set('status', params.status);
  }

  const trimmedSearch = params.search?.trim();
  if (trimmedSearch) {
    query.set('search', trimmedSearch);
  }

  const result = await apiRequest<AdminProductsQueueResponse>(
    `/api/v1/admin/products?${query.toString()}`,
    { signal }
  );

  if (
    !result ||
    !Array.isArray(result.products) ||
    !result.pagination ||
    typeof result.pagination.page !== 'number' ||
    typeof result.pagination.limit !== 'number' ||
    typeof result.pagination.total !== 'number' ||
    typeof result.pagination.total_pages !== 'number'
  ) {
    throw new Error('Product moderation API returned an unexpected queue response.');
  }

  return result;
}

/**
 * Fetches only 1 product record per status to retrieve the authoritative backend
 * pagination.total count without downloading full product listings.
 */
export async function getProductStatusTotal(
  productStatus: ProductOverviewStatus,
  signal?: AbortSignal
): Promise<number> {
  const result = await listAdminProducts(
    {
      status: productStatus,
      page: 1,
      limit: 1,
    },
    signal
  );

  const total = result.pagination.total;
  if (!Number.isFinite(total) || total < 0) {
    throw new Error('Product moderation response did not include a valid pagination total.');
  }

  return total;
}

function parseProductDetailResponse(
  result: AdminProductDetailResponse
): AdminProductRecord {
  const product = result?.product;
  if (
    !product ||
    typeof product.id !== 'string' ||
    typeof product.name !== 'string' ||
    !product.category ||
    !product.artisan ||
    !product.artisan.owner ||
    !Array.isArray(product.images) ||
    !Array.isArray(product.options) ||
    !Array.isArray(product.variants) ||
    !Array.isArray(product.moderation_history)
  ) {
    throw new Error('Product moderation API returned an unexpected product response.');
  }

  return product;
}

/**
 * Fetches full details for a single product in the admin moderation workspace.
 * Backend envelope: `{ data: { product } }`.
 */
export async function getAdminProduct(
  productId: string,
  signal?: AbortSignal
): Promise<AdminProductRecord> {
  const result = await apiRequest<AdminProductDetailResponse>(
    `/api/v1/admin/products/${encodeURIComponent(productId)}`,
    { signal }
  );

  return parseProductDetailResponse(result);
}

/**
 * Approves a pending product listing, publishing it to the public catalog.
 */
export async function approveAdminProduct(
  productId: string,
  input: ApproveProductInput = {},
  signal?: AbortSignal
): Promise<AdminProductRecord> {
  const trimmedNotes = input.review_notes?.trim();
  const body: ApproveProductInput = trimmedNotes ? { review_notes: trimmedNotes } : {};

  const result = await apiRequest<AdminProductDetailResponse>(
    `/api/v1/admin/products/${encodeURIComponent(productId)}/approve`,
    {
      method: 'POST',
      body,
      signal,
    }
  );

  return parseProductDetailResponse(result);
}

/**
 * Rejects a pending product listing with a required rejection reason and optional notes.
 */
export async function rejectAdminProduct(
  productId: string,
  input: RejectProductInput,
  signal?: AbortSignal
): Promise<AdminProductRecord> {
  const trimmedReason = input.rejection_reason.trim();
  const trimmedNotes = input.review_notes?.trim();
  const body: RejectProductInput = {
    rejection_reason: trimmedReason,
    ...(trimmedNotes ? { review_notes: trimmedNotes } : {}),
  };

  const result = await apiRequest<AdminProductDetailResponse>(
    `/api/v1/admin/products/${encodeURIComponent(productId)}/reject`,
    {
      method: 'POST',
      body,
      signal,
    }
  );

  return parseProductDetailResponse(result);
}
