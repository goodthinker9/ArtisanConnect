import { ApiError, ApiNetworkError, apiRequest } from '../lib/api';
import {
  ListVerificationsParams,
  ModerationActionResponse,
  ModerationActionType,
  RejectVerificationInput,
  ReviewNotesInput,
  VerificationDetailResponse,
  VerificationOverviewStatus,
  VerificationQueueResponse,
} from '../types/verification';

function extractValidationDetails(details: unknown): string | null {
  if (!Array.isArray(details)) return null;
  const messages = details
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const msg = (item as { message?: unknown }).message;
      return typeof msg === 'string' && msg.trim().length > 0 ? msg.trim() : null;
    })
    .filter((msg): msg is string => msg !== null);

  if (messages.length === 0) return null;
  return messages.join(' ');
}

export function formatVerificationError(error: unknown): string {
  if (error instanceof ApiNetworkError) {
    return error.message;
  }
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return 'Your session has expired. Sign in again and retry.';
    }
    if (error.status === 403) {
      return error.message || 'Administrator privileges are required.';
    }
    if (error.status === 400 && error.code === 'VALIDATION_ERROR') {
      const detailMessage = extractValidationDetails(error.details);
      if (detailMessage) {
        return detailMessage;
      }
    }
    return error.message || 'Could not complete the verification request.';
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return 'Could not complete the verification request.';
}

/**
 * Fetches paginated artisan verification applications from the backend queue.
 * Omits verification_status when undefined ("All applications") and omits
 * search when empty/whitespace.
 */
export async function listArtisanVerifications(
  params: ListVerificationsParams,
  signal?: AbortSignal
): Promise<VerificationQueueResponse> {
  const query = new URLSearchParams({
    page: String(params.page),
    limit: String(params.limit),
  });

  if (params.verification_status) {
    query.set('verification_status', params.verification_status);
  }

  const trimmedSearch = params.search?.trim();
  if (trimmedSearch) {
    query.set('search', trimmedSearch);
  }

  const result = await apiRequest<VerificationQueueResponse>(
    `/api/v1/admin/artisans/verifications?${query.toString()}`,
    { signal }
  );

  if (
    !result ||
    !Array.isArray(result.profiles) ||
    !result.pagination ||
    typeof result.pagination.page !== 'number' ||
    typeof result.pagination.limit !== 'number' ||
    typeof result.pagination.total !== 'number' ||
    typeof result.pagination.total_pages !== 'number'
  ) {
    throw new Error('Verification API returned an unexpected queue response.');
  }

  return result;
}

/**
 * Fetches only 1 record per status to retrieve the authoritative backend
 * pagination.total count without downloading full verification queues.
 */
export async function getVerificationStatusTotal(
  verificationStatus: VerificationOverviewStatus,
  signal?: AbortSignal
): Promise<number> {
  const result = await listArtisanVerifications(
    {
      verification_status: verificationStatus,
      page: 1,
      limit: 1,
    },
    signal
  );

  const total = result.pagination.total;
  if (!Number.isFinite(total) || total < 0) {
    throw new Error('Verification response did not include a valid pagination total.');
  }

  return total;
}

/**
 * Fetches full artisan verification details, fresh 60-second signed document URLs,
 * and append-only moderation history for a single artisan profile.
 */
export async function getVerificationDetail(
  profileId: string,
  signal?: AbortSignal
): Promise<VerificationDetailResponse> {
  const result = await apiRequest<VerificationDetailResponse>(
    `/api/v1/admin/artisans/verifications/${encodeURIComponent(profileId)}`,
    { signal }
  );

  if (
    !result ||
    !result.profile ||
    !result.profile.owner ||
    !Array.isArray(result.documents) ||
    !Array.isArray(result.reviews)
  ) {
    throw new Error('Verification API returned an unexpected detail response.');
  }

  return result;
}

function normalizeModerationResponse(result: ModerationActionResponse): ModerationActionResponse {
  if (
    !result ||
    !result.profile ||
    typeof result.profile.id !== 'string' ||
    typeof result.profile.verification_status !== 'string'
  ) {
    throw new Error('Verification moderation API returned an unexpected response.');
  }
  return result;
}

async function postReviewNotesAction(
  profileId: string,
  action: Exclude<ModerationActionType, 'reject'>,
  input: ReviewNotesInput,
  signal?: AbortSignal
): Promise<ModerationActionResponse> {
  const result = await apiRequest<ModerationActionResponse>(
    `/api/v1/admin/artisans/verifications/${encodeURIComponent(profileId)}/${action}`,
    {
      method: 'POST',
      body: {
        review_notes: input.review_notes.trim(),
      },
      signal,
    }
  );
  return normalizeModerationResponse(result);
}

/**
 * Approves a pending artisan verification application and promotes its owner to artisan.
 */
export async function approveArtisanVerification(
  profileId: string,
  input: ReviewNotesInput,
  signal?: AbortSignal
): Promise<ModerationActionResponse> {
  return postReviewNotesAction(profileId, 'approve', input, signal);
}

/**
 * Rejects a pending artisan verification application with review notes and optional reasons.
 */
export async function rejectArtisanVerification(
  profileId: string,
  input: RejectVerificationInput,
  signal?: AbortSignal
): Promise<ModerationActionResponse> {
  const rejectionReasons = (input.rejection_reasons ?? [])
    .map((reason) => reason.trim())
    .filter((reason) => reason.length > 0 && reason.length <= 256)
    .slice(0, 20);

  const result = await apiRequest<ModerationActionResponse>(
    `/api/v1/admin/artisans/verifications/${encodeURIComponent(profileId)}/reject`,
    {
      method: 'POST',
      body: {
        review_notes: input.review_notes.trim(),
        rejection_reasons: rejectionReasons,
      },
      signal,
    }
  );
  return normalizeModerationResponse(result);
}

/**
 * Suspends an approved artisan verification application.
 */
export async function suspendArtisanVerification(
  profileId: string,
  input: ReviewNotesInput,
  signal?: AbortSignal
): Promise<ModerationActionResponse> {
  return postReviewNotesAction(profileId, 'suspend', input, signal);
}

/**
 * Reopens a rejected or suspended artisan verification application back to pending.
 */
export async function reopenArtisanVerification(
  profileId: string,
  input: ReviewNotesInput,
  signal?: AbortSignal
): Promise<ModerationActionResponse> {
  return postReviewNotesAction(profileId, 'reopen', input, signal);
}
