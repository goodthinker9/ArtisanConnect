import { env } from '../config/env';

/**
 * Inspects file header magic bytes to determine the actual file MIME type.
 */
export function detectFileMimeType(buffer: Buffer): string | null {
  if (buffer.length < 4) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  // PDF: %PDF
  if (
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46
  ) {
    return 'application/pdf';
  }
  // WebP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

export function sanitizeUploadFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'file';
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_');
  const trimmed = cleaned.replace(/^\.+/, '').slice(0, 120);
  if (!trimmed || trimmed === '.' || trimmed === '..') {
    return 'file';
  }
  return trimmed;
}

export function encodeStoragePath(objectPath: string): string {
  return objectPath
    .replace(/^\/+/, '')
    .split('/')
    .filter((segment) => segment.length > 0)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

export function buildPublicStorageObjectUrl(bucket: string, objectPath: string): string {
  return `${env.SUPABASE_URL}/storage/v1/object/public/${bucket}/${encodeStoragePath(objectPath)}`;
}

export async function uploadObjectToStorage(
  bucket: string,
  objectPath: string,
  body: Buffer,
  mimeType: string
): Promise<void> {
  const url = `${env.SUPABASE_URL}/storage/v1/object/${bucket}/${objectPath}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`,
      'Content-Type': mimeType,
      'x-upsert': 'false',
    },
    body: body as unknown as BodyInit,
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`Storage upload failed (${response.status}): ${text}`);
  }
}

export async function deleteObjectFromStorage(
  bucket: string,
  objectPath: string,
  contextLabel = 'Storage cleanup'
): Promise<boolean> {
  const url = `${env.SUPABASE_URL}/storage/v1/object/${bucket}/${objectPath}`;
  try {
    const response = await fetch(url, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`,
      },
    });
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      console.error(
        `${contextLabel} failed for ${bucket}/${objectPath} (status ${response.status}): ${text}`
      );
      return false;
    }
    return true;
  } catch (err) {
    console.error(
      `${contextLabel} error for ${bucket}/${objectPath}:`,
      err instanceof Error ? err.message : err
    );
    return false;
  }
}
