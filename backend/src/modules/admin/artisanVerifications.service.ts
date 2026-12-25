import { withAuthenticatedUser } from '../../config/db';
import { env } from '../../config/env';
import { AppError } from '../../utils/errors';
import {
  ListVerificationsQuery,
  RejectVerificationInput,
  ReviewNotesInput,
} from './artisanVerifications.schemas';

export interface VerificationOwnerSummary {
  id: string;
  email: string;
  full_name: string;
  role: string;
  account_status: string;
  created_at: string;
}

export interface VerificationProfileRecord {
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
  owner: VerificationOwnerSummary;
  document_count: number;
  latest_submission_round: number;
}

export interface VerificationDocumentRecord {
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
  signed_url?: string;
  expires_in?: number;
}
export type VerificationDocumentResponse = Omit<VerificationDocumentRecord, "storage_path"> & {
  signed_url: string;
  expires_in: number;
};

export interface VerificationReviewRecord {
  id: string;
  artisan_profile_id: string;
  reviewer_id: string;
  previous_status: string;
  decision: string;
  submission_round: number;
  review_notes: string;
  rejection_reasons: unknown;
  created_at: string;
}

export interface PaginatedVerificationsResult {
  profiles: VerificationProfileRecord[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    total_pages: number;
  };
}

const PROFILE_COLUMNS = `ap.id, ap.user_id, ap.business_name, ap.slug, ap.craft_specialty, ap.bio, ap.region, ap.city, ap.profile_image_bucket, ap.profile_image_path, ap.profile_image_metadata, ap.verification_status, ap.is_accepting_orders, ap.verified_at, ap.verified_by, ap.created_at, ap.updated_at`;

const DOCUMENT_COLUMNS = `id, artisan_profile_id, submission_round, document_type, storage_bucket, storage_path, file_name, mime_type, file_size_bytes, document_status, notes, uploaded_by, created_at, updated_at`;

const STORAGE_BUCKET = 'artisan-verification-documents';
const SIGNED_URL_EXPIRY_SECONDS = 60;

function isUniqueViolation(err: unknown): err is { code: string; constraint?: string } {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === '23505';
}

