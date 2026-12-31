import crypto from 'crypto';

import { withAnonymousUser, withAuthenticatedUser } from '../../config/db';
import { env } from '../../config/env';
import { AppError } from '../../utils/errors';
import {
  deleteObjectFromStorage,
  detectFileMimeType,
  sanitizeUploadFileName,
  uploadObjectToStorage,
} from '../../utils/storageUploads';
import {
  CreateArtisanProfileInput,
  UpdateArtisanProfileInput,
} from './artisans.schemas';

export interface ArtisanProfileRecord {
  id: string;
  user_id: string;
  business_name: string;
  slug: string;
  craft_specialty: string;
  bio: string | null;
  region: string;
  city: string;
  profile_image_bucket: string;
  profile_image_path: string | null;
  profile_image_metadata: Record<string, unknown>;
  verification_status: string;
  is_accepting_orders: boolean;
  verified_at: string | null;
  verified_by: string | null;
  created_at: string;
  updated_at: string;
}

const ARTISAN_PROFILE_COLUMNS = `id, user_id, business_name, slug, craft_specialty, bio, region, city, profile_image_bucket, profile_image_path, profile_image_metadata, verification_status, is_accepting_orders, verified_at, verified_by, created_at, updated_at`;

function validateProfileImagePath(userId: string, imagePath: string): void {
  if (imagePath.includes('\\')) {
    throw new AppError(400, 'INVALID_PROFILE_IMAGE_PATH', 'Profile image path is invalid.');
  }
  const segments = imagePath.split('/');
  if (segments.length < 2 || segments[0] !== userId) {
    throw new AppError(400, 'INVALID_PROFILE_IMAGE_PATH', 'Profile image path must belong to the authenticated user.');
  }
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    throw new AppError(400, 'INVALID_PROFILE_IMAGE_PATH', 'Profile image path is invalid.');
  }
}

function isUniqueViolation(err: unknown): err is { code: string; constraint?: string } {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: string }).code === '23505'
  );
}

function throwUniqueViolation(err: { constraint?: string }): never {
  if (err.constraint === 'artisan_profiles_user_id_key') {
    throw new AppError(
      409,
      'ARTISAN_PROFILE_ALREADY_EXISTS',
      'An artisan profile already exists for this user.'
    );
  }
  if (err.constraint === 'artisan_profiles_slug_key') {
    throw new AppError(
      409,
      'ARTISAN_SLUG_ALREADY_EXISTS',
      'An artisan profile with this slug already exists.'
    );
  }
  throw new AppError(409, 'CONFLICT', 'A record with this unique value already exists.');
}

export async function getArtisanProfile(userId: string): Promise<ArtisanProfileRecord> {
  const profile = await withAuthenticatedUser(userId, async (client) => {
    const result = await client.query<ArtisanProfileRecord>(
      `SELECT ${ARTISAN_PROFILE_COLUMNS}
       FROM public.artisan_profiles
       WHERE user_id = $1`,
      [userId]
    );
    return result.rows[0] ?? null;
  });

  if (!profile) {
    throw new AppError(404, 'ARTISAN_PROFILE_NOT_FOUND', 'Artisan profile not found.');
  }

  return profile;
}

export async function createArtisanProfile(
  userId: string,
  input: CreateArtisanProfileInput
): Promise<ArtisanProfileRecord> {
  if (typeof input.profile_image_path === 'string') {
    validateProfileImagePath(userId, input.profile_image_path);
  }

  return withAuthenticatedUser(userId, async (client) => {
    const existing = await client.query<{ id: string }>(
      `SELECT id FROM public.artisan_profiles WHERE user_id = $1`,
      [userId]
    );
    if (existing.rows.length > 0) {
      throw new AppError(
        409,
        'ARTISAN_PROFILE_ALREADY_EXISTS',
        'An artisan profile already exists for this user.'
      );
    }

    try {
      const result = await client.query<ArtisanProfileRecord>(
        `INSERT INTO public.artisan_profiles (
           user_id,
           business_name,
           slug,
           craft_specialty,
           bio,
           region,
           city,
           profile_image_path,
           profile_image_metadata,
           is_accepting_orders
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)
         RETURNING ${ARTISAN_PROFILE_COLUMNS}`,
        [
          userId,
          input.business_name,
          input.slug,
          input.craft_specialty,
          input.bio ?? null,
          input.region,
          input.city,
          input.profile_image_path ?? null,
          JSON.stringify(input.profile_image_metadata ?? {}),
          input.is_accepting_orders,
        ]
      );
      return result.rows[0];
    } catch (err) {
      if (isUniqueViolation(err)) {
        throwUniqueViolation(err);
      }
      throw err;
    }
  });
}

