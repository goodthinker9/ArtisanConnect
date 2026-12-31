import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import { Colors, Palette } from '@/constants/theme';
import SignUpScreen from '../(auth)/sign-up';

let mockResolvedTheme: 'light' | 'dark' = 'light';
let mockIsConfigured = true;
const mockSignUp = jest.fn<
  Promise<{ ok: boolean; needsEmailConfirmation?: boolean; message?: string }>,
  [{ fullName: string; email: string; password: string }]
>();
const mockResendConfirmationEmail = jest.fn<
  Promise<{ ok: boolean; message?: string }>,
  [string]
>();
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
    signUp: mockSignUp,
    resendConfirmationEmail: mockResendConfirmationEmail,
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

async function fillValidForm(
  fullName = 'Abebe Bikila',
  email = 'abebe@example.com',
  password = 'password123',
  confirmPassword = 'password123'
) {
  await act(async () => {
    fireEvent.changeText(screen.getByLabelText('Full Name'), fullName);
    fireEvent.changeText(screen.getByLabelText('Email Address'), email);
    fireEvent.changeText(screen.getByLabelText('Password'), password);
    fireEvent.changeText(screen.getByLabelText('Confirm Password'), confirmPassword);
  });
}

describe('SignUpScreen theme migration', () => {
  beforeEach(() => {
    setTheme('light');
    mockIsConfigured = true;
    mockSignUp.mockReset();
    mockResendConfirmationEmail.mockReset();
    mockRouterReplace.mockReset();
    mockSignUp.mockResolvedValue({ ok: true });
    mockResendConfirmationEmail.mockResolvedValue({ ok: true });
  });

  it('preserves exact light-mode colors in form view including setup banner and #FBEAEA error banner', async () => {
    mockIsConfigured = false;
    mockSignUp.mockResolvedValueOnce({ ok: false, message: 'Email already registered.' });
    setTheme('light');

    await render(<SignUpScreen />);

    expect(flatStyle(screen.getByTestId('signup-screen'))).toMatchObject({
      backgroundColor: Palette.warmIvory,
    });
    expect(flatStyle(screen.getByText('Create Your Account'))).toMatchObject({
      color: Palette.charcoal,
    });
    expect(
      flatStyle(
        screen.getByText(
          'Join ArtisanConnect to shop authentic Ethiopian crafts and manage your orders.'
        )
      )
    ).toMatchObject({ color: Palette.textSecondary });
    expect(flatStyle(screen.getByTestId('signup-setup-banner'))).toMatchObject({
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
    ).toMatchObject({ color: Palette.terracottaDark });
    expect(flatStyle(screen.getByTestId('signup-card'))).toMatchObject({
      backgroundColor: Palette.surface,
      borderColor: Palette.border,
    });
    expect(
      flatStyle(
        screen.getByText(
          'New accounts are created as customer accounts. Artisan and administrator roles are assigned by the marketplace team.'
        )
      )
    ).toMatchObject({ color: Palette.textMuted });
    expect(flatStyle(screen.getByText('Already have an account?'))).toMatchObject({
      color: Palette.textSecondary,
    });
    expect(flatStyle(screen.getByText('Sign in'))).toMatchObject({
      color: Palette.terracotta,
    });

    await fillValidForm();
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Create account'));
    });

    await waitFor(() => expect(screen.getByTestId('signup-error-banner')).toBeTruthy());
    expect(flatStyle(screen.getByTestId('signup-error-banner'))).toMatchObject({
      backgroundColor: '#FBEAEA',
      borderColor: Palette.error,
    });
    expect(flatStyle(screen.getByTestId('icon-alert-circle-outline'))).toMatchObject({
      color: Palette.error,
    });
    expect(flatStyle(screen.getByText('Email already registered.'))).toMatchObject({
      color: Palette.error,
    });
  });

  it('applies dark-mode semantic colors across all form view elements and banners', async () => {
    mockIsConfigured = false;
    mockSignUp.mockResolvedValueOnce({ ok: false, message: 'Signup failed.' });
    setTheme('dark');

    await render(<SignUpScreen />);

    expect(flatStyle(screen.getByTestId('signup-screen'))).toMatchObject({
      backgroundColor: Colors.dark.background,
    });
    expect(flatStyle(screen.getByText('Create Your Account'))).toMatchObject({
      color: Colors.dark.text,
    });
    expect(
      flatStyle(
        screen.getByText(
          'Join ArtisanConnect to shop authentic Ethiopian crafts and manage your orders.'
        )
      )
    ).toMatchObject({ color: Colors.dark.textSecondary });
    expect(flatStyle(screen.getByTestId('signup-setup-banner'))).toMatchObject({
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
    ).toMatchObject({ color: Colors.dark.accent });
    expect(flatStyle(screen.getByTestId('signup-card'))).toMatchObject({
      backgroundColor: Colors.dark.backgroundElement,
      borderColor: Colors.dark.border,
    });
    expect(
      flatStyle(
        screen.getByText(
          'New accounts are created as customer accounts. Artisan and administrator roles are assigned by the marketplace team.'
        )
      )
    ).toMatchObject({ color: Colors.dark.textSecondary });
    expect(flatStyle(screen.getByText('Already have an account?'))).toMatchObject({
      color: Colors.dark.textSecondary,
    });
    expect(flatStyle(screen.getByText('Sign in'))).toMatchObject({
      color: Colors.dark.accent,
    });

    await fillValidForm();
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Create account'));
    });

    await waitFor(() => expect(screen.getByTestId('signup-error-banner')).toBeTruthy());
    expect(flatStyle(screen.getByTestId('signup-error-banner'))).toMatchObject({
      backgroundColor: Colors.dark.backgroundSelected,
      borderColor: Colors.dark.error,
    });
    expect(flatStyle(screen.getByTestId('icon-alert-circle-outline'))).toMatchObject({
      color: Colors.dark.error,
    });
    expect(flatStyle(screen.getByText('Signup failed.'))).toMatchObject({
      color: Colors.dark.error,
    });
  });

  it('updates form view live during Light -> Dark -> Light rerender without remounting', async () => {
    setTheme('light');
    const view = await render(<SignUpScreen />);

    expect(flatStyle(screen.getByTestId('signup-screen')).backgroundColor).toBe(Palette.warmIvory);
    expect(flatStyle(screen.getByText('Sign in')).color).toBe(Palette.terracotta);

    setTheme('dark');
    await view.rerender(<SignUpScreen />);

    expect(flatStyle(screen.getByTestId('signup-screen')).backgroundColor).toBe(
      Colors.dark.background
    );
    expect(flatStyle(screen.getByTestId('signup-card'))).toMatchObject({
      backgroundColor: Colors.dark.backgroundElement,
      borderColor: Colors.dark.border,
    });
    expect(flatStyle(screen.getByText('Sign in')).color).toBe(Colors.dark.accent);

    setTheme('light');
    await view.rerender(<SignUpScreen />);

    expect(flatStyle(screen.getByTestId('signup-screen')).backgroundColor).toBe(Palette.warmIvory);
    expect(flatStyle(screen.getByTestId('signup-card'))).toMatchObject({
      backgroundColor: Palette.surface,
      borderColor: Palette.border,
    });
    expect(flatStyle(screen.getByText('Sign in')).color).toBe(Palette.terracotta);
  });

  it('validates all four fields and clears per-field errors when edited', async () => {
    await render(<SignUpScreen />);

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Create account'));
    });

    expect(screen.getByText('Full name is required.')).toBeTruthy();
    expect(screen.getByText('Email address is required.')).toBeTruthy();
    expect(screen.getByText('Password is required.')).toBeTruthy();
    expect(screen.getByText('Confirm your password.')).toBeTruthy();
    expect(mockSignUp).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.changeText(screen.getByLabelText('Full Name'), 'A');
    });
    expect(screen.queryByText('Full name is required.')).toBeNull();

    await act(async () => {
      fireEvent.changeText(screen.getByLabelText('Email Address'), 'invalid-email');
      fireEvent.changeText(screen.getByLabelText('Password'), '12345');
      fireEvent.changeText(screen.getByLabelText('Confirm Password'), '54321');
    });
    expect(screen.queryByText('Email address is required.')).toBeNull();
    expect(screen.queryByText('Password is required.')).toBeNull();
    expect(screen.queryByText('Confirm your password.')).toBeNull();

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Create account'));
    });

    expect(screen.getByText('Enter at least 2 characters for your full name.')).toBeTruthy();
    expect(screen.getByText('Enter a valid email address.')).toBeTruthy();
    expect(screen.getByText('Password must be at least 6 characters.')).toBeTruthy();
    expect(screen.getByText('Passwords do not match.')).toBeTruthy();
    expect(mockSignUp).not.toHaveBeenCalled();
  });

  it('toggles password visibility through AuthTextField', async () => {
    await render(<SignUpScreen />);

    const passwordInput = screen.getByLabelText('Password');
    expect(passwordInput.props.secureTextEntry).toBe(true);

    const toggleButtons = screen.getAllByLabelText('Show password');
    await act(async () => {
      fireEvent.press(toggleButtons[0]);
    });

    expect(screen.getByLabelText('Password').props.secureTextEntry).toBe(false);
    expect(screen.getByLabelText('Hide password')).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Hide password'));
    });

    expect(screen.getByLabelText('Password').props.secureTextEntry).toBe(true);
  });

  it('submits trimmed name and email with original password, guards duplicates, and shows fallback error', async () => {
    let resolveSignUp!: (value: { ok: boolean }) => void;
    mockSignUp.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSignUp = resolve;
        })
    );

    await render(<SignUpScreen />);
    await fillValidForm('  Abebe Bikila  ', '  abebe@example.com  ', '  Secret1  ', '  Secret1  ');

    const submitButton = screen.getByLabelText('Create account');
    await act(async () => {
      fireEvent.press(submitButton);
      fireEvent.press(submitButton);
    });

    expect(mockSignUp).toHaveBeenCalledTimes(1);
    expect(mockSignUp).toHaveBeenCalledWith({
      fullName: 'Abebe Bikila',
      email: 'abebe@example.com',
      password: '  Secret1  ',
    });
    expect(submitButton.props.accessibilityState).toMatchObject({
      disabled: true,
      busy: true,
    });

    await act(async () => {
      resolveSignUp({ ok: false });
    });

    await waitFor(() => {
      expect(screen.getByText('Could not create your account. Please try again.')).toBeTruthy();
      expect(submitButton.props.accessibilityState).toMatchObject({
        disabled: false,
        busy: false,
      });
    });
  });

  it('renders confirmation view in Light and Dark with live switching, resend guard, and success/error banners', async () => {
    mockSignUp.mockResolvedValueOnce({ ok: true, needsEmailConfirmation: true });
    let resolveResend!: (value: { ok: boolean; message?: string }) => void;
    mockResendConfirmationEmail.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveResend = resolve;
        })
    );

    setTheme('light');
    const view = await render(<SignUpScreen />);
    await fillValidForm('Abebe Bikila', 'confirm@example.com', 'password123', 'password123');
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Create account'));
    });

    await waitFor(() => expect(screen.getByText('Check Your Email')).toBeTruthy());
    expect(screen.getByText('confirm@example.com')).toBeTruthy();

    // Light-mode confirmation colors
    expect(flatStyle(screen.getByTestId('signup-screen'))).toMatchObject({
      backgroundColor: Palette.warmIvory,
    });
    expect(flatStyle(screen.getByTestId('signup-confirm-icon-circle'))).toMatchObject({
      backgroundColor: Palette.forestGreenSoft,
    });
    expect(flatStyle(screen.getByTestId('icon-mail-open-outline'))).toMatchObject({
      color: Palette.forestGreen,
    });
    expect(flatStyle(screen.getByText('Check Your Email'))).toMatchObject({
      color: Palette.charcoal,
    });
    expect(flatStyle(screen.getByText('confirm@example.com'))).toMatchObject({
      color: Palette.charcoal,
    });
    expect(
      flatStyle(
        screen.getByText(
          'If you do not see the email, check your spam folder. Email delivery settings are managed in the Supabase project dashboard.'
        )
      )
    ).toMatchObject({ color: Palette.textMuted });

    // Resend success with fallback message + loading guard
    const resendButton = screen.getByLabelText('Resend Confirmation Email');
    await act(async () => {
      fireEvent.press(resendButton);
    });
    expect(mockResendConfirmationEmail).toHaveBeenCalledTimes(1);
    expect(mockResendConfirmationEmail).toHaveBeenCalledWith('confirm@example.com');
    expect(resendButton.props.accessibilityState).toMatchObject({ disabled: true, busy: true });

    await act(async () => {
      fireEvent.press(resendButton);
    });
    expect(mockResendConfirmationEmail).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveResend({ ok: true });
    });

    await waitFor(() => expect(screen.getByText('Confirmation email sent.')).toBeTruthy());
    expect(flatStyle(screen.getByTestId('signup-success-banner'))).toMatchObject({
      backgroundColor: Palette.forestGreenSoft,
      borderColor: Palette.forestGreen,
    });
    expect(flatStyle(screen.getByTestId('icon-checkmark-circle-outline'))).toMatchObject({
      color: Palette.forestGreen,
    });
    expect(flatStyle(screen.getByText('Confirmation email sent.'))).toMatchObject({
      color: Palette.forestGreen,
    });

    // Live switch to Dark mode in confirmation view
    setTheme('dark');
    await view.rerender(<SignUpScreen />);

    expect(flatStyle(screen.getByTestId('signup-screen'))).toMatchObject({
      backgroundColor: Colors.dark.background,
    });
    expect(flatStyle(screen.getByTestId('signup-card'))).toMatchObject({
      backgroundColor: Colors.dark.backgroundElement,
      borderColor: Colors.dark.border,
    });
    expect(flatStyle(screen.getByTestId('signup-confirm-icon-circle'))).toMatchObject({
      backgroundColor: Colors.dark.backgroundSelected,
    });
    expect(flatStyle(screen.getByTestId('icon-mail-open-outline'))).toMatchObject({
      color: Colors.dark.secondaryAccent,
    });
    expect(flatStyle(screen.getByText('Check Your Email'))).toMatchObject({
      color: Colors.dark.text,
    });
    expect(flatStyle(screen.getByText('confirm@example.com'))).toMatchObject({
      color: Colors.dark.text,
    });
    expect(flatStyle(screen.getByTestId('signup-success-banner'))).toMatchObject({
      backgroundColor: Colors.dark.backgroundSelected,
      borderColor: Colors.dark.secondaryAccent,
    });
    expect(flatStyle(screen.getByTestId('icon-checkmark-circle-outline'))).toMatchObject({
      color: Colors.dark.secondaryAccent,
    });
    expect(flatStyle(screen.getByText('Confirmation email sent.'))).toMatchObject({
      color: Colors.dark.secondaryAccent,
    });
    expect(
      flatStyle(
        screen.getByText(
          'If you do not see the email, check your spam folder. Email delivery settings are managed in the Supabase project dashboard.'
        )
      )
    ).toMatchObject({ color: Colors.dark.textSecondary });

    // Resend error fallback in Dark mode
    mockResendConfirmationEmail.mockResolvedValueOnce({ ok: false });
    await act(async () => {
      fireEvent.press(resendButton);
    });
    await waitFor(() =>
      expect(screen.getByText('Could not resend the confirmation email.')).toBeTruthy()
    );
    expect(flatStyle(screen.getByTestId('signup-error-banner'))).toMatchObject({
      backgroundColor: Colors.dark.backgroundSelected,
      borderColor: Colors.dark.error,
    });

    // Back to Light mode
    setTheme('light');
    await view.rerender(<SignUpScreen />);
    expect(flatStyle(screen.getByTestId('signup-error-banner')).backgroundColor).toBe('#FBEAEA');

    // Navigation from confirmation view
    fireEvent.press(screen.getByLabelText('Back to Sign In'));
    expect(mockRouterReplace).toHaveBeenCalledWith('/login');
  });

  it('navigates to /login from footer Sign in link', async () => {
    await render(<SignUpScreen />);

    fireEvent.press(screen.getByLabelText('Sign in instead'));
    expect(mockRouterReplace).toHaveBeenCalledWith('/login');
  });
});
