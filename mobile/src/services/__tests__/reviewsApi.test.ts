/// <reference types="jest" />

import { ApiError, ApiNetworkError, apiRequest } from '@/lib/api';
import {
  createReview,
  deleteReview,
  formatReviewError,
  listProductReviews,
  updateReview,
} from '@/services/reviewsApi';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    apiRequest: jest.fn(),
  };
});

const mockedApiRequest = apiRequest as jest.MockedFunction<typeof apiRequest>;

describe('reviewsApi', () => {
  beforeEach(() => {
    mockedApiRequest.mockReset();
  });

  it('lists product reviews with clamped pagination, /api/v1 path, and data envelope unwrapping', async () => {
    const payload = {
      reviews: [],
      summary: { average_rating: 0, review_count: 0 },
      pagination: { page: 1, limit: 50, total: 0, total_pages: 0 },
    };
    mockedApiRequest.mockResolvedValueOnce({ data: payload });

    const result = await listProductReviews('prod-1', { page: 0, limit: 100 });
    expect(mockedApiRequest).toHaveBeenCalledWith(
      '/api/v1/products/prod-1/reviews?page=1&limit=50',
      { method: 'GET', signal: undefined }
    );
    expect(result).toEqual(payload);
  });

  it('creates a review with trimmed optional fields, /api/v1 path, and unwraps data.review', async () => {
    const review = {
      id: 'rev-1',
      order_item_id: 'oi-1',
      product_id: 'prod-1',
      rating: 5,
      title: 'Great',
      comment: null,
      is_visible: true,
      created_at: '2026-12-30T00:00:00.000Z',
      updated_at: '2026-12-30T00:00:00.000Z',
    };
    mockedApiRequest.mockResolvedValueOnce({ data: { review } });

    const created = await createReview('tok-1', {
      order_item_id: 'oi-1',
      rating: 5,
      title: '  Great  ',
      comment: '   ',
    });

    expect(mockedApiRequest).toHaveBeenCalledWith('/api/v1/reviews', {
      method: 'POST',
      accessToken: 'tok-1',
      body: {
        order_item_id: 'oi-1',
        rating: 5,
        title: 'Great',
        comment: null,
      },
      signal: undefined,
    });
    expect(created).toEqual(review);
  });

  it('updates and deletes a review using /api/v1 PATCH/DELETE and unwraps data envelopes', async () => {
    const updated = { id: 'rev-1', rating: 4 };
    mockedApiRequest.mockResolvedValueOnce({ data: { review: updated } });

    const res = await updateReview('tok-1', 'rev-1', { rating: 4, title: null });
    expect(mockedApiRequest).toHaveBeenCalledWith('/api/v1/reviews/rev-1', {
      method: 'PATCH',
      accessToken: 'tok-1',
      body: { rating: 4, title: null },
      signal: undefined,
    });
    expect(res).toEqual(updated);

    mockedApiRequest.mockResolvedValueOnce({ data: { deleted_review_id: 'rev-1' } });
    const del = await deleteReview('tok-1', 'rev-1');
    expect(mockedApiRequest).toHaveBeenCalledWith('/api/v1/reviews/rev-1', {
      method: 'DELETE',
      accessToken: 'tok-1',
      signal: undefined,
    });
    expect(del).toEqual({ deleted_review_id: 'rev-1' });
  });

  it('maps review-specific API errors to user-friendly messages', () => {
    expect(formatReviewError(new ApiNetworkError('down'))).toMatch(/Could not reach/);
    expect(
      formatReviewError(new ApiError(409, 'REVIEW_ALREADY_EXISTS', 'dup'))
    ).toBe('You have already submitted a review for this item.');
    expect(
      formatReviewError(new ApiError(400, 'ORDER_NOT_DELIVERED', 'nope'))
    ).toBe('Reviews can only be submitted after the order has been delivered.');
    expect(
      formatReviewError(new ApiError(404, 'ORDER_ITEM_NOT_FOUND', 'missing'))
    ).toBe('This order item could not be found for your account.');
    expect(
      formatReviewError(new ApiError(404, 'REVIEW_NOT_FOUND', 'missing'))
    ).toBe('This review could not be found or no longer belongs to your account.');
  });
});
