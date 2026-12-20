import { env, isEnvConfigured } from '../config/env';
import {
  AdminUser,
  AuthMeData,
  UpdateMyAccountInput,
  UserAccountResponse,
} from '../types/auth';
import { getSupabaseClient } from './supabase';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export class ApiNetworkError extends Error {
  constructor(message = 'Could not reach the ArtisanConnect backend server.') {
    super(message);
    this.name = 'ApiNetworkError';
  }
}

interface BackendErrorEnvelope {
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

interface BackendSuccessEnvelope<T> {
  data: T;
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  accessToken?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

const DEFAULT_TIMEOUT_MS = 15_000;

async function resolveAccessToken(explicitToken?: string): Promise<string> {
  if (explicitToken) {
    return explicitToken;
  }

  const client = getSupabaseClient();
  if (!client) {
    throw new ApiError(401, 'UNAUTHORIZED', 'Authentication service is not configured.');
  }

  const { data, error } = await client.auth.getSession();
  const token = data.session?.access_token;
  if (error || !token) {
    throw new ApiError(401, 'UNAUTHORIZED', 'No active authentication session.');
  }

  return token;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  if (!isEnvConfigured) {
    throw new ApiNetworkError('Admin environment variables are not configured.');
  }

  const token = await resolveAccessToken(options.accessToken);
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = `${env.apiBaseUrl}${normalizedPath}`;

  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${token}`,
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let timedOut = false;

  const onCallerAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) {
      controller.abort();
    } else {
      options.signal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }

  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    if (timedOut) {
      throw new ApiNetworkError(
        'The request to the ArtisanConnect backend timed out. Check that the server is running.'
      );
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiNetworkError('The request was cancelled.');
    }
    throw new ApiNetworkError(
      'Could not reach the ArtisanConnect backend. Verify VITE_API_BASE_URL, backend server status, and CORS settings.'
    );
  } finally {
    window.clearTimeout(timer);
    if (options.signal) {
      options.signal.removeEventListener('abort', onCallerAbort);
    }
  }

  const rawText = await response.text().catch(() => '');
  let parsed: unknown = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const envelope = (parsed && typeof parsed === 'object' ? parsed : {}) as BackendErrorEnvelope;
    const code =
      typeof envelope.error?.code === 'string' && envelope.error.code.length > 0
        ? envelope.error.code
        : `HTTP_${response.status}`;
    const message =
      typeof envelope.error?.message === 'string' && envelope.error.message.length > 0
        ? envelope.error.message
        : `Request failed with status ${response.status}.`;
    throw new ApiError(response.status, code, message, envelope.error?.details);
  }

  if (!parsed || typeof parsed !== 'object' || !('data' in parsed)) {
    throw new ApiError(
      response.status,
      'INVALID_RESPONSE',
      'The backend returned an unexpected response format.'
    );
  }

  return (parsed as BackendSuccessEnvelope<T>).data;
}

export async function fetchAuthMe(accessToken?: string): Promise<AuthMeData> {
  return apiRequest<AuthMeData>('/api/v1/auth/me', { accessToken });
}

function parseUserAccountResponse(raw: UserAccountResponse): AdminUser {
  const user = raw?.user;
  if (
    !user ||
    typeof user.id !== 'string' ||
    typeof user.email !== 'string' ||
    typeof user.full_name !== 'string' ||
    typeof user.role !== 'string' ||
    typeof user.account_status !== 'string'
  ) {
    throw new Error('User account API returned an unexpected response.');
  }
  return user;
}

export function formatAccountError(error: unknown): string {
  if (error instanceof ApiNetworkError) {
    return error.message;
  }
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return 'Your session has expired. Sign in again and retry.';
    }
    if (error.status === 403) {
      if (error.code === 'FORBIDDEN_FIELD_UPDATE') {
        return error.message || 'Protected account fields cannot be modified.';
      }
      return error.message || 'You do not have permission to update this account.';
    }
    if (error.status === 400 && error.code === 'VALIDATION_ERROR' && Array.isArray(error.details)) {
      const messages = error.details
        .map((item) => {
          if (!item || typeof item !== 'object') return null;
          const msg = (item as { message?: unknown }).message;
          return typeof msg === 'string' && msg.trim().length > 0 ? msg.trim() : null;
        })
        .filter((msg): msg is string => msg !== null);
      if (messages.length > 0) {
        return messages.join(' ');
      }
    }
    return error.message || 'Could not complete the account request.';
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return 'Could not complete the account request.';
}

export async function fetchMyAccount(signal?: AbortSignal): Promise<AdminUser> {
  const result = await apiRequest<UserAccountResponse>('/api/v1/users/me', { signal });
  return parseUserAccountResponse(result);
}

export async function updateMyAccount(
  input: UpdateMyAccountInput,
  signal?: AbortSignal
): Promise<AdminUser> {
  const result = await apiRequest<UserAccountResponse>('/api/v1/users/me', {
    method: 'PATCH',
    body: input,
    signal,
  });
  return parseUserAccountResponse(result);
}
