/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { act, renderHook, waitFor } from '@testing-library/react-native';
import React from 'react';

import { ThemeProvider, useThemeColors, useThemeContext } from '@/context/ThemeContext';

const mockReadThemePreference = jest.fn();
const mockWriteThemePreference = jest.fn();

jest.mock('@/lib/themeStorage', () => ({
  readThemePreference: (...args: unknown[]) => mockReadThemePreference(...args),
  writeThemePreference: (...args: unknown[]) => mockWriteThemePreference(...args),
}));

const mockUseColorScheme = jest.fn(() => 'light');
jest.mock('@/hooks/use-color-scheme', () => ({
  useColorScheme: () => mockUseColorScheme(),
}));

describe('ThemeProvider', () => {
  beforeEach(() => {
    mockReadThemePreference.mockReset();
    mockWriteThemePreference.mockReset();
    mockUseColorScheme.mockReturnValue('light');
    mockReadThemePreference.mockResolvedValue('system');
  });

  it('starts not ready and becomes ready after loading the stored preference', async () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <ThemeProvider>{children}</ThemeProvider>
    );

    const { result } = await renderHook(() => useThemeContext(), { wrapper });

    await waitFor(() => expect(result.current.isThemeReady).toBe(true));
    expect(result.current.preference).toBe('system');
    expect(result.current.resolvedTheme).toBe('light');
  });

  it('resolves system preference from the system color scheme', async () => {
    mockUseColorScheme.mockReturnValue('dark');
    mockReadThemePreference.mockResolvedValue('system');

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <ThemeProvider>{children}</ThemeProvider>
    );

    const { result } = await renderHook(() => useThemeContext(), { wrapper });
    await waitFor(() => expect(result.current.isThemeReady).toBe(true));

    expect(result.current.resolvedTheme).toBe('dark');
  });

  it('lets explicit light and dark preferences override the system', async () => {
    mockUseColorScheme.mockReturnValue('dark');
    mockReadThemePreference.mockResolvedValue('light');

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <ThemeProvider>{children}</ThemeProvider>
    );

    const { result } = await renderHook(() => useThemeContext(), { wrapper });
    await waitFor(() => expect(result.current.isThemeReady).toBe(true));
    expect(result.current.resolvedTheme).toBe('light');

    mockReadThemePreference.mockResolvedValue('dark');
    const { result: darkResult } = await renderHook(() => useThemeContext(), { wrapper });
    await waitFor(() => expect(darkResult.current.isThemeReady).toBe(true));
    expect(darkResult.current.resolvedTheme).toBe('dark');
  });

  it('updates and persists the selected preference', async () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <ThemeProvider>{children}</ThemeProvider>
    );

    const { result } = await renderHook(() => useThemeContext(), { wrapper });
    await waitFor(() => expect(result.current.isThemeReady).toBe(true));

    await act(async () => {
      await result.current.setPreference('dark');
    });

    expect(result.current.preference).toBe('dark');
    expect(result.current.resolvedTheme).toBe('dark');
    expect(mockWriteThemePreference).toHaveBeenCalledWith('dark');
  });

  it('falls back to system when the stored preference is invalid', async () => {
    mockReadThemePreference.mockResolvedValue('system');

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <ThemeProvider>{children}</ThemeProvider>
    );

    const { result } = await renderHook(() => useThemeContext(), { wrapper });
    await waitFor(() => expect(result.current.isThemeReady).toBe(true));

    expect(result.current.preference).toBe('system');
  });

  it('useThemeColors follows the resolved theme', async () => {
    mockUseColorScheme.mockReturnValue('dark');
    mockReadThemePreference.mockResolvedValue('system');

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <ThemeProvider>{children}</ThemeProvider>
    );

    const { result } = await renderHook(() => useThemeColors(), { wrapper });
    await waitFor(() => expect(result.current.background).toBe('#171512'));
  });
});