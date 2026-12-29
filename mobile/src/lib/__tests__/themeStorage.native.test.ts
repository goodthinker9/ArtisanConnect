/// <reference types="jest" />

import { Platform } from 'react-native';

beforeAll(() => {
  (Platform as { OS: string }).OS = 'ios';
});

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
}));

import * as SecureStore from 'expo-secure-store';
import {
  readThemePreference,
  writeThemePreference,
} from '@/lib/themeStorage';

const mockedGetItem = SecureStore.getItemAsync as jest.MockedFunction<
  typeof SecureStore.getItemAsync
>;
const mockedSetItem = SecureStore.setItemAsync as jest.MockedFunction<
  typeof SecureStore.setItemAsync
>;

beforeEach(() => {
  mockedGetItem.mockReset();
  mockedSetItem.mockReset();
});

describe('themeStorage on native', () => {
  it('defaults to system when no value is stored', async () => {
    mockedGetItem.mockResolvedValue(null);
    await expect(readThemePreference()).resolves.toBe('system');
  });

  it('reads light, dark, and system preferences', async () => {
    mockedGetItem.mockResolvedValueOnce('light');
    await expect(readThemePreference()).resolves.toBe('light');

    mockedGetItem.mockResolvedValueOnce('dark');
    await expect(readThemePreference()).resolves.toBe('dark');

    mockedGetItem.mockResolvedValueOnce('system');
    await expect(readThemePreference()).resolves.toBe('system');
  });

  it('falls back to system for invalid stored values', async () => {
    mockedGetItem.mockResolvedValue('not-a-theme');
    await expect(readThemePreference()).resolves.toBe('system');
  });

  it('writes the selected preference', async () => {
    mockedSetItem.mockResolvedValue(undefined);
    await writeThemePreference('dark');
    expect(mockedSetItem).toHaveBeenCalledWith(
      'artisanconnect.appearance-preference',
      'dark'
    );
  });
});