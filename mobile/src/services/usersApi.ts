import { apiRequest, ApiError, ApiNetworkError } from '@/lib/api';
import { AppUser, UpdateMyProfileInput } from '@/types/auth';

const PHONE_PATTERN = /^\+?[0-9\s()-]{9,20}$/;

function assertUserRecord(candidate: unknown): AppUser {
  if (!candidate || typeof candidate !== 'object') {
    throw new Error('User profile API returned an unexpected response.');
  }

  const user = candidate as Partial<AppUser>;
  if (
    typeof user.id !== 'string' ||
    typeof user.email !== 'string' ||
    typeof user.role !== 'string' ||
    typeof user.account_status !== 'string'
  ) {
    throw new Error('User profile API returned an invalid user profile payload.');
  }

  return {
    id: user.id,
    email: user.email,
    full_name: typeof user.full_name === 'string' ? user.full_name : null,
    phone_number: typeof user.phone_number === 'string' ? user.phone_number : null,
    role: user.role,
    account_status: user.account_status,
    avatar_path: typeof user.avatar_path === 'string' ? user.avatar_path : null,
    created_at: typeof user.created_at === 'string' ? user.created_at : '',
    updated_at: typeof user.updated_at === 'string' ? user.updated_at : '',
  };
}

export function isValidProfilePhone(phone: string): boolean {
  return PHONE_PATTERN.test(phone.trim());
}

export function formatUserProfileError(
  error: unknown,
  fallback = 'Could not update your profile. Please try again.'
): string {
  if (error instanceof ApiNetworkError) {
    return error.message || 'Could not reach the ArtisanConnect server.';
  }

  if (error instanceof ApiError) {
    if (
      error.status === 401 ||
      error.code === 'UNAUTHORIZED' ||
      error.code === 'INVALID_TOKEN'
    ) {
      return 'Your session has expired. Please sign in again to update your profile.';
    }
    if (error.code === 'FORBIDDEN_FIELD_UPDATE') {
      return 'Protected account fields cannot be modified.';
    }
    if (error.status === 403 || error.code === 'FORBIDDEN') {
      return error.message || 'You do not have permission to update this profile.';
    }
    if (error.code === 'VALIDATION_ERROR' || error.status === 400) {
      return error.message || 'Please check your full name and phone number.';
    }
    if (error.status >= 500) {
      return 'Something went wrong on the server while saving your profile. Please try again.';
    }
    return error.message || fallback;
  }

  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }

  return fallback;
}

export async function getMyProfile(
  accessToken: string,
  signal?: AbortSignal
): Promise<AppUser> {
  const response = await apiRequest<{ data: { user: AppUser } }>('/api/v1/users/me', {
    method: 'GET',
    accessToken,
    signal,
  });

  return assertUserRecord(response?.data?.user);
}

export async function updateMyProfile(
  accessToken: string,
  input: UpdateMyProfileInput,
  signal?: AbortSignal
): Promise<AppUser> {
  // Explicit allowlist: only ever send updatable profile fields, never protected ones.
  const payload: { full_name?: string; phone_number?: string | null } = {};

  if (input.full_name !== undefined) {
    payload.full_name = input.full_name.trim();
  }

  if (input.phone_number !== undefined) {
    if (input.phone_number === null) {
      payload.phone_number = null;
    } else {
      const trimmedPhone = input.phone_number.trim();
      payload.phone_number = trimmedPhone.length === 0 ? null : trimmedPhone;
    }
  }

  if (payload.full_name === undefined && payload.phone_number === undefined) {
    throw new Error('At least one updatable profile field must be provided.');
  }

  const response = await apiRequest<{ data: { user: AppUser } }>('/api/v1/users/me', {
    method: 'PATCH',
    accessToken,
    body: payload,
    signal,
  });

  return assertUserRecord(response?.data?.user);
}
