import { ApiError, ApiNetworkError, apiRequest } from '../lib/api';
import {
  AdminReviewMutationResponse,
  AdminReviewRecord,
  AdminReviewsResponse,
  ListAdminReviewsParams,
} from '../types/review';

export function formatAdminReviewError(error: unknown): string {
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
    if (error.status === 404 && error.code === 'REVIEW_NOT_FOUND') {
      return error.message || 'Review not found.';
    }
    return error.message || 'Could not complete the review moderation request.';
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return 'Could not complete the review moderation request.';
}

export async function listAdminReviews(
  params: ListAdminReviewsParams,
  signal?: AbortSignal
): Promise<AdminReviewsResponse> {
  const safePage = Math.max(1, Math.floor(params.page));
  const clampedLimit = Math.max(1, Math.min(50, Math.floor(params.limit)));

  const query = new URLSearchParams({
    page: String(safePage),
    limit: String(clampedLimit),
  });

  if (params.visibility && params.visibility !== 'all') {
    query.set('visibility', params.visibility);
  }
  if (params.rating !== undefined && params.rating >= 1 && params.rating <= 5) {
    query.set('rating', String(params.rating));
  }
  if (params.product_id && params.product_id.trim().length > 0) {
    query.set('product_id', params.product_id.trim());
  }
  if (params.search && params.search.trim().length > 0) {
    query.set('search', params.search.trim().slice(0, 100));
  }

  return apiRequest<AdminReviewsResponse>(
    `/api/v1/admin/reviews?${query.toString()}`,
    { signal }
  );
}

export async function updateAdminReviewVisibility(
  reviewId: string,
  isVisible: boolean,
  signal?: AbortSignal
): Promise<AdminReviewRecord> {
  const data = await apiRequest<AdminReviewMutationResponse>(
    `/api/v1/admin/reviews/${encodeURIComponent(reviewId)}/visibility`,
    {
      method: 'PATCH',
      body: { is_visible: isVisible },
      signal,
    }
  );
  return data.review;
}
