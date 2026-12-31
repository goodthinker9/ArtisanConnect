/// <reference types="jest" />

import { ApiError, ApiNetworkError, apiRequest } from '@/lib/api';
import {
  formatPublicArtisansError,
  getPublicArtisan,
  listPublicArtisans,
} from '@/services/publicArtisansApi';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    apiRequest: jest.fn(),
  };
});

const mockedApiRequest = apiRequest as jest.MockedFunction<typeof apiRequest>;

describe('publicArtisansApi', () => {
  beforeEach(() => {
    mockedApiRequest.mockReset();
  });

  it('fetches paginated public artisans list', async () => {
    const data = {
      artisans: [],
      pagination: { page: 1, limit: 20, total: 0, total_pages: 0 },
    };
    mockedApiRequest.mockResolvedValueOnce({ data });

    const res = await listPublicArtisans(1, 20);
    expect(mockedApiRequest).toHaveBeenCalledWith('/api/v1/artisans?page=1&limit=20', {
      signal: undefined,
    });
    expect(res).toEqual(data);
  });

  it('fetches public artisan detail and unwraps data.artisan safely', async () => {
    mockedApiRequest.mockResolvedValueOnce({
      data: {
        artisan: {
          id: 'art-1',
          business_name: 'Shiro Meda',
          slug: 'shiro-meda',
          craft_specialty: 'Weaving',
          region: 'Addis Ababa',
          city: 'Gullele',
          profile_image_url: null,
          representative_product_image_url: null,
          is_accepting_orders: true,
          bio: 'Handwoven heritage.',
          verified_at: '2026-12-01T00:00:00.000Z',
          published_product_count: 4,
        },
      },
    });

    const detail = await getPublicArtisan('art-1');
    expect(mockedApiRequest).toHaveBeenCalledWith('/api/v1/artisans/art-1', {
      signal: undefined,
    });
    expect(detail.business_name).toBe('Shiro Meda');
    expect(detail.published_product_count).toBe(4);
    expect(detail.bio).toBe('Handwoven heritage.');
  });

  it('maps ARTISAN_NOT_FOUND and network errors cleanly', () => {
    expect(formatPublicArtisansError(new ApiNetworkError('Offline'))).toBe('Offline');
    expect(
      formatPublicArtisansError(new ApiError(404, 'ARTISAN_NOT_FOUND', 'missing'))
    ).toBe('This artisan storefront is no longer available.');
  });
});
