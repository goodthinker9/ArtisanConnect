import { File as ExpoFile } from 'expo-file-system';
import { Platform } from 'react-native';
import { apiRequest, ApiError, ApiNetworkError, getApiBaseUrl } from '@/lib/api';
import {
  ArtisanDocument,
  ArtisanDocumentDownload,
  ArtisanProfile,
  ArtisanReviewList,
  CreateArtisanProfileInput,
  Pagination,
  UpdateArtisanProfileInput,
  UploadDocumentMetadata,
} from '@/types/artisan';

const MAX_DOCUMENT_SIZE_BYTES = 10 * 1024 * 1024;
const ALLOWED_DOCUMENT_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

export interface UploadableFile {
  uri: string;
  name: string;
  size: number;
  mimeType: string;
}

export function validateUploadableFile(file: UploadableFile): string | null {
  if (file.size <= 0) {
    return 'The selected file is empty.';
  }
  if (file.size > MAX_DOCUMENT_SIZE_BYTES) {
    return 'The document exceeds the 10 MB size limit.';
  }
  if (!ALLOWED_DOCUMENT_MIME_TYPES.has(file.mimeType)) {
    return 'Only JPEG, PNG, WebP, and PDF files are supported.';
  }
  return null;
}

export async function getArtisanProfile(accessToken: string): Promise<ArtisanProfile> {
  const response = await apiRequest<{ data: { artisan_profile: ArtisanProfile } }>(
    '/api/v1/artisans/me',
    { accessToken }
  );
  return response.data.artisan_profile;
}

export async function createArtisanProfile(
  accessToken: string,
  input: CreateArtisanProfileInput
): Promise<ArtisanProfile> {
  const response = await apiRequest<{ data: { artisan_profile: ArtisanProfile } }>(
    '/api/v1/artisans/me',
    {
      method: 'POST',
      accessToken,
      body: input,
    }
  );
  return response.data.artisan_profile;
}

export async function updateArtisanProfile(
  accessToken: string,
  input: UpdateArtisanProfileInput
): Promise<ArtisanProfile> {
  const response = await apiRequest<{ data: { artisan_profile: ArtisanProfile } }>(
    '/api/v1/artisans/me',
    {
      method: 'PATCH',
      accessToken,
      body: input,
    }
  );
  return response.data.artisan_profile;
}

export async function listArtisanDocuments(
  accessToken: string,
  page = 1,
  limit = 20
): Promise<{ documents: ArtisanDocument[]; pagination: Pagination }> {
  const response = await apiRequest<{
    data: { documents: ArtisanDocument[]; pagination: Pagination };
  }>(`/api/v1/artisans/me/documents?page=${page}&limit=${limit}`, {
    accessToken,
  });
  return response.data;
}

export async function getArtisanDocument(
  accessToken: string,
  documentId: string
): Promise<ArtisanDocument> {
  const response = await apiRequest<{ data: { document: ArtisanDocument } }>(
    `/api/v1/artisans/me/documents/${documentId}`,
    { accessToken }
  );
  return response.data.document;
}

export async function getArtisanDocumentDownload(
  accessToken: string,
  documentId: string
): Promise<ArtisanDocumentDownload> {
  const response = await apiRequest<{ data: ArtisanDocumentDownload }>(
    `/api/v1/artisans/me/documents/${documentId}/download`,
    { accessToken }
  );
  return response.data;
}

export async function uploadArtisanDocument(
  accessToken: string,
  file: UploadableFile,
  metadata: UploadDocumentMetadata,
  signal?: AbortSignal
): Promise<ArtisanDocument> {
  const validationError = validateUploadableFile(file);
  if (validationError) {
    throw new ApiError(400, 'CLIENT_VALIDATION_ERROR', validationError);
  }

  const formData = new FormData();
  formData.append('file', new ExpoFile(file.uri), file.name);
  formData.append('document_type', metadata.document_type);
  if (metadata.notes) {
    formData.append('notes', metadata.notes);
  }

  let response: Response;
  try {
    response = await fetch(`${getApiBaseUrl()}/api/v1/artisans/me/documents`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
      body: formData,
      signal,
    });
  } catch (error) {
    if (signal?.aborted || (error instanceof Error && error.name === 'AbortError')) {
      throw new ApiNetworkError('Upload cancelled.');
    }
    if (__DEV__) {
      console.warn('ArtisanConnect document upload network error', {
        name: error instanceof Error ? error.name : String(error),
        message: error instanceof Error ? error.message : String(error),
      });
    }
    throw new ApiNetworkError('Could not reach the ArtisanConnect server.');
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

  const data = (payload as { data?: { document?: ArtisanDocument } } | null)?.data;
  if (!data?.document) {
    throw new ApiError(500, 'INVALID_RESPONSE', 'The server returned an invalid upload response.');
  }
  return data.document;
}

