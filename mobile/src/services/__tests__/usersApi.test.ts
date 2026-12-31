/// <reference types="jest" />

import { ApiError, ApiNetworkError, apiRequest } from '@/lib/api';
import {
  formatUserProfileError,
  getMyProfile,
  isValidProfilePhone,
  updateMyProfile,
} from '@/services/usersApi';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    apiRequest: jest.fn(),
  };
});

const mockedApiRequest = apiRequest as jest.MockedFunction<typeof apiRequest>;

const sampleUser = {
  id: 'user-1',
  email: 'buyer@example.com',
  full_name: 'Abebe Bikila',
  phone_number: '+251911223344',
  role: 'customer' as const,
  account_status: 'active' as const,
  avatar_path: null,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-02T00:00:00.000Z',
};

describe('usersApi', () => {
  beforeEach(() => {
    mockedApiRequest.mockReset();
  });

  it('fetches current user profile from /api/v1/users/me and unwraps data.user', async () => {
    mockedApiRequest.mockResolvedValueOnce({ data: { user: sampleUser } });

    const result = await getMyProfile('tok-1');
    expect(mockedApiRequest).toHaveBeenCalledWith('/api/v1/users/me', {
      method: 'GET',
      accessToken: 'tok-1',
      signal: undefined,
    });
    expect(result).toEqual(sampleUser);
  });

  it('updates profile with trimmed name, blank phone normalized to null, and omits undefined/protected fields', async () => {
    const updated = { ...sampleUser, full_name: 'Updated Name', phone_number: null };
    mockedApiRequest.mockResolvedValueOnce({ data: { user: updated } });

    const result = await updateMyProfile('tok-1', {
      full_name: '  Updated Name  ',
      phone_number: '   ',
      // Force runtime check that protected fields are never forwarded
      ...( {
        id: 'hacked',
        email: 'hack@example.com',
        role: 'admin',
        account_status: 'suspended',
      } as object ),
    });

    expect(mockedApiRequest).toHaveBeenCalledWith('/api/v1/users/me', {
      method: 'PATCH',
      accessToken: 'tok-1',
      body: {
        full_name: 'Updated Name',
        phone_number: null,
      },
      signal: undefined,
    });
    expect(result).toEqual(updated);
  });

  it('omits undefined fields when updating only full_name', async () => {
    mockedApiRequest.mockResolvedValueOnce({ data: { user: sampleUser } });

    await updateMyProfile('tok-1', { full_name: 'Only Name' });

    expect(mockedApiRequest).toHaveBeenCalledWith('/api/v1/users/me', {
      method: 'PATCH',
      accessToken: 'tok-1',
      body: { full_name: 'Only Name' },
      signal: undefined,
    });
  });

  it('rejects empty update payloads without making a network request', async () => {
    await expect(updateMyProfile('tok-1', {})).rejects.toThrow(
      'At least one updatable profile field must be provided.'
    );
    expect(mockedApiRequest).not.toHaveBeenCalled();
  });

  it('validates phone numbers using the backend regex rule', () => {
    expect(isValidProfilePhone('+251 911 234 567')).toBe(true);
    expect(isValidProfilePhone('0911223344')).toBe(true);
    expect(isValidProfilePhone('12345')).toBe(false);
    expect(isValidProfilePhone('abc-def-ghij')).toBe(false);
  });

  it('maps network, 401, 403, 400, and 5xx errors cleanly', () => {
    expect(formatUserProfileError(new ApiNetworkError('Offline'))).toBe('Offline');
    expect(formatUserProfileError(new ApiError(401, 'UNAUTHORIZED', 'expired'))).toMatch(
      /session has expired/i
    );
    expect(
      formatUserProfileError(new ApiError(403, 'FORBIDDEN_FIELD_UPDATE', 'nope'))
    ).toBe('Protected account fields cannot be modified.');
    expect(formatUserProfileError(new ApiError(403, 'FORBIDDEN', 'denied'))).toBe(
      'denied'
    );
    expect(
      formatUserProfileError(new ApiError(400, 'VALIDATION_ERROR', 'Bad phone'))
    ).toBe('Bad phone');
    expect(
      formatUserProfileError(new ApiError(500, 'INTERNAL_ERROR', 'boom'))
    ).toMatch(/something went wrong on the server/i);
  });
});
