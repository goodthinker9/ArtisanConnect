import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export type AppearancePreference = 'light' | 'dark' | 'system';

const THEME_PREFERENCE_KEY = 'artisanconnect.appearance-preference';

function isAppearancePreference(value: unknown): value is AppearancePreference {
  return value === 'light' || value === 'dark' || value === 'system';
}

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

async function getItem(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    const storage = getWebStorage();
    if (!storage) return null;
    try {
      return storage.getItem(key);
    } catch {
      return null;
    }
  }
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

async function setItem(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    const storage = getWebStorage();
    if (!storage) return;
    try {
      storage.setItem(key, value);
    } catch {
      // Storage can be blocked or full; keep the in-memory preference.
    }
    return;
  }
  try {
    await SecureStore.setItemAsync(key, value);
  } catch {
    // Secure storage can be unavailable; keep the in-memory preference.
  }
}

export async function readThemePreference(): Promise<AppearancePreference> {
  try {
    const value = await getItem(THEME_PREFERENCE_KEY);
    return isAppearancePreference(value) ? value : 'system';
  } catch {
    return 'system';
  }
}

export async function writeThemePreference(
  preference: AppearancePreference
): Promise<void> {
  await setItem(THEME_PREFERENCE_KEY, preference);
}