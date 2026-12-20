import crypto from 'crypto';

import { withAuthenticatedUser } from '../../config/db';
import { env } from '../../config/env';
import { AppError } from '../../utils/errors';
import {
  deleteObjectFromStorage,
  detectFileMimeType,
  sanitizeUploadFileName,
  uploadObjectToStorage,
} from '../../utils/storageUploads';
import { UploadDocumentMetadataInput } from './artisanDocuments.schemas';

export interface ArtisanDocumentRecord {
  id: string;
  artisan_profile_id: string;
  submission_round: number;
  document_type: string;
  storage_bucket: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  document_status: string;
  notes: string | null;
  uploaded_by: string;
  created_at: string;
  updated_at: string;
}

export type ArtisanDocumentResponse = Omit<
  ArtisanDocumentRecord,
  'storage_bucket' | 'storage_path'
>;

export function toArtisanDocumentResponse(
  document: ArtisanDocumentRecord
): ArtisanDocumentResponse {
  const { storage_bucket, storage_path, ...rest } = document;
  return rest;
}

const DOCUMENT_COLUMNS = `id, artisan_profile_id, submission_round, document_type, storage_bucket, storage_path, file_name, mime_type, file_size_bytes, document_status, notes, uploaded_by, created_at, updated_at`;

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;
const STORAGE_BUCKET = 'artisan-verification-documents';
const SIGNED_URL_EXPIRY_SECONDS = 60;

async function uploadToStorage(
  objectPath: string,
  body: Buffer,
  mimeType: string
): Promise<void> {
  await uploadObjectToStorage(STORAGE_BUCKET, objectPath, body, mimeType);
}

async function deleteFromStorage(objectPath: string): Promise<void> {
  await deleteObjectFromStorage(STORAGE_BUCKET, objectPath, 'Document storage cleanup');
}

async function createSignedUrl(objectPath: string): Promise<{ signedUrl: string; expiresIn: number }> {
  const url = `${env.SUPABASE_URL}/storage/v1/object/sign/${STORAGE_BUCKET}/${objectPath}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ expiresIn: SIGNED_URL_EXPIRY_SECONDS }),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`Signed URL generation failed (${response.status}): ${text}`);
  }

  const data = (await response.json()) as { signedURL?: string; signedUrl?: string };
  const signedPath = data.signedURL ?? data.signedUrl;
  if (!signedPath) {
    throw new Error('Signed URL response missing signedURL.');
  }

  const fullUrl = signedPath.startsWith('http')
    ? signedPath
    : `${env.SUPABASE_URL}/storage/v1${signedPath}`;

  return { signedUrl: fullUrl, expiresIn: SIGNED_URL_EXPIRY_SECONDS };
}

export async function listArtisanDocuments(
  userId: string,
  page: number,
  limit: number
): Promise<{ documents: ArtisanDocumentRecord[]; pagination: { page: number; limit: number; total: number; total_pages: number } }> {
  return withAuthenticatedUser(userId, async (client) => {
    const profileRes = await client.query<{ id: string }>(
      `SELECT id FROM public.artisan_profiles WHERE user_id = $1`,
      [userId]
    );
    const profile = profileRes.rows[0];
    if (!profile) {
      throw new AppError(404, 'ARTISAN_PROFILE_NOT_FOUND', 'Artisan profile not found.');
    }

    const offset = (page - 1) * limit;

    const countRes = await client.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM public.artisan_verification_documents WHERE artisan_profile_id = $1`,
      [profile.id]
    );
    const total = Number(countRes.rows[0]?.total ?? 0);

    const rowsRes = await client.query<ArtisanDocumentRecord>(
      `SELECT ${DOCUMENT_COLUMNS}
       FROM public.artisan_verification_documents
       WHERE artisan_profile_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT $2 OFFSET $3`,
      [profile.id, limit, offset]
    );

    return {
      documents: rowsRes.rows,
      pagination: {
        page,
        limit,
        total,
        total_pages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  });
}

export async function getArtisanDocument(
  userId: string,
  documentId: string
): Promise<ArtisanDocumentRecord> {
  const document = await withAuthenticatedUser(userId, async (client) => {
    const result = await client.query<ArtisanDocumentRecord>(
      `SELECT ${DOCUMENT_COLUMNS.split(', ').map((c) => `d.${c}`).join(', ')}
       FROM public.artisan_verification_documents d
       JOIN public.artisan_profiles p ON p.id = d.artisan_profile_id
       WHERE d.id = $1 AND p.user_id = $2`,
      [documentId, userId]
    );
    return result.rows[0] ?? null;
  });

  if (!document) {
    throw new AppError(404, 'ARTISAN_DOCUMENT_NOT_FOUND', 'Artisan document not found.');
  }

  return document;
}

