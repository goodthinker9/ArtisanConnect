import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import { Colors, Palette } from '@/constants/theme';
import LoginScreen from '../(auth)/login';

let mockResolvedTheme: 'light' | 'dark' = 'light';
let mockIsConfigured = true;
const mockSignIn = jest.fn<Promise<{ ok: boolean; message?: string }>, [string, string]>();
const mockRouterReplace = jest.fn();

jest.mock('expo-router', () => ({
  router: {
    replace: (...args: unknown[]) => mockRouterReplace(...args),
  },
}));

jest.mock('@/context/ThemeContext', () => ({
  useThemeColors: () => {
    const { Colors: ThemeColors } = require('@/constants/theme');
    return mockResolvedTheme === 'dark' ? ThemeColors.dark : ThemeColors.light;
  },
  useThemeContext: () => ({
    resolvedTheme: mockResolvedTheme,
    preference: mockResolvedTheme,
    isThemeReady: true,
    setPreference: jest.fn(),
  }),
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    signIn: mockSignIn,
    isConfigured: mockIsConfigured,
  }),
}));

jest.mock('@/components/home/ArtisanConnectLogo', () => ({
  ArtisanConnectLogo: () => null,
}));

jest.mock('@/components/home/TibebAccentStrip', () => ({
  TibebAccentStrip: () => null,
}));

jest.mock('@expo/vector-icons', () => {
  const ReactLib = require('react');
  const { Text } = require('react-native');
  return {
    Ionicons: ({ name, color, size }: { name: string; color?: string; size?: number }) =>
      ReactLib.createElement(Text, { testID: `icon-${name}`, style: { color, fontSize: size } }, name),
  };
});

jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return {
    SafeAreaView: View,
  };
});

function flatStyle(node: { props: { style?: any } }) {
  return StyleSheet.flatten(node.props.style) ?? {};
}

function setTheme(theme: 'light' | 'dark') {
  mockResolvedTheme = theme;
}

