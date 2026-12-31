/// <reference types="jest" />

import { Platform } from 'react-native';

import * as Notifications from 'expo-notifications';

import { ApiError, apiRequest } from '@/lib/api';
import { authStorage } from '@/lib/authStorage';
import {
  clearCurrentRegistration,
  clearPendingCleanup,
  cleanupCurrentRegistration,
  ensurePushPermission,
  getAppVersion,
  getExpoProjectId,
  handleExpoPushTokenChange,
  isPushSupported,
  readCurrentRegistration,
  readPendingCleanup,
  registerPushTokenForAccount,
  retryPendingCleanup,
  writeCurrentRegistration,
  writePendingCleanup,
} from '@/services/pushRegistration';

jest.mock('expo-device', () => ({
  __esModule: true,
  default: { isDevice: true },
  isDevice: true,
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    expoConfig: { version: '1.0.0', extra: { eas: { projectId: 'test-project-id' } } },
    easConfig: { projectId: 'eas-project-id' },
  },
}));

jest.mock('expo-notifications', () => ({
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getExpoPushTokenAsync: jest.fn(),
  setNotificationChannelAsync: jest.fn(),
  addPushTokenListener: jest.fn(() => ({ remove: jest.fn() })),
  AndroidImportance: { DEFAULT: 3 },
}));

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    apiRequest: jest.fn(),
  };
});

jest.mock('@/lib/authStorage', () => ({
  authStorage: {
    getItem: jest.fn(),
    setItem: jest.fn(),
    removeItem: jest.fn(),
  },
}));

const mockedApiRequest = apiRequest as jest.MockedFunction<typeof apiRequest>;
const mockedNotifications = Notifications as jest.Mocked<typeof Notifications>;
const mockedAuthStorage = authStorage as jest.Mocked<typeof authStorage>;

const storage = new Map<string, string>();

beforeEach(() => {
  storage.clear();
  jest.clearAllMocks();
  Platform.OS = 'ios';
  (require('expo-device') as { isDevice: boolean }).isDevice = true;

  mockedAuthStorage.getItem.mockImplementation(async (key: string) =>
    storage.get(key) ?? null
  );
  mockedAuthStorage.setItem.mockImplementation(async (key: string, value: string) => {
    storage.set(key, value);
  });
  mockedAuthStorage.removeItem.mockImplementation(async (key: string) => {
    storage.delete(key);
  });

  mockedNotifications.getPermissionsAsync.mockResolvedValue({ status: 'granted' } as never);
  mockedNotifications.requestPermissionsAsync.mockResolvedValue({ status: 'granted' } as never);
  mockedNotifications.getExpoPushTokenAsync.mockResolvedValue({
    data: 'expo-token-1',
    type: 'expo',
  } as never);
  mockedNotifications.setNotificationChannelAsync.mockResolvedValue(undefined as never);

  mockedApiRequest.mockResolvedValue({
    data: { token: { id: 'backend-token-1' } },
  } as never);
});

describe('push support and project ID', () => {
  it('supports push only on a physical device', () => {
    expect(isPushSupported()).toBe(true);
    const deviceModule = require('expo-device') as {
      isDevice: boolean;
      default: { isDevice: boolean };
    };
    deviceModule.isDevice = false;
    deviceModule.default.isDevice = false;
    expect(isPushSupported()).toBe(false);
  });

  it('uses the configured EAS project ID', () => {
    expect(getExpoProjectId()).toBe('test-project-id');
  });

  it('reads app version from Expo config safely', () => {
    expect(getAppVersion()).toBe('1.0.0');
  });
});

