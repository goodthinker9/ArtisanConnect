import { apiRequest, ApiError, ApiNetworkError } from '@/lib/api';
import {
  PublicArtisanDetail,
  PublicArtisanListData,
  PublicArtisanSummary,
} from '@/types/artisan';

export function formatPublicArtisansError(error: unknown): string {
  if (error instanceof ApiNetworkError) {
    return error.message;
  }
  if (error instanceof ApiError) {
    if (error.status === 404 && error.code === 'ARTISAN_NOT_FOUND') {
      return 'This artisan storefront is no longer available.';
    }
    return error.message || 'Could not load artisans from the server.';
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return 'Could not load artisans from the server.';
}

export async function listPublicArtisans(
  page = 1,
  limit = 20,
  signal?: AbortSignal
): Promise<PublicArtisanListData> {
  const safePage = Math.max(1, Math.floor(page));
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));

  const response = await apiRequest<{ data: PublicArtisanListData }>(
    `/api/v1/artisans?page=${safePage}&limit=${safeLimit}`,
    { signal }
  );

  if (
    !response?.data ||
    !Array.isArray(response.data.artisans) ||
    !response.data.pagination ||
    typeof response.data.pagination.page !== 'number' ||
    typeof response.data.pagination.limit !== 'number' ||
    typeof response.data.pagination.total !== 'number' ||
    typeof response.data.pagination.total_pages !== 'number'
  ) {
    throw new Error('Public artisans API returned an unexpected response.');
  }

  return response.data;
}

export async function getPublicArtisan(
  artisanId: string,
  signal?: AbortSignal
): Promise<PublicArtisanDetail> {
  const response = await apiRequest<{ data: { artisan: PublicArtisanDetail } }>(
    `/api/v1/artisans/${encodeURIComponent(artisanId.trim())}`,
    { signal }
  );

  const artisan = response?.data?.artisan;
  if (
    !artisan ||
    typeof artisan.id !== 'string' ||
    typeof artisan.business_name !== 'string' ||
    typeof artisan.craft_specialty !== 'string' ||
    typeof artisan.region !== 'string' ||
    typeof artisan.city !== 'string'
  ) {
    throw new Error('Public artisan API returned an unexpected storefront payload.');
  }

  return {
    ...artisan,
    bio: typeof artisan.bio === 'string' ? artisan.bio : null,
    verified_at: typeof artisan.verified_at === 'string' ? artisan.verified_at : null,
    profile_image_url:
      typeof artisan.profile_image_url === 'string' ? artisan.profile_image_url : null,
    representative_product_image_url:
      typeof artisan.representative_product_image_url === 'string'
        ? artisan.representative_product_image_url
        : null,
    is_accepting_orders: Boolean(artisan.is_accepting_orders),
    published_product_count:
      typeof artisan.published_product_count === 'number' &&
      Number.isFinite(artisan.published_product_count)
        ? artisan.published_product_count
        : 0,
  };
}

export type { PublicArtisanDetail, PublicArtisanSummary };
export { ApiError, ApiNetworkError };
