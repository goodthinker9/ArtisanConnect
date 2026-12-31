/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import { IdentityUnavailableScreen } from '@/components/auth/IdentityUnavailableScreen';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: any) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/context/ThemeContext', () => ({
  useThemeContext: jest.fn(),
  useThemeColors: jest.fn(),
}));

jest.mock('@/components/home/ArtisanConnectLogo', () => ({
  ArtisanConnectLogo: () => null,
}));

jest.mock('@/components/home/TibebAccentStrip', () => ({
  TibebAccentStrip: () => null,
}));

import { useAuth } from '@/context/AuthContext';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';

const mockedUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockedUseThemeContext = useThemeContext as jest.MockedFunction<typeof useThemeContext>;
const mockedUseThemeColors = useThemeColors as jest.MockedFunction<typeof useThemeColors>;

const lightColors = {
  background: '#F7F3EA',
  backgroundElement: '#FFFFFF',
  backgroundSelected: '#F3E3DA',
  text: '#292824',
  textSecondary: '#666259',
  accent: '#B85C38',
  secondaryAccent: '#244A3D',
  border: '#E4DDD0',
};
const darkColors = { ...lightColors, background: '#171512', text: '#F4EFE4' };

beforeEach(() => {
  jest.resetAllMocks();
  const retryIdentityVerification = jest.fn().mockResolvedValue(undefined);
  const signOut = jest.fn().mockResolvedValue(undefined);
  mockedUseAuth.mockReturnValue({ retryIdentityVerification, signOut } as any);
  mockedUseThemeContext.mockReturnValue({ preference: 'system', setPreference: jest.fn(), resolvedTheme: 'light', isThemeReady: true } as any);
  mockedUseThemeColors.mockReturnValue(lightColors as any);
});

afterEach(() => {
  cleanup();
});

describe('IdentityUnavailableScreen', () => {
  it('renders title and description in light mode', async () => {
    await render(<IdentityUnavailableScreen />);
    await waitFor(() => {
      expect(screen.getByText('We Could Not Verify Your Account')).toBeTruthy();
      expect(screen.getByText(/Your saved session is safe/)).toBeTruthy();
    });
  });

  it('renders in dark mode', async () => {
    mockedUseThemeColors.mockReturnValue(darkColors as any);
    mockedUseThemeContext.mockReturnValue({ preference: 'dark', setPreference: jest.fn(), resolvedTheme: 'dark', isThemeReady: true } as any);
    await render(<IdentityUnavailableScreen />);
    await waitFor(() => {
      expect(screen.getByText('We Could Not Verify Your Account')).toBeTruthy();
    });
  });

  it('retry button calls retryIdentityVerification', async () => {
    await render(<IdentityUnavailableScreen />);
    await waitFor(() => {
      expect(screen.getByLabelText('Try verifying your account again')).toBeTruthy();
    });
    fireEvent.press(screen.getByLabelText('Try verifying your account again'));
    const auth = mockedUseAuth.mock.results[0].value;
    await waitFor(() => {
      expect(auth.retryIdentityVerification).toHaveBeenCalled();
    });
  });

  it('sign-out button calls signOut', async () => {
    await render(<IdentityUnavailableScreen />);
    await waitFor(() => {
      expect(screen.getByLabelText('Sign out of your account')).toBeTruthy();
    });
    fireEvent.press(screen.getByLabelText('Sign out of your account'));
    const auth = mockedUseAuth.mock.results[0].value;
    await waitFor(() => {
      expect(auth.signOut).toHaveBeenCalled();
    });
  });
});