describe('permission handling', () => {
  it('does not request permission when it is already granted', async () => {
    mockedNotifications.getPermissionsAsync.mockResolvedValue({ status: 'granted' } as never);

    await expect(ensurePushPermission()).resolves.toBe(true);
    expect(mockedNotifications.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it('does not repeatedly prompt after denial', async () => {
    mockedNotifications.getPermissionsAsync.mockResolvedValue({ status: 'denied' } as never);

    await expect(ensurePushPermission()).resolves.toBe(false);
    expect(mockedNotifications.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it('requests permission once when it is undetermined', async () => {
    mockedNotifications.getPermissionsAsync.mockResolvedValue({ status: 'undetermined' } as never);
    mockedNotifications.requestPermissionsAsync.mockResolvedValue({ status: 'granted' } as never);

    await expect(ensurePushPermission()).resolves.toBe(true);
    expect(mockedNotifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
  });
});

describe('registration', () => {
  it('registers an authenticated customer or artisan and persists the backend ID', async () => {
    const record = await registerPushTokenForAccount('user-1', 'access-token');

    expect(record).toEqual({
      accountId: 'user-1',
      backendTokenId: 'backend-token-1',
      expoToken: 'expo-token-1',
    });
    expect(mockedApiRequest).toHaveBeenCalledWith(
      '/api/v1/notifications/device-tokens',
      {
        method: 'POST',
        accessToken: 'access-token',
        body: {
          expoPushToken: 'expo-token-1',
          platform: 'ios',
          appVersion: '1.0.0',
        },
      }
    );
    await expect(readCurrentRegistration()).resolves.toEqual(record);
  });

  it('prevents duplicate registration for the same account and token', async () => {
    await registerPushTokenForAccount('user-1', 'access-token');
    mockedApiRequest.mockClear();

    const second = await registerPushTokenForAccount('user-1', 'access-token');

    expect(second?.backendTokenId).toBe('backend-token-1');
    expect(mockedApiRequest).not.toHaveBeenCalled();
  });

  it('returns null and preserves in-app notification behavior when permission is denied', async () => {
    mockedNotifications.getPermissionsAsync.mockResolvedValue({ status: 'denied' } as never);

    await expect(
      registerPushTokenForAccount('user-1', 'access-token')
    ).resolves.toBeNull();
    expect(mockedApiRequest).not.toHaveBeenCalled();
  });

  it('propagates a 409 ownership conflict', async () => {
    mockedApiRequest.mockRejectedValueOnce(
      new ApiError(409, 'PUSH_TOKEN_ALREADY_REGISTERED', 'already registered')
    );

    await expect(
      registerPushTokenForAccount('user-2', 'access-token-2')
    ).rejects.toMatchObject({ status: 409, code: 'PUSH_TOKEN_ALREADY_REGISTERED' });
  });

  it('blocks registration for a new account while another account cleanup is pending', async () => {
    await writePendingCleanup({ accountId: 'user-1', backendTokenId: 'old-backend' });

    const result = await registerPushTokenForAccount('user-2', 'access-token-2');

    expect(result).toBeNull();
    expect(mockedApiRequest).not.toHaveBeenCalled();
  });

  it('blocks registration for a new account when the current record belongs to another account', async () => {
    await writeCurrentRegistration({
      accountId: 'user-1',
      backendTokenId: 'old-backend',
      expoToken: 'old-token',
    });

    const result = await registerPushTokenForAccount('user-2', 'access-token-2');

    expect(result).toBeNull();
    expect(mockedApiRequest).not.toHaveBeenCalled();
    await expect(readPendingCleanup()).resolves.toEqual({
      accountId: 'user-1',
      backendTokenId: 'old-backend',
    });
    await expect(readCurrentRegistration()).resolves.toBeNull();
  });
});

describe('token refresh', () => {
  it('registers the new token and removes the old backend registration', async () => {
    await writeCurrentRegistration({
      accountId: 'user-1',
      backendTokenId: 'old-backend',
      expoToken: 'old-token',
    });
    mockedApiRequest
      .mockResolvedValueOnce({ data: { token: { id: 'new-backend' } } } as never)
      .mockResolvedValueOnce(undefined as never);

    const record = await handleExpoPushTokenChange(
      'new-token',
      'user-1',
      'access-token'
    );

    expect(record?.backendTokenId).toBe('new-backend');
    expect(mockedApiRequest).toHaveBeenNthCalledWith(
      1,
      '/api/v1/notifications/device-tokens',
      expect.objectContaining({ method: 'POST' })
    );
    expect(mockedApiRequest).toHaveBeenNthCalledWith(
      2,
      '/api/v1/notifications/device-tokens/old-backend',
      expect.objectContaining({ method: 'DELETE', accessToken: 'access-token' })
    );
  });
});

describe('sign-out cleanup', () => {
  it('removes the backend registration and local record on success', async () => {
    await writeCurrentRegistration({
      accountId: 'user-1',
      backendTokenId: 'backend-token-1',
      expoToken: 'expo-token-1',
    });

    await cleanupCurrentRegistration('user-1', 'access-token');

    expect(mockedApiRequest).toHaveBeenCalledWith(
      '/api/v1/notifications/device-tokens/backend-token-1',
      { method: 'DELETE', accessToken: 'access-token' }
    );
    await expect(readCurrentRegistration()).resolves.toBeNull();
    await expect(readPendingCleanup()).resolves.toBeNull();
  });

  it('stores pending cleanup and clears the local record when deletion fails', async () => {
    await writeCurrentRegistration({
      accountId: 'user-1',
      backendTokenId: 'backend-token-1',
      expoToken: 'expo-token-1',
    });
    mockedApiRequest.mockRejectedValueOnce(
      new ApiError(500, 'SERVER_ERROR', 'server failed')
    );

    await cleanupCurrentRegistration('user-1', 'access-token');

    await expect(readCurrentRegistration()).resolves.toBeNull();
    await expect(readPendingCleanup()).resolves.toEqual({
      accountId: 'user-1',
      backendTokenId: 'backend-token-1',
    });
  });

  it('treats an already-deleted backend record as cleaned up', async () => {
    await writeCurrentRegistration({
      accountId: 'user-1',
      backendTokenId: 'backend-token-1',
      expoToken: 'expo-token-1',
    });
    mockedApiRequest.mockRejectedValueOnce(
      new ApiError(404, 'DEVICE_PUSH_TOKEN_NOT_FOUND', 'missing')
    );

    await cleanupCurrentRegistration('user-1', 'access-token');

    await expect(readCurrentRegistration()).resolves.toBeNull();
    await expect(readPendingCleanup()).resolves.toBeNull();
  });
});

describe('pending cleanup retry', () => {
  it('retries and clears pending cleanup for the same account', async () => {
    await writePendingCleanup({ accountId: 'user-1', backendTokenId: 'old-backend' });

    await expect(retryPendingCleanup('user-1', 'access-token')).resolves.toBe(true);
    expect(mockedApiRequest).toHaveBeenCalledWith(
      '/api/v1/notifications/device-tokens/old-backend',
      { method: 'DELETE', accessToken: 'access-token' }
    );
    await expect(readPendingCleanup()).resolves.toBeNull();
  });

  it('keeps pending cleanup when retry fails', async () => {
    await writePendingCleanup({ accountId: 'user-1', backendTokenId: 'old-backend' });
    mockedApiRequest.mockRejectedValueOnce(
      new ApiError(500, 'SERVER_ERROR', 'server failed')
    );

    await expect(retryPendingCleanup('user-1', 'access-token')).resolves.toBe(false);
    await expect(readPendingCleanup()).resolves.toEqual({
      accountId: 'user-1',
      backendTokenId: 'old-backend',
    });
  });
});