export async function updateArtisanProfile(
  userId: string,
  input: UpdateArtisanProfileInput
): Promise<ArtisanProfileRecord> {
  if (typeof input.profile_image_path === 'string') {
    validateProfileImagePath(userId, input.profile_image_path);
  }

  const updated = await withAuthenticatedUser(userId, async (client) => {
    const existingRes = await client.query<{ id: string }>(
      `SELECT id FROM public.artisan_profiles WHERE user_id = $1`,
      [userId]
    );
    if (existingRes.rows.length === 0) {
      return null;
    }

    const setClauses: string[] = [];
    const values: unknown[] = [];

    const assign = (column: string, value: unknown) => {
      values.push(value);
      setClauses.push(`${column} = $${values.length}`);
    };

    if (input.business_name !== undefined) assign('business_name', input.business_name);
    if (input.slug !== undefined) assign('slug', input.slug);
    if (input.craft_specialty !== undefined) assign('craft_specialty', input.craft_specialty);
    if (input.bio !== undefined) assign('bio', input.bio);
    if (input.region !== undefined) assign('region', input.region);
    if (input.city !== undefined) assign('city', input.city);
    if (input.profile_image_path !== undefined) {
      assign('profile_image_path', input.profile_image_path);
    }
    if (input.profile_image_metadata !== undefined) {
      values.push(JSON.stringify(input.profile_image_metadata));
      setClauses.push(`profile_image_metadata = $${values.length}::jsonb`);
    }
    if (input.is_accepting_orders !== undefined) {
      assign('is_accepting_orders', input.is_accepting_orders);
    }

    if (setClauses.length === 0) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'At least one artisan profile field must be provided for update.'
      );
    }

    values.push(userId);
    const userParam = `$${values.length}`;

    try {
      const result = await client.query<ArtisanProfileRecord>(
        `UPDATE public.artisan_profiles
         SET ${setClauses.join(', ')}
         WHERE user_id = ${userParam}
         RETURNING ${ARTISAN_PROFILE_COLUMNS}`,
        values
      );
      return result.rows[0] ?? null;
    } catch (err) {
      if (isUniqueViolation(err)) {
        throwUniqueViolation(err);
      }
      throw err;
    }
  });

  if (!updated) {
    throw new AppError(404, 'ARTISAN_PROFILE_NOT_FOUND', 'Artisan profile not found.');
  }

  return updated;
}
export async function uploadArtisanProfileImage(
  userId: string,
  file: { buffer: Buffer; mimetype: string; originalname: string; size: number }
): Promise<ArtisanProfileRecord> {
  if (!file || !file.buffer || file.size <= 0) {
    throw new AppError(400, 'FILE_REQUIRED', 'An image file is required.');
  }

  if (file.size > 5 * 1024 * 1024) {
    throw new AppError(400, 'FILE_TOO_LARGE', 'Profile image exceeds the 5 MB size limit.');
  }

  const allowedMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
  if (!allowedMimeTypes.has(file.mimetype)) {
    throw new AppError(
      400,
      'UNSUPPORTED_MEDIA_TYPE',
      'Only JPEG, PNG, and WebP images are supported.'
    );
  }

  const detectedMime = detectFileMimeType(file.buffer);
  if (!detectedMime || !allowedMimeTypes.has(detectedMime)) {
    throw new AppError(
      400,
      'UNSUPPORTED_MEDIA_TYPE',
      'Unsupported or unrecognized image content.'
    );
  }

  if (detectedMime !== file.mimetype) {
    throw new AppError(
      400,
      'MIME_TYPE_MISMATCH',
      'Declared MIME type does not match image content.'
    );
  }

  const safeName = sanitizeUploadFileName(file.originalname);
  const objectPath = `${userId}/${crypto.randomUUID()}-${safeName}`;
  validateProfileImagePath(userId, objectPath);
  if (objectPath.includes('..') || objectPath.includes('\\')) {
    throw new AppError(400, 'INVALID_STORAGE_PATH', 'Unsafe storage path.');
  }

  return withAuthenticatedUser(userId, async (client) => {
    const profileRes = await client.query<{
      id: string;
      profile_image_bucket: string;
      profile_image_path: string | null;
    }>(
      `SELECT id, profile_image_bucket, profile_image_path
       FROM public.artisan_profiles
       WHERE user_id = $1
       FOR UPDATE`,
      [userId]
    );
    const profile = profileRes.rows[0];
    if (!profile) {
      throw new AppError(404, 'ARTISAN_PROFILE_NOT_FOUND', 'Artisan profile not found.');
    }

    const previousBucket = profile.profile_image_bucket;
    const previousPath = profile.profile_image_path;

    try {
      await uploadObjectToStorage('artisan-profiles', objectPath, file.buffer, detectedMime);
    } catch (err) {
      console.error(
        'Profile image storage upload failed:',
        err instanceof Error ? err.message : err
      );
      throw new AppError(
        502,
        'STORAGE_UPLOAD_FAILED',
        'Failed to upload profile image to storage.'
      );
    }

    try {
      const result = await client.query<ArtisanProfileRecord>(
        `UPDATE public.artisan_profiles
         SET profile_image_bucket = $1,
             profile_image_path = $2
         WHERE user_id = $3
         RETURNING ${ARTISAN_PROFILE_COLUMNS}`,
        ['artisan-profiles', objectPath, userId]
      );
      const updated = result.rows[0];
      if (!updated) {
        throw new AppError(404, 'ARTISAN_PROFILE_NOT_FOUND', 'Artisan profile not found.');
      }

      if (previousPath && previousPath !== objectPath) {
        await deleteObjectFromStorage(
          previousBucket || 'artisan-profiles',
          previousPath,
          'Profile image replacement cleanup'
        );
      }

      return updated;
    } catch (err) {
      await deleteObjectFromStorage(
        'artisan-profiles',
        objectPath,
        'Profile image upload rollback cleanup'
      );
      if (err instanceof AppError) throw err;
      const dbErr = err as { code?: string; constraint?: string; message?: string };
      console.error('Database update failed for profile image:', {
        code: dbErr?.code ?? null,
        constraint: dbErr?.constraint ?? null,
        message: dbErr?.message ?? null,
      });
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to save profile image.');
    }
  });
}

