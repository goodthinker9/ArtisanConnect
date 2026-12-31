import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * Session storage for Supabase Auth.
 *
 * Native (iOS / Android): expo-secure-store, encrypted by the OS. Values are
 * split into small chunks because some iOS versions reject single SecureStore
 * values above about 2048 bytes.
 *
 * Web: localStorage fallback. SecureStore has no web support. localStorage is
 * NOT encrypted and can be read by scripts on the same origin, so production
 * web builds must use HTTPS, a strict Content-Security-Policy and short
 * session lifetimes.
 */

const CHUNK_SIZE = 1800;
const CHUNK_COUNT_SUFFIX = '__chunks';
const CHUNK_PART_SEGMENT = '__part_';

const ONBOARDING_KEY = 'artisanconnect.onboarding-complete';
const INTRO_SEEN_KEY = 'artisanconnect.intro-seen-v1';

const SECURE_STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED,
};

function getWebStorage(): Storage | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function webGetItem(key: string): string | null {
  const storage = getWebStorage();
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function webSetItem(key: string, value: string): void {
  const storage = getWebStorage();
  if (!storage) return;
  try {
    storage.setItem(key, value);
  } catch {
    // Storage can be full or blocked (for example in private mode).
  }
}

function webRemoveItem(key: string): void {
  const storage = getWebStorage();
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Nothing else to clear.
  }
}

async function secureDeleteKey(key: string): Promise<void> {
  const countKey = `${key}${CHUNK_COUNT_SUFFIX}`;
  const countRaw = await SecureStore.getItemAsync(countKey);
  await SecureStore.deleteItemAsync(key);

  if (countRaw) {
    const count = Number.parseInt(countRaw, 10);
    if (Number.isFinite(count) && count > 0) {
      for (let index = 0; index < count; index += 1) {
        await SecureStore.deleteItemAsync(`${key}${CHUNK_PART_SEGMENT}${index}`);
      }
    }
  }
  await SecureStore.deleteItemAsync(countKey);
}

async function secureGetItem(key: string): Promise<string | null> {
  const countKey = `${key}${CHUNK_COUNT_SUFFIX}`;
  const countRaw = await SecureStore.getItemAsync(countKey);
  if (countRaw) {
    const count = Number.parseInt(countRaw, 10);
    if (Number.isFinite(count) && count > 0) {
      const chunks: string[] = [];
      for (let index = 0; index < count; index += 1) {
        const part = await SecureStore.getItemAsync(`${key}${CHUNK_PART_SEGMENT}${index}`);
        if (part == null) return null;
        chunks.push(part);
      }
      return chunks.join('');
    }
  }
  return SecureStore.getItemAsync(key);
}

async function secureSetItem(key: string, value: string): Promise<void> {
  await secureDeleteKey(key);

  if (value.length <= CHUNK_SIZE) {
    await SecureStore.setItemAsync(key, value, SECURE_STORE_OPTIONS);
    return;
  }

  const chunks: string[] = [];
  for (let offset = 0; offset < value.length; offset += CHUNK_SIZE) {
    chunks.push(value.slice(offset, offset + CHUNK_SIZE));
  }

  for (let index = 0; index < chunks.length; index += 1) {
    await SecureStore.setItemAsync(
      `${key}${CHUNK_PART_SEGMENT}${index}`,
      chunks[index],
      SECURE_STORE_OPTIONS
    );
  }
  await SecureStore.setItemAsync(
    `${key}${CHUNK_COUNT_SUFFIX}`,
    String(chunks.length),
    SECURE_STORE_OPTIONS
  );
}

export const authStorage = {
  getItem: async (key: string): Promise<string | null> => {
    if (Platform.OS === 'web') {
      return webGetItem(key);
    }
    return secureGetItem(key);
  },
  setItem: async (key: string, value: string): Promise<void> => {
    if (Platform.OS === 'web') {
      webSetItem(key, value);
      return;
    }
    await secureSetItem(key, value);
  },
  removeItem: async (key: string): Promise<void> => {
    if (Platform.OS === 'web') {
      webRemoveItem(key);
      return;
    }
    await secureDeleteKey(key);
  },
};

export async function readOnboardingComplete(): Promise<boolean> {
  const value = await authStorage.getItem(ONBOARDING_KEY);
  return value === 'true';
}

export async function writeOnboardingComplete(): Promise<void> {
  await authStorage.setItem(ONBOARDING_KEY, 'true');
}

export async function readIntroSeen(): Promise<boolean> {
  try {
    const value = await authStorage.getItem(INTRO_SEEN_KEY);
    return value === 'true';
  } catch {
    // Storage failures must never block startup or replay the intro endlessly.
    return true;
  }
}

export async function writeIntroSeen(): Promise<void> {
  try {
    await authStorage.setItem(INTRO_SEEN_KEY, 'true');
  } catch {
    // Storage can be blocked or unavailable; fail silently.
  }
}
