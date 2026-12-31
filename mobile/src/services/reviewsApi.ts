import { apiRequest, ApiError, ApiNetworkError } from '@/lib/api';
import {
  CreateReviewInput,
  CustomerReviewRecord,
  DeleteReviewResult,
  ProductReviewsResult,
  UpdateReviewInput,
} from '@/types/review';

function normalizeOptionalText(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

export function formatReviewError(
  error: unknown,
  fallback = 'Could not complete your review request. Please try again.'
): string {
  if (error instanceof ApiNetworkError) {
    return 'Could not reach the ArtisanConnect server. Check your connection and try again.';
  }
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'REVIEW_ALREADY_EXISTS':
        return 'You have already submitted a review for this item.';
      case 'ORDER_NOT_DELIVERED':
        return 'Reviews can only be submitted after the order has been delivered.';
      case 'ORDER_ITEM_NOT_FOUND':
        return 'This order item could not be found for your account.';
      case 'REVIEW_NOT_FOUND':
        return 'This review could not be found or no longer belongs to your account.';
      default:
        return error.message || fallback;
    }
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return fallback;
}

export async function listProductReviews(
  productId: string,
  params: { page?: number; limit?: number } = {},
  signal?: AbortSignal
): Promise<ProductReviewsResult> {
  const page = Math.max(1, Math.floor(params.page ?? 1));
  const limit = Math.max(1, Math.min(50, Math.floor(params.limit ?? 10)));
  const query = `?page=${encodeURIComponent(String(page))}&limit=${encodeURIComponent(
    String(limit)
  )}`;

  const response = await apiRequest<{ data: ProductReviewsResult }>(
    `/api/v1/products/${encodeURIComponent(productId)}/reviews${query}`,
    {
      method: 'GET',
      signal,
    }
  );

  return response.data;
}

export async function createReview(
  accessToken: string,
  input: CreateReviewInput,
  signal?: AbortSignal
): Promise<CustomerReviewRecord> {
  const payload: {
    order_item_id: string;
    rating: number;
    title?: string | null;
    comment?: string | null;
  } = {
    order_item_id: input.order_item_id,
    rating: input.rating,
  };

  const title = normalizeOptionalText(input.title);
  if (title !== undefined) {
    payload.title = title;
  }

  const comment = normalizeOptionalText(input.comment);
  if (comment !== undefined) {
    payload.comment = comment;
  }

  const response = await apiRequest<{ data: { review: CustomerReviewRecord } }>(
    '/api/v1/reviews',
    {
      method: 'POST',
      accessToken,
      body: payload,
      signal,
    }
  );

  return response.data.review;
}

export async function updateReview(
  accessToken: string,
  reviewId: string,
  input: UpdateReviewInput,
  signal?: AbortSignal
): Promise<CustomerReviewRecord> {
  const payload: {
    rating?: number;
    title?: string | null;
    comment?: string | null;
  } = {};

  if (input.rating !== undefined) {
    payload.rating = input.rating;
  }

  const title = normalizeOptionalText(input.title);
  if (title !== undefined) {
    payload.title = title;
  }

  const comment = normalizeOptionalText(input.comment);
  if (comment !== undefined) {
    payload.comment = comment;
  }

  const response = await apiRequest<{ data: { review: CustomerReviewRecord } }>(
    `/api/v1/reviews/${encodeURIComponent(reviewId)}`,
    {
      method: 'PATCH',
      accessToken,
      body: payload,
      signal,
    }
  );

  return response.data.review;
}

export async function deleteReview(
  accessToken: string,
  reviewId: string,
  signal?: AbortSignal
): Promise<DeleteReviewResult> {
  const response = await apiRequest<{ data: DeleteReviewResult }>(
    `/api/v1/reviews/${encodeURIComponent(reviewId)}`,
    {
      method: 'DELETE',
      accessToken,
      signal,
    }
  );

  return response.data;
}