export interface ArtisanReviewRecord {
  id: string;
  previous_status: string;
  decision: string;
  submission_round: number;
  review_notes: string | null;
  rejection_reasons: string[];
  created_at: string;
}

export async function getMyArtisanReviews(
  userId: string,
  page: number,
  limit: number
): Promise<{ reviews: ArtisanReviewRecord[]; pagination: { page: number; limit: number; total: number; total_pages: number } }> {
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
      `SELECT COUNT(*)::text AS total FROM public.artisan_verification_reviews WHERE artisan_profile_id = $1`,
      [profile.id]
    );
    const total = Number(countRes.rows[0]?.total ?? 0);

    const rowsRes = await client.query<ArtisanReviewRecord>(
      `SELECT id, previous_status, decision, submission_round, review_notes, rejection_reasons, created_at
       FROM public.artisan_verification_reviews
       WHERE artisan_profile_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT $2 OFFSET $3`,
      [profile.id, limit, offset]
    );

    return {
      reviews: rowsRes.rows,
      pagination: {
        page,
        limit,
        total,
        total_pages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  });
}

export interface PublicArtisanSummary {
  id: string;
  business_name: string;
  slug: string;
  craft_specialty: string;
  region: string;
  city: string;
  profile_image_url: string | null;
  representative_product_image_url: string | null;
  is_accepting_orders: boolean;
}

