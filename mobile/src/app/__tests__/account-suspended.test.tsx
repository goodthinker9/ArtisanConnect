import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import { Colors, Palette } from '@/constants/theme';
import AccountSuspendedScreen from '../account-suspended';

let mockResolvedTheme: 'light' | 'dark' = 'light';
const mockRetryIdentityVerification = jest.fn<Promise<void>, []>();
const mockSignOut = jest.fn<Promise<void>, []>();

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
    retryIdentityVerification: mockRetryIdentityVerification,
    signOut: mockSignOut,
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

describe('AccountSuspendedScreen theme migration', () => {
  beforeEach(() => {
    setTheme('light');
    mockRetryIdentityVerification.mockReset();
    mockSignOut.mockReset();
    mockRetryIdentityVerification.mockResolvedValue(undefined);
    mockSignOut.mockResolvedValue(undefined);
  });

  it('preserves exact light-mode colors including raw #FBEAEA', async () => {
    setTheme('light');
    await render(<AccountSuspendedScreen />);

    expect(flatStyle(screen.getByTestId('account-suspended-screen'))).toMatchObject({
      backgroundColor: Palette.warmIvory,
    });
    expect(flatStyle(screen.getByTestId('account-suspended-card'))).toMatchObject({
      backgroundColor: Palette.surface,
      borderColor: Palette.border,
    });
    expect(flatStyle(screen.getByTestId('account-suspended-icon-circle'))).toMatchObject({
      backgroundColor: '#FBEAEA',
    });
    expect(flatStyle(screen.getByTestId('icon-lock-closed-outline'))).toMatchObject({
      color: Palette.error,
    });
    expect(flatStyle(screen.getByText('Account Suspended'))).toMatchObject({
      color: Palette.charcoal,
    });
    expect(
      flatStyle(
        screen.getByText(
          'Your ArtisanConnect account is not active right now. Account features and checkout are unavailable until an administrator reactivates your account.'
        )
      )
    ).toMatchObject({
      color: Palette.textSecondary,
    });
    expect(
      flatStyle(screen.getByText('If you think this is a mistake, contact ArtisanConnect support.'))
    ).toMatchObject({
      color: Palette.textSecondary,
    });
  });

  it('applies dark-mode semantic colors across screen, card, icon circle, icon, and text', async () => {
    setTheme('dark');
    await render(<AccountSuspendedScreen />);

    expect(flatStyle(screen.getByTestId('account-suspended-screen'))).toMatchObject({
      backgroundColor: Colors.dark.background,
    });
    expect(flatStyle(screen.getByTestId('account-suspended-card'))).toMatchObject({
      backgroundColor: Colors.dark.backgroundElement,
      borderColor: Colors.dark.border,
    });
    expect(flatStyle(screen.getByTestId('account-suspended-icon-circle'))).toMatchObject({
      backgroundColor: Colors.dark.backgroundSelected,
    });
    expect(flatStyle(screen.getByTestId('icon-lock-closed-outline'))).toMatchObject({
      color: Colors.dark.error,
    });
    expect(flatStyle(screen.getByText('Account Suspended'))).toMatchObject({
      color: Colors.dark.text,
    });
    expect(
      flatStyle(
        screen.getByText(
          'Your ArtisanConnect account is not active right now. Account features and checkout are unavailable until an administrator reactivates your account.'
        )
      )
    ).toMatchObject({
      color: Colors.dark.textSecondary,
    });
    expect(
      flatStyle(screen.getByText('If you think this is a mistake, contact ArtisanConnect support.'))
    ).toMatchObject({
      color: Colors.dark.textSecondary,
    });
  });

  it('updates live during Light -> Dark -> Light rerender without remounting', async () => {
    setTheme('light');
    const view = await render(<AccountSuspendedScreen />);

    expect(flatStyle(screen.getByTestId('account-suspended-screen')).backgroundColor).toBe(
      Palette.warmIvory
    );
    expect(flatStyle(screen.getByTestId('account-suspended-icon-circle')).backgroundColor).toBe(
      '#FBEAEA'
    );

    setTheme('dark');
    await view.rerender(<AccountSuspendedScreen />);

    expect(flatStyle(screen.getByTestId('account-suspended-screen')).backgroundColor).toBe(
      Colors.dark.background
    );
    expect(flatStyle(screen.getByTestId('account-suspended-card'))).toMatchObject({
      backgroundColor: Colors.dark.backgroundElement,
      borderColor: Colors.dark.border,
    });
    expect(flatStyle(screen.getByTestId('account-suspended-icon-circle')).backgroundColor).toBe(
      Colors.dark.backgroundSelected
    );
    expect(flatStyle(screen.getByText('Account Suspended')).color).toBe(Colors.dark.text);

    setTheme('light');
    await view.rerender(<AccountSuspendedScreen />);

    expect(flatStyle(screen.getByTestId('account-suspended-screen')).backgroundColor).toBe(
      Palette.warmIvory
    );
    expect(flatStyle(screen.getByTestId('account-suspended-card'))).toMatchObject({
      backgroundColor: Palette.surface,
      borderColor: Palette.border,
    });
    expect(flatStyle(screen.getByTestId('account-suspended-icon-circle')).backgroundColor).toBe(
      '#FBEAEA'
    );
    expect(flatStyle(screen.getByText('Account Suspended')).color).toBe(Palette.charcoal);
  });

  it('preserves retryIdentityVerification callback and checking guard', async () => {
    let resolveRetry!: () => void;
    mockRetryIdentityVerification.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveRetry = resolve;
        })
    );

    await render(<AccountSuspendedScreen />);

    const checkButton = screen.getByLabelText('Check account status again');
    await act(async () => {
      fireEvent.press(checkButton);
    });

    expect(mockRetryIdentityVerification).toHaveBeenCalledTimes(1);
    expect(checkButton.props.accessibilityState).toMatchObject({
      disabled: true,
      busy: true,
    });

    await act(async () => {
      fireEvent.press(checkButton);
    });
    expect(mockRetryIdentityVerification).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveRetry();
    });

    await waitFor(() => {
      expect(checkButton.props.accessibilityState).toMatchObject({
        disabled: false,
        busy: false,
      });
    });
  });

  it('preserves signOut callback and signingOut guard', async () => {
    let resolveSignOut!: () => void;
    mockSignOut.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveSignOut = resolve;
        })
    );

    await render(<AccountSuspendedScreen />);

    const signOutButton = screen.getByLabelText('Sign out and browse as a guest');
    await act(async () => {
      fireEvent.press(signOutButton);
    });

    expect(mockSignOut).toHaveBeenCalledTimes(1);
    expect(signOutButton.props.accessibilityState).toMatchObject({
      disabled: true,
      busy: true,
    });

    await act(async () => {
      fireEvent.press(signOutButton);
    });
    expect(mockSignOut).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveSignOut();
    });

    await waitFor(() => {
      expect(signOutButton.props.accessibilityState).toMatchObject({
        disabled: false,
        busy: false,
      });
    });
  });
});