export async function createArtisanDocument(
  userId: string,
  file: { buffer: Buffer; mimetype: string; originalname: string; size: number },
  input: UploadDocumentMetadataInput
): Promise<ArtisanDocumentRecord> {
  if (!file || !file.buffer || file.size === 0) {
    throw new AppError(400, 'FILE_REQUIRED', 'A document file is required.');
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new AppError(400, 'FILE_TOO_LARGE', 'Document exceeds the 10 MB size limit.');
  }

  if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
    throw new AppError(400, 'UNSUPPORTED_MEDIA_TYPE', 'Unsupported file type.');
  }

  const detectedMime = detectFileMimeType(file.buffer);
  if (!detectedMime || !ALLOWED_MIME_TYPES.has(detectedMime)) {
    throw new AppError(400, 'UNSUPPORTED_MEDIA_TYPE', 'Unsupported or unrecognized file content.');
  }

  if (detectedMime !== file.mimetype) {
    throw new AppError(400, 'MIME_TYPE_MISMATCH', 'Declared MIME type does not match file content.');
  }

  const safeName = sanitizeUploadFileName(file.originalname);
  const objectPath = `${userId}/${crypto.randomUUID()}-${safeName}`;

  // Reject traversal in the generated path (defensive).
  if (objectPath.includes('..') || objectPath.includes('\\')) {
    throw new AppError(400, 'INVALID_STORAGE_PATH', 'Unsafe storage path.');
  }

  return withAuthenticatedUser(userId, async (client) => {
    const profileRes = await client.query<{ id: string; verification_status: string }>(
      `SELECT id, verification_status
       FROM public.artisan_profiles
       WHERE user_id = $1
       FOR UPDATE`,
      [userId]
    );
    const profile = profileRes.rows[0];
    if (!profile) {
      throw new AppError(404, 'ARTISAN_PROFILE_NOT_FOUND', 'Artisan profile not found.');
    }

    const maxRes = await client.query<{ max_round: number }>(
      `SELECT COALESCE(MAX(submission_round), 0)::int AS max_round
       FROM public.artisan_verification_documents
       WHERE artisan_profile_id = $1`,
      [profile.id]
    );
    const maxRound = maxRes.rows[0]?.max_round ?? 0;
    const isNewSubmission =
      profile.verification_status === 'not_submitted' ||
      profile.verification_status === 'rejected';
    const submissionRound = isNewSubmission ? maxRound + 1 : Math.max(maxRound, 1);

    // Upload to Storage before DB insert.
    try {
      await uploadToStorage(objectPath, file.buffer, detectedMime);
    } catch (err) {
      console.error('Storage upload failed:', err instanceof Error ? err.message : err);
      throw new AppError(502, 'STORAGE_UPLOAD_FAILED', 'Failed to upload document to storage.');
    }

    try {
      const result = await client.query<ArtisanDocumentRecord>(
        `INSERT INTO public.artisan_verification_documents (
           artisan_profile_id,
           submission_round,
           document_type,
           storage_bucket,
           storage_path,
           file_name,
           mime_type,
           file_size_bytes,
           document_status,
           notes,
           uploaded_by
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'submitted', $9, $10)
         RETURNING ${DOCUMENT_COLUMNS}`,
        [
          profile.id,
          submissionRound,
          input.document_type,
          STORAGE_BUCKET,
          objectPath,
          safeName,
          detectedMime,
          file.size,
          input.notes ?? null,
          userId,
        ]
      );
      return result.rows[0];
    } catch (err) {
      // Cleanup the uploaded object.
      await deleteFromStorage(objectPath);
      const dbErr = err as { code?: string; constraint?: string };
      console.error('Database insert failed for artisan document:', {
        code: dbErr?.code ?? null,
        constraint: dbErr?.constraint ?? null,
      });
      if (err instanceof AppError) throw err;
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to save document metadata.');
    }
  });
}

export async function createArtisanDocumentDownloadUrl(
  userId: string,
  documentId: string
): Promise<{ signedUrl: string; expiresIn: number; document: ArtisanDocumentRecord }> {
  const document = await getArtisanDocument(userId, documentId);
  const signed = await createSignedUrl(document.storage_path);
  return { signedUrl: signed.signedUrl, expiresIn: signed.expiresIn, document };
}