describe('LoginScreen theme migration', () => {
  beforeEach(() => {
    setTheme('light');
    mockIsConfigured = true;
    mockSignIn.mockReset();
    mockRouterReplace.mockReset();
    mockSignIn.mockResolvedValue({ ok: true });
  });

  it('preserves exact light-mode colors including #FBEAEA, setup banner, and guest button', async () => {
    mockIsConfigured = false;
    mockSignIn.mockResolvedValueOnce({ ok: false, message: 'Invalid credentials.' });
    setTheme('light');

    await render(<LoginScreen />);

    expect(flatStyle(screen.getByTestId('login-screen'))).toMatchObject({
      backgroundColor: Palette.warmIvory,
    });
    expect(flatStyle(screen.getByText('Welcome Back'))).toMatchObject({
      color: Palette.charcoal,
    });
    expect(
      flatStyle(screen.getByText('Sign in to manage your ArtisanConnect account and checkout.'))
    ).toMatchObject({
      color: Palette.textSecondary,
    });
    expect(flatStyle(screen.getByTestId('login-setup-banner'))).toMatchObject({
      backgroundColor: Palette.terracottaSoft,
      borderColor: Palette.terracotta,
    });
    expect(flatStyle(screen.getByTestId('icon-information-circle-outline'))).toMatchObject({
      color: Palette.terracotta,
    });
    expect(
      flatStyle(
        screen.getByText(
          'Authentication is not set up yet. Add your Supabase URL and publishable key to mobile/.env, then restart the app.'
        )
      )
    ).toMatchObject({
      color: Palette.terracottaDark,
    });
    expect(flatStyle(screen.getByTestId('login-card'))).toMatchObject({
      backgroundColor: Palette.surface,
      borderColor: Palette.border,
    });
    expect(flatStyle(screen.getByText('New to ArtisanConnect?'))).toMatchObject({
      color: Palette.textSecondary,
    });
    expect(flatStyle(screen.getByText('Create an account'))).toMatchObject({
      color: Palette.terracotta,
    });
    expect(flatStyle(screen.getByTestId('icon-storefront-outline'))).toMatchObject({
      color: Palette.forestGreen,
    });
    expect(flatStyle(screen.getByText('Continue browsing as a guest'))).toMatchObject({
      color: Palette.forestGreen,
    });

    await act(async () => {
      fireEvent.changeText(screen.getByLabelText('Email Address'), 'user@example.com');
      fireEvent.changeText(screen.getByLabelText('Password'), 'secret123');
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Sign in'));
    });

    await waitFor(() => expect(screen.getByTestId('login-error-banner')).toBeTruthy());
    expect(flatStyle(screen.getByTestId('login-error-banner'))).toMatchObject({
      backgroundColor: '#FBEAEA',
      borderColor: Palette.error,
    });
    expect(flatStyle(screen.getByTestId('icon-alert-circle-outline'))).toMatchObject({
      color: Palette.error,
    });
    expect(flatStyle(screen.getByText('Invalid credentials.'))).toMatchObject({
      color: Palette.error,
    });
  });

  it('applies dark-mode semantic colors across all screen elements including setup and error banners', async () => {
    mockIsConfigured = false;
    mockSignIn.mockResolvedValueOnce({ ok: false, message: 'Bad email or password.' });
    setTheme('dark');

    await render(<LoginScreen />);

    expect(flatStyle(screen.getByTestId('login-screen'))).toMatchObject({
      backgroundColor: Colors.dark.background,
    });
    expect(flatStyle(screen.getByText('Welcome Back'))).toMatchObject({
      color: Colors.dark.text,
    });
    expect(
      flatStyle(screen.getByText('Sign in to manage your ArtisanConnect account and checkout.'))
    ).toMatchObject({
      color: Colors.dark.textSecondary,
    });
    expect(flatStyle(screen.getByTestId('login-setup-banner'))).toMatchObject({
      backgroundColor: Colors.dark.backgroundSelected,
      borderColor: Colors.dark.accent,
    });
    expect(flatStyle(screen.getByTestId('icon-information-circle-outline'))).toMatchObject({
      color: Colors.dark.accent,
    });
    expect(
      flatStyle(
        screen.getByText(
          'Authentication is not set up yet. Add your Supabase URL and publishable key to mobile/.env, then restart the app.'
        )
      )
    ).toMatchObject({
      color: Colors.dark.accent,
    });
    expect(flatStyle(screen.getByTestId('login-card'))).toMatchObject({
      backgroundColor: Colors.dark.backgroundElement,
      borderColor: Colors.dark.border,
    });
    expect(flatStyle(screen.getByText('New to ArtisanConnect?'))).toMatchObject({
      color: Colors.dark.textSecondary,
    });
    expect(flatStyle(screen.getByText('Create an account'))).toMatchObject({
      color: Colors.dark.accent,
    });
    expect(flatStyle(screen.getByTestId('icon-storefront-outline'))).toMatchObject({
      color: Colors.dark.secondaryAccent,
    });
    expect(flatStyle(screen.getByText('Continue browsing as a guest'))).toMatchObject({
      color: Colors.dark.secondaryAccent,
    });

    await act(async () => {
      fireEvent.changeText(screen.getByLabelText('Email Address'), 'user@example.com');
      fireEvent.changeText(screen.getByLabelText('Password'), 'secret123');
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Sign in'));
    });

    await waitFor(() => expect(screen.getByTestId('login-error-banner')).toBeTruthy());
    expect(flatStyle(screen.getByTestId('login-error-banner'))).toMatchObject({
      backgroundColor: Colors.dark.backgroundSelected,
      borderColor: Colors.dark.error,
    });
    expect(flatStyle(screen.getByTestId('icon-alert-circle-outline'))).toMatchObject({
      color: Colors.dark.error,
    });
    expect(flatStyle(screen.getByText('Bad email or password.'))).toMatchObject({
      color: Colors.dark.error,
    });
  });

  it('updates live during Light -> Dark -> Light rerender without remounting', async () => {
    setTheme('light');
    const view = await render(<LoginScreen />);

    expect(flatStyle(screen.getByTestId('login-screen')).backgroundColor).toBe(Palette.warmIvory);
    expect(flatStyle(screen.getByTestId('login-card'))).toMatchObject({
      backgroundColor: Palette.surface,
      borderColor: Palette.border,
    });

    setTheme('dark');
    await view.rerender(<LoginScreen />);

    expect(flatStyle(screen.getByTestId('login-screen')).backgroundColor).toBe(
      Colors.dark.background
    );
    expect(flatStyle(screen.getByTestId('login-card'))).toMatchObject({
      backgroundColor: Colors.dark.backgroundElement,
      borderColor: Colors.dark.border,
    });
    expect(flatStyle(screen.getByText('Create an account')).color).toBe(Colors.dark.accent);
    expect(flatStyle(screen.getByText('Continue browsing as a guest')).color).toBe(
      Colors.dark.secondaryAccent
    );

    setTheme('light');
    await view.rerender(<LoginScreen />);

    expect(flatStyle(screen.getByTestId('login-screen')).backgroundColor).toBe(Palette.warmIvory);
    expect(flatStyle(screen.getByTestId('login-card'))).toMatchObject({
      backgroundColor: Palette.surface,
      borderColor: Palette.border,
    });
    expect(flatStyle(screen.getByText('Create an account')).color).toBe(Palette.terracotta);
    expect(flatStyle(screen.getByText('Continue browsing as a guest')).color).toBe(
      Palette.forestGreen
    );
  });

  it('validates required fields and EMAIL_PATTERN, and clears field errors on edit', async () => {
    await render(<LoginScreen />);

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Sign in'));
    });

    expect(screen.getByText('Email address is required.')).toBeTruthy();
    expect(screen.getByText('Password is required.')).toBeTruthy();
    expect(mockSignIn).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.changeText(screen.getByLabelText('Email Address'), 'not-an-email');
    });
    expect(screen.queryByText('Email address is required.')).toBeNull();
    expect(screen.getByText('Password is required.')).toBeTruthy();

    await act(async () => {
      fireEvent.changeText(screen.getByLabelText('Password'), 'secret');
    });
    expect(screen.queryByText('Password is required.')).toBeNull();

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Sign in'));
    });
    expect(screen.getByText('Enter a valid email address.')).toBeTruthy();
    expect(mockSignIn).not.toHaveBeenCalled();
  });

  it('sends trimmed email and original password, and shows fallback error message when absent', async () => {
    mockSignIn.mockResolvedValueOnce({ ok: false });

    await render(<LoginScreen />);

    await act(async () => {
      fireEvent.changeText(screen.getByLabelText('Email Address'), '  artisan@example.com  ');
      fireEvent.changeText(screen.getByLabelText('Password'), '  MyPass123  ');
    });

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Sign in'));
    });

    expect(mockSignIn).toHaveBeenCalledTimes(1);
    expect(mockSignIn).toHaveBeenCalledWith('artisan@example.com', '  MyPass123  ');
    await waitFor(() => {
      expect(screen.getByText('Could not sign in. Please try again.')).toBeTruthy();
    });
  });

  it('prevents synchronous duplicate submissions with submittingRef guard', async () => {
    let resolveSignIn!: (value: { ok: boolean }) => void;
    mockSignIn.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSignIn = resolve;
        })
    );

    await render(<LoginScreen />);

    await act(async () => {
      fireEvent.changeText(screen.getByLabelText('Email Address'), 'buyer@example.com');
      fireEvent.changeText(screen.getByLabelText('Password'), 'password123');
    });

    const signInButton = screen.getByLabelText('Sign in');
    await act(async () => {
      fireEvent.press(signInButton);
      fireEvent.press(signInButton);
    });

    expect(mockSignIn).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveSignIn({ ok: true });
    });

    await waitFor(() => {
      expect(signInButton.props.accessibilityState).toMatchObject({
        disabled: false,
        busy: false,
      });
    });
  });

  it('navigates to /sign-up and / from footer and guest actions', async () => {
    await render(<LoginScreen />);

    fireEvent.press(screen.getByLabelText('Create a new account'));
    expect(mockRouterReplace).toHaveBeenCalledWith('/sign-up');

    fireEvent.press(screen.getByLabelText('Continue browsing as a guest'));
    expect(mockRouterReplace).toHaveBeenCalledWith('/');
  });
});
