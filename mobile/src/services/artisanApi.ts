import { File } from 'expo-file-system';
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
  formData.append('file', new File(file.uri), file.name);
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

export { ApiError, ApiNetworkError };