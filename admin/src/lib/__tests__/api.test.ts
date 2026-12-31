import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../config/env', () => ({
  env: { apiBaseUrl: 'https://api.example.com' },
  isEnvConfigured: true,
}));

vi.mock('../supabase', () => ({
  getSupabaseClient: () => ({
    auth: {
      getSession: async () => ({
        data: { session: { access_token: 'test-token' } },
        error: null,
      }),
    },
  }),
}));

import { ApiError, ApiNetworkError, apiRequest } from '../api';

describe('admin apiRequest', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('unwraps backend data envelope and sends bearer token', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: { ok: true } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    globalThis.fetch = fetchMock as typeof fetch;

    const result = await apiRequest<{ ok: boolean }>('/api/v1/auth/me');
    expect(result).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.example.com/api/v1/auth/me',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({
          Authorization: 'Bearer test-token',
        }),
      })
    );
  });

  it('throws structured ApiError for 403/500 backend error envelopes', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { code: 'FORBIDDEN_ROLE', message: 'Admin access required.' },
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      )
    ) as typeof fetch;

    await expect(apiRequest('/api/v1/admin/orders')).rejects.toMatchObject({
      name: ApiError.name,
      status: 403,
      code: 'FORBIDDEN_ROLE',
      message: 'Admin access required.',
    });
  });

  it('throws ApiNetworkError when fetch rejects', async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('offline')) as typeof fetch;

    await expect(apiRequest('/api/v1/auth/me')).rejects.toBeInstanceOf(ApiNetworkError);
  });
});