function logDbError(err: unknown): void {
  const dbErr = err as { code?: string; constraint?: string };
  console.error('Database error during artisan verification operation:', {
    code: dbErr?.code ?? null,
    constraint: dbErr?.constraint ?? null,
  });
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

function throwIfSelfReview(profileUserId: string, adminUserId: string): void {
  if (profileUserId === adminUserId) {
    throw new AppError(403, 'SELF_REVIEW_NOT_ALLOWED', 'An administrator cannot review their own artisan profile.');
  }
}

function assertTransition(current: string, allowed: string[], action: string): void {
  if (!allowed.includes(current)) {
    throw new AppError(
      409,
      'INVALID_STATUS_TRANSITION',
      `Cannot ${action} an artisan profile with status '${current}'.`
    );
  }
}

export async function listVerificationQueue(
  adminUserId: string,
  query: ListVerificationsQuery
): Promise<PaginatedVerificationsResult> {
  return withAuthenticatedUser(adminUserId, async (client) => {
    try {
      const params: unknown[] = [];
      const where: string[] = [];

      if (query.verification_status) {
        params.push(query.verification_status);
        where.push(`ap.verification_status = $${params.length}`);
      }

      if (query.search) {
        params.push(`%${query.search}%`);
        const p = `$${params.length}`;
        where.push(`(ap.business_name ILIKE ${p} OR ap.slug ILIKE ${p} OR u.full_name ILIKE ${p} OR u.email ILIKE ${p})`);
      }

      const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
      const offset = (query.page - 1) * query.limit;

      const countRes = await client.query<{ total: string }>(
        `SELECT COUNT(*)::text AS total
         FROM public.artisan_profiles ap
         JOIN public.users u ON u.id = ap.user_id
         ${whereSql}`,
        params
      );
      const total = Number(countRes.rows[0]?.total ?? 0);

      const listParams = [...params, query.limit, offset];
      const limitParam = `$${listParams.length - 1}`;
      const offsetParam = `$${listParams.length}`;

      const rowsRes = await client.query<any>(
        `SELECT ${PROFILE_COLUMNS},
                u.id AS owner_id,
                u.email AS owner_email,
                u.full_name AS owner_full_name,
                u.role AS owner_role,
                u.account_status AS owner_account_status,
                u.created_at AS owner_created_at,
                (SELECT COUNT(*)::int FROM public.artisan_verification_documents d WHERE d.artisan_profile_id = ap.id) AS document_count,
                COALESCE((SELECT MAX(d.submission_round) FROM public.artisan_verification_documents d WHERE d.artisan_profile_id = ap.id), 0)::int AS latest_submission_round
         FROM public.artisan_profiles ap
         JOIN public.users u ON u.id = ap.user_id
         ${whereSql}
         ORDER BY ap.updated_at DESC, ap.id DESC
         LIMIT ${limitParam} OFFSET ${offsetParam}`,
        listParams
      );

      const profiles: VerificationProfileRecord[] = rowsRes.rows.map((row: any) => ({
        id: row.id,
        user_id: row.user_id,
        business_name: row.business_name,
        slug: row.slug,
        craft_specialty: row.craft_specialty,
        bio: row.bio,
        region: row.region,
        city: row.city,
        profile_image_bucket: row.profile_image_bucket,
        profile_image_path: row.profile_image_path,
        profile_image_metadata: row.profile_image_metadata ?? {},
        verification_status: row.verification_status,
        is_accepting_orders: row.is_accepting_orders,
        verified_at: row.verified_at,
        verified_by: row.verified_by,
        created_at: row.created_at,
        updated_at: row.updated_at,
        owner: {
          id: row.owner_id,
          email: row.owner_email,
          full_name: row.owner_full_name,
          role: row.owner_role,
          account_status: row.owner_account_status,
          created_at: row.owner_created_at,
        },
        document_count: Number(row.document_count ?? 0),
        latest_submission_round: Number(row.latest_submission_round ?? 0),
      }));

      return {
        profiles,
        pagination: {
          page: query.page,
          limit: query.limit,
          total,
          total_pages: total === 0 ? 0 : Math.ceil(total / query.limit),
        },
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      logDbError(err);
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to load verification queue.');
    }
  });
}

export async function getVerificationDetail(
  adminUserId: string,
  profileId: string
): Promise<{
  profile: VerificationProfileRecord;
  documents: VerificationDocumentResponse[];
  reviews: VerificationReviewRecord[];
}> {
  const data = await withAuthenticatedUser(adminUserId, async (client) => {
    try {
      const profileRes = await client.query<any>(
        `SELECT ${PROFILE_COLUMNS},
                u.id AS owner_id,
                u.email AS owner_email,
                u.full_name AS owner_full_name,
                u.role AS owner_role,
                u.account_status AS owner_account_status,
                u.created_at AS owner_created_at
         FROM public.artisan_profiles ap
         JOIN public.users u ON u.id = ap.user_id
         WHERE ap.id = $1`,
        [profileId]
      );
      const row = profileRes.rows[0];
      if (!row) {
        throw new AppError(404, 'ARTISAN_PROFILE_NOT_FOUND', 'Artisan profile not found.');
      }

      const docRes = await client.query<VerificationDocumentRecord>(
        `SELECT ${DOCUMENT_COLUMNS}
         FROM public.artisan_verification_documents
         WHERE artisan_profile_id = $1
         ORDER BY created_at DESC, id DESC`,
        [profileId]
      );

      const reviewRes = await client.query<VerificationReviewRecord>(
        `SELECT id, artisan_profile_id, reviewer_id, previous_status, decision, submission_round, review_notes, rejection_reasons, created_at
         FROM public.artisan_verification_reviews
         WHERE artisan_profile_id = $1
         ORDER BY created_at DESC, id DESC`,
        [profileId]
      );

      const profile: VerificationProfileRecord = {
        id: row.id,
        user_id: row.user_id,
        business_name: row.business_name,
        slug: row.slug,
        craft_specialty: row.craft_specialty,
        bio: row.bio,
        region: row.region,
        city: row.city,
        profile_image_bucket: row.profile_image_bucket,
        profile_image_path: row.profile_image_path,
        profile_image_metadata: row.profile_image_metadata ?? {},
        verification_status: row.verification_status,
        is_accepting_orders: row.is_accepting_orders,
        verified_at: row.verified_at,
        verified_by: row.verified_by,
        created_at: row.created_at,
        updated_at: row.updated_at,
        owner: {
          id: row.owner_id,
          email: row.owner_email,
          full_name: row.owner_full_name,
          role: row.owner_role,
          account_status: row.owner_account_status,
          created_at: row.owner_created_at,
        },
        document_count: docRes.rows.length,
        latest_submission_round: docRes.rows.reduce((max, d) => Math.max(max, d.submission_round), 0),
      };

      return { profile, documents: docRes.rows, reviews: reviewRes.rows };
    } catch (err) {
      if (err instanceof AppError) throw err;
      logDbError(err);
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to load verification details.');
    }
  });

  // Generate signed URLs only after the database transaction has completed.
  const documents: VerificationDocumentResponse[] = [];
  for (const doc of data.documents) {
    const signed = await createSignedUrl(doc.storage_path);
    const { storage_path, ...document } = doc;
    documents.push({
      ...document,
      signed_url: signed.signedUrl,
      expires_in: signed.expiresIn,
    });
  }

  return { profile: data.profile, documents, reviews: data.reviews };
}
async function loadProfileForUpdate(
  client: any,
  profileId: string
): Promise<{ id: string; user_id: string; verification_status: string }> {
  const res = await client.query(
    `SELECT id, user_id, verification_status
     FROM public.artisan_profiles
     WHERE id = $1
     FOR UPDATE`,
    [profileId]
  );
  const profile = res.rows[0];
  if (!profile) {
    throw new AppError(404, 'ARTISAN_PROFILE_NOT_FOUND', 'Artisan profile not found.');
  }
  return profile;
}

async function loadOwnerForUpdate(client: any, userId: string): Promise<{ account_status: string }> {
  const res = await client.query(
    `SELECT account_status
     FROM public.users
     WHERE id = $1
     FOR UPDATE`,
    [userId]
  );
  const owner = res.rows[0];
  if (!owner) {
    throw new AppError(404, 'USER_NOT_FOUND', 'Artisan owner account not found.');
  }
  return owner;
}

async function maxSubmissionRound(client: any, profileId: string): Promise<number> {
  const res = await client.query(
    `SELECT COALESCE(MAX(submission_round), 0)::int AS max_round
     FROM public.artisan_verification_documents
     WHERE artisan_profile_id = $1`,
    [profileId]
  );
  return Math.max(res.rows[0]?.max_round ?? 0, 1);
}

async function insertReview(
  client: any,
  params: {
    profileId: string;
    reviewerId: string;
    previousStatus: string;
    decision: string;
    submissionRound: number;
    reviewNotes: string;
    rejectionReasons: unknown[];
  }
): Promise<void> {
  await client.query(
    `INSERT INTO public.artisan_verification_reviews (
       artisan_profile_id,
       reviewer_id,
       previous_status,
       decision,
       submission_round,
       review_notes,
       rejection_reasons
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [
      params.profileId,
      params.reviewerId,
      params.previousStatus,
      params.decision,
      params.submissionRound,
      params.reviewNotes,
      JSON.stringify(params.rejectionReasons ?? []),
    ]
  );
}

async function runVerificationNotificationSavepoint(
  client: any,
  profileId: string
): Promise<void> {
  const savepointName = 'sp_notify_artisan_verification_decision';
  await client.query(`SAVEPOINT ${savepointName}`);
  try {
    await client.query(
      'SELECT public.notify_artisan_verification_decision($1::uuid)',
      [profileId]
    );
    await client.query(`RELEASE SAVEPOINT ${savepointName}`);
  } catch (err) {
    await client.query(`ROLLBACK TO SAVEPOINT ${savepointName}`).catch(() => {});
    await client.query(`RELEASE SAVEPOINT ${savepointName}`).catch(() => {});
    const dbErr = err as { code?: string };
    console.error('Artisan verification notification failed (best-effort):', {
      artisanProfileId: profileId,
      function: 'notify_artisan_verification_decision',
      code: dbErr?.code ?? null,
    });
  }
}

export async function approveVerification(
  adminUserId: string,
  profileId: string,
  input: ReviewNotesInput
): Promise<{ profile: any; review: VerificationReviewRecord }> {
  return withAuthenticatedUser(adminUserId, async (client) => {
    try {
      const profile = await loadProfileForUpdate(client, profileId);
      throwIfSelfReview(profile.user_id, adminUserId);
      assertTransition(profile.verification_status, ['pending'], 'approve');

      const owner = await loadOwnerForUpdate(client, profile.user_id);
      if (owner.account_status !== 'active') {
        throw new AppError(409, 'OWNER_ACCOUNT_INACTIVE', 'The artisan owner account is not active.');
      }

      const currentRound = await maxSubmissionRound(client, profileId);
      const eligibleDocRes = await client.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count
         FROM public.artisan_verification_documents
         WHERE artisan_profile_id = $1
           AND submission_round = $2
           AND document_status IN ('submitted', 'accepted')`,
        [profileId, currentRound]
      );
      if (Number(eligibleDocRes.rows[0]?.count ?? 0) === 0) {
        throw new AppError(
          409,
          'INCOMPLETE_APPLICATION',
          'The artisan application has no eligible verification documents in the current submission round.'
        );
      }

      const submissionRound = currentRound;

      await client.query(
        `UPDATE public.artisan_profiles
         SET verification_status = 'approved',
             verified_at = timezone('utc', now()),
             verified_by = $2
         WHERE id = $1`,
        [profileId, adminUserId]
      );

      await client.query(
        `UPDATE public.users
         SET role = 'artisan'
         WHERE id = $1`,
        [profile.user_id]
      );

      await insertReview(client, {
        profileId,
        reviewerId: adminUserId,
        previousStatus: profile.verification_status,
        decision: 'approved',
        submissionRound,
        reviewNotes: input.review_notes,
        rejectionReasons: [],
      });

      await runVerificationNotificationSavepoint(client, profileId);

      const updatedProfile = await client.query(
        `SELECT id, user_id, business_name, slug, craft_specialty, bio, region, city, profile_image_bucket, profile_image_path, profile_image_metadata, verification_status, is_accepting_orders, verified_at, verified_by, created_at, updated_at
         FROM public.artisan_profiles
         WHERE id = $1`,
        [profileId]
      );

      return { profile: updatedProfile.rows[0], review: {} as VerificationReviewRecord };
    } catch (err) {
      if (err instanceof AppError) throw err;
      logDbError(err);
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to approve artisan verification.');
    }
  });
}