export async function listArtisanReviews(
  accessToken: string,
  page = 1,
  limit = 20
): Promise<ArtisanReviewList> {
  const response = await apiRequest<{ data: ArtisanReviewList }>(
    `/api/v1/artisans/me/reviews?page=${page}&limit=${limit}`,
    { accessToken }
  );
  return response.data;
}

export const MAX_PROFILE_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_PROFILE_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export interface UploadProfileImageFile {
  uri: string;
  name: string;
  size: number | null;
  mimeType: string;
}

export function inferProfileImageMimeType(
  fileName: string,
  declaredMime?: string | null
): string {
  const normalized = (declaredMime ?? '').trim().toLowerCase();
  if (normalized === 'image/jpg') {
    return 'image/jpeg';
  }
  if (ALLOWED_PROFILE_IMAGE_MIME_TYPES.has(normalized)) {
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

export function validateProfileImageFile(file: UploadProfileImageFile): string | null {
  if (typeof file.size === 'number') {
    if (file.size <= 0) {
      return 'The selected image is empty.';
    }
    if (file.size > MAX_PROFILE_IMAGE_SIZE_BYTES) {
      return 'Image exceeds the 5 MB size limit.';
    }
  }

  const resolvedMime = inferProfileImageMimeType(file.name, file.mimeType);
  if (!ALLOWED_PROFILE_IMAGE_MIME_TYPES.has(resolvedMime)) {
    return 'Only JPEG, PNG, and WebP images are supported.';
  }

  return null;
}

export async function createProfileImageUploadFile(
  file: UploadProfileImageFile
): Promise<File | { uri: string; name: string; type: string }> {
  const resolvedMime = inferProfileImageMimeType(file.name, file.mimeType);

  if (Platform.OS === 'web') {
    let response: Response;
    try {
      response = await fetch(file.uri);
    } catch (error) {
      throw new ApiNetworkError('Could not read the selected image file.');
    }
    if (!response.ok) {
      throw new ApiNetworkError('Could not read the selected image file.');
    }
    const blob = await response.blob();
    return new File([blob], file.name, { type: resolvedMime });
  }

  return { uri: file.uri, name: file.name, type: resolvedMime };
}

export async function uploadArtisanProfileImage(
  accessToken: string,
  file: UploadProfileImageFile,
  signal?: AbortSignal
): Promise<ArtisanProfile> {
  const validationError = validateProfileImageFile(file);
  if (validationError) {
    throw new ApiError(400, 'CLIENT_VALIDATION_ERROR', validationError);
  }

  const formData = new FormData();
  const uploadFile = await createProfileImageUploadFile(file);
  formData.append('file', uploadFile as any, file.name);

  let response: Response;
  try {
    response = await fetch(`${getApiBaseUrl()}/api/v1/artisans/me/profile-image`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
      body: formData,
      signal,
    });
  } catch (error) {
    if (signal?.aborted || (error instanceof Error && error.name === 'AbortError')) {
      throw new ApiNetworkError('Image upload cancelled.');
    }
    if (__DEV__) {
      console.warn('ArtisanConnect profile image upload network error', {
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

  const data = (payload as { data?: { artisan_profile?: ArtisanProfile } } | null)?.data;
  if (!data?.artisan_profile) {
    throw new ApiError(500, 'INVALID_RESPONSE', 'The server returned an invalid profile image upload response.');
  }
  return data.artisan_profile;
}

export function getArtisanProfileImageUrl(
  profile: ArtisanProfile | null | undefined
): string | null {
  if (!profile?.profile_image_path) return null;
  const base = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').trim().replace(/\/$/, '');
  if (!base) return null;
  const bucket = profile.profile_image_bucket || 'artisan-profiles';
  const path = profile.profile_image_path
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `${base}/storage/v1/object/public/${bucket}/${path}`;
}

export { ApiError, ApiNetworkError };