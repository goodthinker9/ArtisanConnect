import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { AuthMeResult } from '@/types/auth';

const DEFAULT_API_PORT = 4000;
const REQUEST_TIMEOUT_MS = 15000;

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export class ApiNetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ApiNetworkError';
  }
}

export class ApiTimeoutError extends ApiNetworkError {
  readonly timeoutMs: number;

  constructor(message: string, timeoutMs: number) {
    super(message);
    this.name = 'ApiTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

function normalizeBaseUrl(url: string): string {
  return url.replace(/\/+$/, '');
}

function extractHost(hostUri: string): string | null {
  const withoutScheme = hostUri.replace(/^[a-z]+:\/\//i, '').trim();
  if (!withoutScheme) return null;

  if (withoutScheme.startsWith('[')) {
    const closingIndex = withoutScheme.indexOf(']');
    return closingIndex > 0 ? withoutScheme.slice(0, closingIndex + 1) : null;
  }

  const host = withoutScheme.split('/')[0].split(':')[0];
  return host || null;
}

/**
 * Resolves the backend base URL.
 *
 * 1. expo.extra.apiUrl in app.json (set the laptop LAN IP for standalone builds,
 *    for example http://192.168.1.20:4000).
 * 2. Web: the current browser hostname.
 * 3. Development (native): EXPO_PUBLIC_API_URL from the local .env file when set,
 *    for physical devices. This is ignored in production builds.
 * 4. Development: the Expo dev server host. On a physical Android phone this is
 *    the laptop's LAN IP, so localhost is not needed.
 */
export function getApiBaseUrl(): string {
  const resolvedConstants =
    (Constants as { default?: typeof Constants }).default ?? Constants;
  const extra = resolvedConstants?.expoConfig?.extra as { apiUrl?: unknown } | undefined;
  const configuredApiUrl =
    typeof extra?.apiUrl === 'string' && extra.apiUrl.trim()
      ? normalizeBaseUrl(extra.apiUrl.trim())
      : null;


  // Local browser development runs on localhost and should use the local
  // backend. Production web builds and previews keep the configured backend URL.
  if (
    __DEV__ &&
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    (window.location?.hostname === 'localhost' ||
      window.location?.hostname === '127.0.0.1')
  ) {
    return `http://localhost:${DEFAULT_API_PORT}`;
  }

  if (configuredApiUrl) {
    return configuredApiUrl;
  }

  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.hostname) {
    return `http://${window.location.hostname}:${DEFAULT_API_PORT}`;
  }

  if (__DEV__ && Platform.OS !== 'web') {
    const localApiUrl = (process.env.EXPO_PUBLIC_API_URL ?? '').trim();
    if (localApiUrl) {
      return normalizeBaseUrl(localApiUrl);
    }
  }

  const hostUri =
    Constants.expoConfig?.hostUri ?? Constants.expoGoConfig?.debuggerHost ?? null;
  if (hostUri) {
    const host = extractHost(hostUri);
    if (host) {
      return `http://${host}:${DEFAULT_API_PORT}`;
    }
  }

  return `http://localhost:${DEFAULT_API_PORT}`;
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  accessToken?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const controller = new AbortController();
  let callerAborted = false;
  let timedOut = false;

  const effectiveTimeoutMs =
    typeof options.timeoutMs === 'number' &&
    Number.isFinite(options.timeoutMs) &&
    options.timeoutMs > 0
      ? options.timeoutMs
      : REQUEST_TIMEOUT_MS;

  const onCallerAbort = () => {
    callerAborted = true;
    controller.abort();
  };

  if (options.signal) {
    if (options.signal.aborted) {
      onCallerAbort();
    } else {
      options.signal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }

  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, effectiveTimeoutMs);

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.accessToken) {
    headers.Authorization = `Bearer ${options.accessToken}`;
  }

  let response: Response;
  try {
    response = await fetch(`${getApiBaseUrl()}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
  } catch (error) {
    if (callerAborted) {
      throw new ApiNetworkError('Request was cancelled.');
    }
    if (timedOut) {
      throw new ApiTimeoutError(
        'The request to the ArtisanConnect server timed out. Please try again.',
        effectiveTimeoutMs
      );
    }
    if (__DEV__) {
      console.warn('ArtisanConnect API network error', {
        name: error instanceof Error ? error.name : String(error),
        message: error instanceof Error ? error.message : String(error),
      });
    }
    throw new ApiNetworkError('Could not reach the ArtisanConnect server.');
  } finally {
    clearTimeout(timeoutId);
    if (options.signal) {
      options.signal.removeEventListener('abort', onCallerAbort);
    }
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

  return payload as T;
}

export async function fetchAuthMe(accessToken: string): Promise<AuthMeResult> {
  const response = await apiRequest<{ data: AuthMeResult }>('/api/v1/auth/me', {
    accessToken,
  });
  return response.data;
}