export async function rejectVerification(
  adminUserId: string,
  profileId: string,
  input: RejectVerificationInput
): Promise<{ profile: any }> {
  return withAuthenticatedUser(adminUserId, async (client) => {
    try {
      const profile = await loadProfileForUpdate(client, profileId);
      throwIfSelfReview(profile.user_id, adminUserId);
      assertTransition(profile.verification_status, ['pending'], 'reject');

      const submissionRound = await maxSubmissionRound(client, profileId);

      await client.query(
        `UPDATE public.artisan_profiles
         SET verification_status = 'rejected',
             verified_at = NULL,
             verified_by = NULL
         WHERE id = $1`,
        [profileId]
      );

      await insertReview(client, {
        profileId,
        reviewerId: adminUserId,
        previousStatus: profile.verification_status,
        decision: 'rejected',
        submissionRound,
        reviewNotes: input.review_notes,
        rejectionReasons: input.rejection_reasons ?? [],
      });

      await runVerificationNotificationSavepoint(client, profileId);

      const updatedProfile = await client.query(
        `SELECT id, user_id, business_name, slug, craft_specialty, bio, region, city, profile_image_bucket, profile_image_path, profile_image_metadata, verification_status, is_accepting_orders, verified_at, verified_by, created_at, updated_at
         FROM public.artisan_profiles
         WHERE id = $1`,
        [profileId]
      );

      return { profile: updatedProfile.rows[0] };
    } catch (err) {
      if (err instanceof AppError) throw err;
      logDbError(err);
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to reject artisan verification.');
    }
  });
}

