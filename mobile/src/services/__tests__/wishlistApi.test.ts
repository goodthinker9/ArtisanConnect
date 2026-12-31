/// <reference types="jest" />

import { ApiError, ApiNetworkError, apiRequest } from '@/lib/api';
import {
  addWishlistItem,
  formatWishlistError,
  listWishlist,
  removeWishlistItem,
} from '@/services/wishlistApi';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    apiRequest: jest.fn(),
  };
});

const mockedApiRequest = apiRequest as jest.MockedFunction<typeof apiRequest>;

describe('wishlistApi', () => {
  beforeEach(() => {
    mockedApiRequest.mockReset();
  });

  it('lists wishlist items from /api/v1/wishlist and unwraps/normalizes data envelope', async () => {
    mockedApiRequest.mockResolvedValueOnce({
      data: {
        items: [
          {
            product_id: 'prod-1',
            name: 'Tibeb Scarf',
            artisan_name: 'Loom Studio',
            price_etb: '1450',
            image_url: 'https://example.com/scarf.jpg',
            image_alt: null,
            in_stock: 1,
            saved_at: '2026-12-30T00:00:00.000Z',
          },
          { bad: true },
        ],
        unavailable_product_ids: ['prod-gone'],
        product_ids: ['prod-1', 'prod-gone'],
      },
    });

    const result = await listWishlist('tok-1');
    expect(mockedApiRequest).toHaveBeenCalledWith('/api/v1/wishlist', {
      method: 'GET',
      accessToken: 'tok-1',
      signal: undefined,
    });
    expect(result).toEqual({
      items: [
        {
          product_id: 'prod-1',
          name: 'Tibeb Scarf',
          artisan_name: 'Loom Studio',
          price_etb: 1450,
          image_url: 'https://example.com/scarf.jpg',
          image_alt: 'Tibeb Scarf',
          in_stock: true,
          saved_at: '2026-12-30T00:00:00.000Z',
        },
      ],
      unavailable_product_ids: ['prod-gone'],
      product_ids: ['prod-1', 'prod-gone'],
    });
  });

  it('adds and removes wishlist items with PUT and DELETE /api/v1/wishlist/:productId', async () => {
    mockedApiRequest.mockResolvedValueOnce({
      data: { product_id: 'prod-1', added: true },
    });
    const added = await addWishlistItem('tok-1', 'prod-1');
    expect(mockedApiRequest).toHaveBeenCalledWith('/api/v1/wishlist/prod-1', {
      method: 'PUT',
      accessToken: 'tok-1',
      signal: undefined,
    });
    expect(added).toEqual({ product_id: 'prod-1', added: true });

    mockedApiRequest.mockResolvedValueOnce({
      data: { removed_product_id: 'prod-1', removed: true },
    });
    const removed = await removeWishlistItem('tok-1', 'prod-1');
    expect(mockedApiRequest).toHaveBeenCalledWith('/api/v1/wishlist/prod-1', {
      method: 'DELETE',
      accessToken: 'tok-1',
      signal: undefined,
    });
    expect(removed).toEqual({ removed_product_id: 'prod-1', removed: true });
  });

  it('maps network, 401, 404, and 5xx errors cleanly', () => {
    expect(formatWishlistError(new ApiNetworkError('Offline'))).toBe('Offline');
    expect(formatWishlistError(new ApiError(401, 'UNAUTHORIZED', 'expired'))).toMatch(
      /session has expired/i
    );
    expect(
      formatWishlistError(new ApiError(404, 'PRODUCT_NOT_FOUND', 'missing'))
    ).toBe('This product is no longer available to save.');
    expect(formatWishlistError(new ApiError(500, 'INTERNAL_ERROR', 'boom'))).toMatch(
      /something went wrong on the server/i
    );
  });
});