export interface PaginatedPublicArtisansResult {
  artisans: PublicArtisanSummary[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    total_pages: number;
  };
}

export interface PublicArtisanDetail extends PublicArtisanSummary {
  bio: string | null;
  verified_at: string | null;
  published_product_count: number;
}

export interface ArtisansServiceDeps {
  runAsAnonymous?: <T>(fn: (client: import('pg').PoolClient) => Promise<T>) => Promise<T>;
}

function buildPublicStorageUrl(bucket: string, objectPath: string): string {
  return `${env.SUPABASE_URL.replace(/\/+$/, '')}/storage/v1/object/public/${bucket}/${objectPath.replace(/^\/+/, '')}`;
}

function buildProfileImageUrl(
  bucket: string | null | undefined,
  objectPath: string | null | undefined
): string | null {
  if (!bucket || !objectPath) return null;
  return buildPublicStorageUrl(bucket, objectPath);
}

export async function listPublicArtisans(
  query: { page: number; limit: number }
): Promise<PaginatedPublicArtisansResult> {
  const offset = (query.page - 1) * query.limit;

  return withAnonymousUser(async (client) => {
    const countRes = await client.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM public.artisan_profiles ap
       WHERE public.is_public_eligible_artisan(ap.id) = TRUE`
    );
    const total = Number(countRes.rows[0]?.total ?? 0);

    const rowsRes = await client.query<{
      id: string;
      business_name: string;
      slug: string;
      craft_specialty: string;
      region: string;
      city: string;
      profile_image_bucket: string;
      profile_image_path: string | null;
      representative_product_image_bucket: string | null;
      representative_product_image_path: string | null;
      is_accepting_orders: boolean;
    }>(
      `SELECT ap.id, ap.business_name, ap.slug, ap.craft_specialty,
              ap.region, ap.city, ap.profile_image_bucket,
              ap.profile_image_path, ap.is_accepting_orders,
              (
                SELECT pimg.storage_bucket
                FROM public.products pprod
                JOIN public.product_images pimg ON pimg.product_id = pprod.id
                JOIN public.categories c ON c.id = pprod.category_id
                WHERE pprod.artisan_profile_id = ap.id
                  AND pprod.status = 'published'
                  AND c.is_active = TRUE
                  AND public.is_public_eligible_artisan(pprod.artisan_profile_id) = TRUE
                ORDER BY pimg.is_primary DESC, pimg.display_order ASC,
                         pprod.published_at DESC NULLS LAST, pprod.created_at DESC,
                         pprod.id ASC, pimg.id ASC
                LIMIT 1
              ) AS representative_product_image_bucket,
              (
                SELECT pimg.storage_path
                FROM public.products pprod
                JOIN public.product_images pimg ON pimg.product_id = pprod.id
                JOIN public.categories c ON c.id = pprod.category_id
                WHERE pprod.artisan_profile_id = ap.id
                  AND pprod.status = 'published'
                  AND c.is_active = TRUE
                  AND public.is_public_eligible_artisan(pprod.artisan_profile_id) = TRUE
                ORDER BY pimg.is_primary DESC, pimg.display_order ASC,
                         pprod.published_at DESC NULLS LAST, pprod.created_at DESC,
                         pprod.id ASC, pimg.id ASC
                LIMIT 1
              ) AS representative_product_image_path
       FROM public.artisan_profiles ap
       WHERE public.is_public_eligible_artisan(ap.id) = TRUE
       ORDER BY ap.business_name ASC, ap.id ASC
       LIMIT $1 OFFSET $2`,
      [query.limit, offset]
    );

    const artisans: PublicArtisanSummary[] = rowsRes.rows.map((row) => ({
      id: row.id,
      business_name: row.business_name,
      slug: row.slug,
      craft_specialty: row.craft_specialty,
      region: row.region,
      city: row.city,
      profile_image_url: buildProfileImageUrl(
        row.profile_image_bucket,
        row.profile_image_path
      ),
      representative_product_image_url: buildProfileImageUrl(
        row.representative_product_image_bucket,
        row.representative_product_image_path
      ),
      is_accepting_orders: row.is_accepting_orders,
    }));

    return {
      artisans,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        total_pages: total === 0 ? 0 : Math.ceil(total / query.limit),
      },
    };
  });
}

export async function getPublicArtisanById(
  artisanProfileId: string,
  deps?: ArtisansServiceDeps
): Promise<PublicArtisanDetail> {
  const runAnon = deps?.runAsAnonymous ?? withAnonymousUser;

  return runAnon(async (client) => {
    const res = await client.query<{
      id: string;
      business_name: string;
      slug: string;
      craft_specialty: string;
      bio: string | null;
      region: string;
      city: string;
      profile_image_bucket: string;
      profile_image_path: string | null;
      is_accepting_orders: boolean;
      verified_at: string | null;
      published_product_count: string;
      representative_product_image_bucket: string | null;
      representative_product_image_path: string | null;
    }>(
      `SELECT ap.id,
              ap.business_name,
              ap.slug,
              ap.craft_specialty,
              ap.bio,
              ap.region,
              ap.city,
              ap.profile_image_bucket,
              ap.profile_image_path,
              ap.is_accepting_orders,
              ap.verified_at,
              (
                SELECT COUNT(*)::text
                FROM public.products pprod
                JOIN public.categories c ON c.id = pprod.category_id
                WHERE pprod.artisan_profile_id = ap.id
                  AND pprod.status = 'published'
                  AND c.is_active = TRUE
                  AND public.is_public_eligible_artisan(pprod.artisan_profile_id) = TRUE
              ) AS published_product_count,
              img.storage_bucket AS representative_product_image_bucket,
              img.storage_path AS representative_product_image_path
       FROM public.artisan_profiles ap
       LEFT JOIN LATERAL (
         SELECT pimg.storage_bucket, pimg.storage_path
         FROM public.products pprod
         JOIN public.product_images pimg ON pimg.product_id = pprod.id
         JOIN public.categories c ON c.id = pprod.category_id
         WHERE pprod.artisan_profile_id = ap.id
           AND pprod.status = 'published'
           AND c.is_active = TRUE
           AND public.is_public_eligible_artisan(pprod.artisan_profile_id) = TRUE
         ORDER BY pimg.is_primary DESC, pimg.display_order ASC,
                  pprod.published_at DESC NULLS LAST, pprod.created_at DESC,
                  pprod.id ASC, pimg.id ASC
         LIMIT 1
       ) img ON TRUE
       WHERE ap.id = $1
         AND public.is_public_eligible_artisan(ap.id) = TRUE`,
      [artisanProfileId]
    );

    const row = res.rows[0];
    if (!row) {
      throw new AppError(404, 'ARTISAN_NOT_FOUND', 'Artisan storefront not found.');
    }

    return {
      id: row.id,
      business_name: row.business_name,
      slug: row.slug,
      craft_specialty: row.craft_specialty,
      bio: row.bio ?? null,
      region: row.region,
      city: row.city,
      profile_image_url: buildProfileImageUrl(
        row.profile_image_bucket,
        row.profile_image_path
      ),
      representative_product_image_url: buildProfileImageUrl(
        row.representative_product_image_bucket,
        row.representative_product_image_path
      ),
      is_accepting_orders: Boolean(row.is_accepting_orders),
      verified_at: row.verified_at ?? null,
      published_product_count: Number(row.published_product_count ?? 0),
    };
  });
}
