import { File } from 'expo-file-system';

import { apiRequest, ApiError, ApiNetworkError, getApiBaseUrl } from '@/lib/api';
import { AppUser, ArtisanProfileSummary } from '@/types/auth';
import {
  ArtisanProduct,
  ArtisanProductImageMutationData,
  ArtisanProductListData,
  ArtisanProductStockData,
  CreateArtisanProductInput,
  DeleteArtisanProductImageData,
  UpdateArtisanProductInput,
  UpdateArtisanProductStockInput,
  UploadProductImageFile,
  UploadProductImageMetadata,
} from '@/types/product';

export const MAX_PRODUCT_STOCK_QUANTITY = 1000000;

export const MAX_PRODUCT_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;
export const MAX_PRODUCT_IMAGES_PER_PRODUCT = 8;
export const ALLOWED_PRODUCT_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export function inferProductImageMimeType(
  fileName: string,
  declaredMime?: string | null
): string {
  const normalized = (declaredMime ?? '').trim().toLowerCase();
  if (normalized === 'image/jpg') {
    return 'image/jpeg';
  }
  if (ALLOWED_PRODUCT_IMAGE_MIME_TYPES.has(normalized)) {
    return normalized;
  }

  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
    return 'image/jpeg';
  }
  if (lower.endsWith('.png')) {
    return 'image/png';
  }
  if (lower.endsWith('.webp')) {
    return 'image/webp';
  }
  return normalized;
}

export function validateProductImageFile(file: UploadProductImageFile): string | null {
  if (typeof file.size === 'number') {
    if (file.size <= 0) {
      return 'The selected image file is empty.';
    }
    if (file.size > MAX_PRODUCT_IMAGE_SIZE_BYTES) {
      return 'Image exceeds the 5 MB size limit.';
    }
  }

  const resolvedMime = inferProductImageMimeType(file.name, file.mimeType);
  if (!ALLOWED_PRODUCT_IMAGE_MIME_TYPES.has(resolvedMime)) {
    return 'Only JPEG, PNG, and WebP images are supported.';
  }

  return null;
}

/**
 * Matches backend getApprovedArtisanProfileId eligibility:
 * active account, artisan or admin role, and an approved artisan profile.
 */
export function isEligibleArtisanShopUser(
  user: AppUser | null,
  artisanProfile: ArtisanProfileSummary | null
): boolean {
  if (!user || !artisanProfile) return false;
  if (user.account_status !== 'active') return false;
  if (user.role !== 'artisan' && user.role !== 'admin') return false;
  return artisanProfile.verification_status === 'approved';
}

export async function listArtisanProducts(
  accessToken: string,
  page = 1,
  limit = 20
): Promise<ArtisanProductListData> {
  const response = await apiRequest<{ data: ArtisanProductListData }>(
    `/api/v1/artisans/me/products?page=${page}&limit=${limit}`,
    { accessToken }
  );
  return response.data;
}

export async function getArtisanProduct(
  accessToken: string,
  productId: string
): Promise<ArtisanProduct> {
  const response = await apiRequest<{ data: { product: ArtisanProduct } }>(
    `/api/v1/artisans/me/products/${productId}`,
    { accessToken }
  );
  return response.data.product;
}

export async function createArtisanProduct(
  accessToken: string,
  input: CreateArtisanProductInput
): Promise<ArtisanProduct> {
  const response = await apiRequest<{ data: { product: ArtisanProduct } }>(
    '/api/v1/artisans/me/products',
    {
      method: 'POST',
      accessToken,
      body: input,
    }
  );
  return response.data.product;
}

export async function updateArtisanProduct(
  accessToken: string,
  productId: string,
  input: UpdateArtisanProductInput
): Promise<ArtisanProduct> {
  const response = await apiRequest<{ data: { product: ArtisanProduct } }>(
    `/api/v1/artisans/me/products/${productId}`,
    {
      method: 'PATCH',
      accessToken,
      body: input,
    }
  );
  return response.data.product;
}

