import { Platform } from 'react-native';

import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';

import { ApiError, apiRequest } from '@/lib/api';
import { authStorage } from '@/lib/authStorage';

export interface PushRegistrationRecord {
  accountId: string;
  backendTokenId: string;
  expoToken: string;
}

export interface PendingPushCleanup {
  accountId: string;
  backendTokenId: string;
}

const CURRENT_REGISTRATION_KEY = 'artisanconnect.push.currentRegistration';
const PENDING_CLEANUP_KEY = 'artisanconnect.push.pendingCleanup';
const EAS_PROJECT_ID = '57ee2b09-e3f3-465c-89ee-528e17b240da';

function isNotFoundError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

async function readJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await authStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    await authStorage.removeItem(key).catch(() => {});
    return null;
  }
}

async function writeJson(key: string, value: unknown): Promise<void> {
  await authStorage.setItem(key, JSON.stringify(value));
}

export function isPushSupported(): boolean {
  return Platform.OS !== 'web' && Device.isDevice === true;
}

export function getExpoProjectId(): string {
  const fromConfig =
    Constants.expoConfig?.extra?.eas?.projectId ??
    Constants.easConfig?.projectId;
  if (typeof fromConfig === 'string' && fromConfig.trim()) {
    return fromConfig.trim();
  }
  return EAS_PROJECT_ID;
}

export function getAppVersion(): string | undefined {
  const version = Constants.expoConfig?.version;
  if (typeof version === 'string' && version.trim().length > 0) {
    return version.trim().slice(0, 64);
  }
  return undefined;
}

export async function readCurrentRegistration(): Promise<PushRegistrationRecord | null> {
  const record = await readJson<PushRegistrationRecord>(CURRENT_REGISTRATION_KEY);
  if (
    !record ||
    typeof record.accountId !== 'string' ||
    typeof record.backendTokenId !== 'string' ||
    typeof record.expoToken !== 'string'
  ) {
    return null;
  }
  return record;
}

export async function writeCurrentRegistration(
  record: PushRegistrationRecord
): Promise<void> {
  await writeJson(CURRENT_REGISTRATION_KEY, record);
}

export async function clearCurrentRegistration(): Promise<void> {
  await authStorage.removeItem(CURRENT_REGISTRATION_KEY);
}

export async function readPendingCleanup(): Promise<PendingPushCleanup | null> {
  const record = await readJson<PendingPushCleanup>(PENDING_CLEANUP_KEY);
  if (
    !record ||
    typeof record.accountId !== 'string' ||
    typeof record.backendTokenId !== 'string'
  ) {
    return null;
  }
  return record;
}

export async function writePendingCleanup(
  record: PendingPushCleanup
): Promise<void> {
  await writeJson(PENDING_CLEANUP_KEY, record);
}

export async function clearPendingCleanup(): Promise<void> {
  await authStorage.removeItem(PENDING_CLEANUP_KEY);
}

export async function removeDevicePushToken(
  accessToken: string,
  tokenId: string
): Promise<void> {
  await apiRequest(`/api/v1/notifications/device-tokens/${encodeURIComponent(tokenId)}`, {
    method: 'DELETE',
    accessToken,
  });
}