export async function suspendVerification(
  adminUserId: string,
  profileId: string,
  input: ReviewNotesInput
): Promise<{ profile: any }> {
  return withAuthenticatedUser(adminUserId, async (client) => {
    try {
      const profile = await loadProfileForUpdate(client, profileId);
      throwIfSelfReview(profile.user_id, adminUserId);
      assertTransition(profile.verification_status, ['pending', 'approved'], 'suspend');

      const submissionRound = await maxSubmissionRound(client, profileId);

      await client.query(
        `UPDATE public.artisan_profiles
         SET verification_status = 'suspended'
         WHERE id = $1`,
        [profileId]
      );

      await insertReview(client, {
        profileId,
        reviewerId: adminUserId,
        previousStatus: profile.verification_status,
        decision: 'suspended',
        submissionRound,
        reviewNotes: input.review_notes,
        rejectionReasons: [],
      });

      await runVerificationNotificationSavepoint(client, profileId);

      const updatedProfile = await client.query(
        `SELECT id, user_id, business_name, slug, craft_specialty, bio, region, city, profile_image_bucket, profile_image_path, profile_image_metadata, verification_status, is_accepting_orders, verified_at, verified_by, created_at, updated_at
         FROM public.artisan_profiles
         WHERE id = $1`,
        [profileId]
      );

      return { profile: updatedProfile.rows[0] };
    } catch (err) {
      if (err instanceof AppError) throw err;
      logDbError(err);
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to suspend artisan verification.');
    }
  });
}

