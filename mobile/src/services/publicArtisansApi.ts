import { apiRequest, ApiError, ApiNetworkError } from '@/lib/api';
import { PublicArtisanListData, PublicArtisanSummary } from '@/types/artisan';

export function formatPublicArtisansError(error: unknown): string {
  if (error instanceof ApiNetworkError) {
    return error.message;
  }
  if (error instanceof ApiError) {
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

export type { PublicArtisanSummary };
export { ApiError, ApiNetworkError };