export async function updateArtisanProductStock(
  accessToken: string,
  productId: string,
  input: UpdateArtisanProductStockInput
): Promise<ArtisanProductStockData> {
  const response = await apiRequest<{ data: ArtisanProductStockData }>(
    `/api/v1/artisans/me/products/${productId}/stock`,
    {
      method: 'PATCH',
      accessToken,
      body: input,
    }
  );
  return response.data;
}

export async function submitArtisanProduct(
  accessToken: string,
  productId: string
): Promise<ArtisanProduct> {
  const response = await apiRequest<{ data: { product: ArtisanProduct } }>(
    `/api/v1/artisans/me/products/${productId}/submit`,
    {
      method: 'POST',
      accessToken,
    }
  );
  return response.data.product;
}

export async function archiveArtisanProduct(
  accessToken: string,
  productId: string
): Promise<ArtisanProduct> {
  const response = await apiRequest<{ data: { product: ArtisanProduct } }>(
    `/api/v1/artisans/me/products/${productId}/archive`,
    {
      method: 'PATCH',
      accessToken,
    }
  );
  return response.data.product;
}

export async function uploadArtisanProductImage(
  accessToken: string,
  productId: string,
  file: UploadProductImageFile,
  metadata: UploadProductImageMetadata = {},
  signal?: AbortSignal
): Promise<ArtisanProductImageMutationData> {
  const validationError = validateProductImageFile(file);
  if (validationError) {
    throw new ApiError(400, 'CLIENT_VALIDATION_ERROR', validationError);
  }

  const formData = new FormData();
  formData.append('file', new File(file.uri), file.name);

  const trimmedAlt = metadata.alt_text?.trim();
  if (trimmedAlt) {
    formData.append('alt_text', trimmedAlt.slice(0, 200));
  }
  if (metadata.is_primary !== undefined) {
    formData.append('is_primary', metadata.is_primary ? 'true' : 'false');
  }

  let response: Response;
  try {
    response = await fetch(
      `${getApiBaseUrl()}/api/v1/artisans/me/products/${productId}/images`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/json',
        },
        body: formData,
        signal,
      }
    );
  } catch (error) {
    if (signal?.aborted || (error instanceof Error && error.name === 'AbortError')) {
      throw new ApiNetworkError('Image upload cancelled.');
    }
    if (__DEV__) {
      console.warn('ArtisanConnect product image upload network error', {
        name: error instanceof Error ? error.name : String(error),
        message: error instanceof Error ? error.message : String(error),
      });
    }
    throw new ApiNetworkError(
      'Could not reach the ArtisanConnect server. The image was not uploaded.'
    );
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const errorBody = (payload as { error?: unknown } | null)?.error;
    const errorRecord =
      errorBody && typeof errorBody === 'object'
        ? (errorBody as { code?: unknown; message?: unknown })
        : null;
    const code =
      typeof errorRecord?.code === 'string' ? errorRecord.code : `HTTP_${response.status}`;
    const message =
      typeof errorRecord?.message === 'string'
        ? errorRecord.message
        : `Request failed with status ${response.status}.`;
    throw new ApiError(response.status, code, message);
  }

  const data = (payload as { data?: ArtisanProductImageMutationData } | null)?.data;
  if (!data?.image || !Array.isArray(data.images)) {
    throw new ApiError(
      500,
      'INVALID_RESPONSE',
      'The server returned an invalid product image upload response.'
    );
  }
  return data;
}

export async function setPrimaryArtisanProductImage(
  accessToken: string,
  productId: string,
  imageId: string
): Promise<ArtisanProductImageMutationData> {
  const response = await apiRequest<{ data: ArtisanProductImageMutationData }>(
    `/api/v1/artisans/me/products/${productId}/images/${imageId}/primary`,
    {
      method: 'PATCH',
      accessToken,
    }
  );
  return response.data;
}

export async function deleteArtisanProductImage(
  accessToken: string,
  productId: string,
  imageId: string
): Promise<DeleteArtisanProductImageData> {
  const response = await apiRequest<{ data: DeleteArtisanProductImageData }>(
    `/api/v1/artisans/me/products/${productId}/images/${imageId}`,
    {
      method: 'DELETE',
      accessToken,
    }
  );
  return response.data;
}

export { ApiError, ApiNetworkError };
