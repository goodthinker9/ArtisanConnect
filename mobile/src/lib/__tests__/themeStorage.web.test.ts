/// <reference types="jest" />

import { Platform } from 'react-native';

beforeAll(() => {
  (Platform as { OS: string }).OS = 'web';
});

import {
  readThemePreference,
  writeThemePreference,
} from '@/lib/themeStorage';

describe('themeStorage on web', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    (globalThis as any).window = {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
      },
    };
  });

  afterEach(() => {
    delete (globalThis as any).window;
  });

  it('defaults to system when no value is stored', async () => {
    await expect(readThemePreference()).resolves.toBe('system');
  });

  it('reads and writes a preference', async () => {
    await writeThemePreference('light');
    await expect(readThemePreference()).resolves.toBe('light');
  });

  it('falls back to system for invalid stored values', async () => {
    (globalThis as any).window.localStorage.setItem(
      'artisanconnect.appearance-preference',
      'invalid'
    );
    await expect(readThemePreference()).resolves.toBe('system');
  });
});