export async function reopenVerification(
  adminUserId: string,
  profileId: string,
  input: ReviewNotesInput
): Promise<{ profile: any }> {
  return withAuthenticatedUser(adminUserId, async (client) => {
    try {
      const profile = await loadProfileForUpdate(client, profileId);
      throwIfSelfReview(profile.user_id, adminUserId);
      assertTransition(profile.verification_status, ['rejected', 'suspended'], 'reopen');

      const submissionRound = await maxSubmissionRound(client, profileId);

      await client.query(
        `UPDATE public.artisan_profiles
         SET verification_status = 'pending',
             verified_at = NULL,
             verified_by = NULL
         WHERE id = $1`,
        [profileId]
      );

      await insertReview(client, {
        profileId,
        reviewerId: adminUserId,
        previousStatus: profile.verification_status,
        decision: 'reopened_pending',
        submissionRound,
        reviewNotes: input.review_notes,
        rejectionReasons: [],
      });

      const updatedProfile = await client.query(
        `SELECT id, user_id, business_name, slug, craft_specialty, bio, region, city, profile_image_bucket, profile_image_path, profile_image_metadata, verification_status, is_accepting_orders, verified_at, verified_by, created_at, updated_at
         FROM public.artisan_profiles
         WHERE id = $1`,
        [profileId]
      );

      return { profile: updatedProfile.rows[0] };
    } catch (err) {
      if (err instanceof AppError) throw err;
      logDbError(err);
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to reopen artisan verification.');
    }
  });
}