export async function ensureAndroidNotificationChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('default', {
    name: 'Default',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
}

export async function ensurePushPermission(): Promise<boolean> {
  if (!isPushSupported()) return false;

  const current = await Notifications.getPermissionsAsync();
  let status = current.status;
  if (status !== 'granted' && status !== 'denied') {
    const requested = await Notifications.requestPermissionsAsync();
    status = requested.status;
  }
  return status === 'granted';
}

export async function getExpoPushToken(): Promise<string | null> {
  if (!isPushSupported()) return null;
  const projectId = getExpoProjectId();
  if (!projectId) return null;

  try {
    const token = await Notifications.getExpoPushTokenAsync({ projectId });
    return typeof token?.data === 'string' ? token.data : null;
  } catch {
    return null;
  }
}

export function getPushPlatform(): 'ios' | 'android' | 'web' {
  if (Platform.OS === 'ios') return 'ios';
  if (Platform.OS === 'android') return 'android';
  return 'web';
}

export async function retryPendingCleanup(
  accountId: string,
  accessToken: string
): Promise<boolean> {
  const pending = await readPendingCleanup();
  if (!pending || pending.accountId !== accountId) return true;

  try {
    await removeDevicePushToken(accessToken, pending.backendTokenId);
    await clearPendingCleanup();
    return true;
  } catch (error) {
    if (isNotFoundError(error)) {
      await clearPendingCleanup();
      return true;
    }
    return false;
  }
}

export async function cleanupCurrentRegistration(
  accountId: string,
  accessToken: string
): Promise<void> {
  const current = await readCurrentRegistration();
  if (!current || current.accountId !== accountId || !current.backendTokenId) {
    return;
  }

  try {
    await removeDevicePushToken(accessToken, current.backendTokenId);
  } catch (error) {
    if (!isNotFoundError(error)) {
      await writePendingCleanup({
        accountId: current.accountId,
        backendTokenId: current.backendTokenId,
      });
    }
  }

  await clearCurrentRegistration();
}

export async function registerPushTokenForAccount(
  accountId: string,
  accessToken: string,
  expoTokenOverride?: string
): Promise<PushRegistrationRecord | null> {
  if (!isPushSupported()) return null;

  const pending = await readPendingCleanup();
  if (pending && pending.accountId !== accountId) {
    return null;
  }
  if (pending && pending.accountId === accountId) {
    const resolved = await retryPendingCleanup(accountId, accessToken);
    if (!resolved) return null;
  }

  const granted = await ensurePushPermission();
  if (!granted) return null;

  await ensureAndroidNotificationChannel();

  const expoToken = expoTokenOverride ?? (await getExpoPushToken());
  if (!expoToken) return null;

  const current = await readCurrentRegistration();
  if (
    current?.accountId === accountId &&
    current.expoToken === expoToken &&
    current.backendTokenId
  ) {
    return current;
  }

  if (current && current.accountId !== accountId) {
    await writePendingCleanup({
      accountId: current.accountId,
      backendTokenId: current.backendTokenId,
    });
    await clearCurrentRegistration();
    return null;
  }

  const response = await apiRequest<{ data: { token: { id: string } } }>(
    '/api/v1/notifications/device-tokens',
    {
      method: 'POST',
      accessToken,
      body: {
        expoPushToken: expoToken,
        platform: getPushPlatform(),
        appVersion: getAppVersion(),
      },
    }
  );

  const backendTokenId = response.data.token.id;
  const record: PushRegistrationRecord = {
    accountId,
    backendTokenId,
    expoToken,
  };
  await writeCurrentRegistration(record);
  return record;
}

export async function handleExpoPushTokenChange(
  newExpoToken: string,
  accountId: string,
  accessToken: string
): Promise<PushRegistrationRecord | null> {
  if (!newExpoToken || !accountId || !accessToken) return null;

  const current = await readCurrentRegistration();
  if (
    current?.accountId === accountId &&
    current.expoToken === newExpoToken &&
    current.backendTokenId
  ) {
    return current;
  }

  const previousBackendTokenId =
    current?.accountId === accountId ? current.backendTokenId : null;

  const record = await registerPushTokenForAccount(
    accountId,
    accessToken,
    newExpoToken
  );
  if (!record || !previousBackendTokenId || previousBackendTokenId === record.backendTokenId) {
    return record;
  }

  try {
    await removeDevicePushToken(accessToken, previousBackendTokenId);
  } catch (error) {
    if (isNotFoundError(error)) {
      return record;
    }
    await writePendingCleanup({
      accountId,
      backendTokenId: previousBackendTokenId,
    });
  }

  return record;
}

export function addPushTokenListener(
  listener: (expoToken: string) => void
): { remove: () => void } {
  const subscription = Notifications.addPushTokenListener(async () => {
    const expoToken = await getExpoPushToken();
    if (expoToken) listener(expoToken);
  });
  return subscription;
}
