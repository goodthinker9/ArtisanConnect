import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import { Colors, Palette } from '@/constants/theme';
import OnboardingScreen from '../onboarding';

let mockResolvedTheme: 'light' | 'dark' = 'light';
const mockCompleteOnboarding = jest.fn<Promise<void>, []>();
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
    completeOnboarding: mockCompleteOnboarding,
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

const FEATURES = [
  {
    icon: 'color-palette-outline',
    title: 'Authentic Ethiopian Crafts',
    description: 'Discover handwoven textiles, pottery, jewelry, and more from Ethiopian makers.',
  },
  {
    icon: 'cash-outline',
    title: 'Prices in Ethiopian Birr',
    description: 'Browse clear product details and prices in ETB.',
  },
  {
    icon: 'storefront-outline',
    title: 'Browse Freely, Sign In When Ready',
    description: 'Explore as a guest. Sign in when you want your account or checkout.',
  },
];

describe('OnboardingScreen theme migration', () => {
  beforeEach(() => {
    setTheme('light');
    mockCompleteOnboarding.mockReset();
    mockRouterReplace.mockReset();
    mockCompleteOnboarding.mockResolvedValue(undefined);
  });

  it('preserves exact light-mode colors across all elements and icons', async () => {
    setTheme('light');
    await render(<OnboardingScreen />);

    expect(flatStyle(screen.getByTestId('onboarding-screen'))).toMatchObject({
      backgroundColor: Palette.warmIvory,
    });
    expect(flatStyle(screen.getByTestId('onboarding-hero-card'))).toMatchObject({
      backgroundColor: Palette.surface,
      borderColor: Palette.border,
    });
    expect(flatStyle(screen.getByTestId('onboarding-badge'))).toMatchObject({
      backgroundColor: Palette.terracottaSoft,
    });
    expect(flatStyle(screen.getByText('Made in Ethiopia'))).toMatchObject({
      color: Palette.terracotta,
    });
    expect(
      flatStyle(screen.getByText("Discover Ethiopia's Finest Handmade Crafts"))
    ).toMatchObject({
      color: Palette.charcoal,
    });
    expect(
      flatStyle(
        screen.getByText(
          'ArtisanConnect brings together weavers, potters, and artisans from across Ethiopia in one warm marketplace.'
        )
      )
    ).toMatchObject({
      color: Palette.textSecondary,
    });

    FEATURES.forEach((feature, index) => {
      expect(flatStyle(screen.getByTestId(`onboarding-feature-icon-circle-${index}`))).toMatchObject({
        backgroundColor: Palette.forestGreenSoft,
      });
      expect(flatStyle(screen.getByTestId(`icon-${feature.icon}`))).toMatchObject({
        color: Palette.forestGreen,
      });
      expect(flatStyle(screen.getByText(feature.title))).toMatchObject({
        color: Palette.charcoal,
      });
      expect(flatStyle(screen.getByText(feature.description))).toMatchObject({
        color: Palette.textSecondary,
      });
    });

    expect(
      flatStyle(screen.getByText('You can browse as a guest and sign in later from the Profile tab.'))
    ).toMatchObject({
      color: Palette.textMuted,
    });
  });

  it('applies dark-mode semantic colors across screen, hero card, badge, features, and footnote', async () => {
    setTheme('dark');
    await render(<OnboardingScreen />);

    expect(flatStyle(screen.getByTestId('onboarding-screen'))).toMatchObject({
      backgroundColor: Colors.dark.background,
    });
    expect(flatStyle(screen.getByTestId('onboarding-hero-card'))).toMatchObject({
      backgroundColor: Colors.dark.backgroundElement,
      borderColor: Colors.dark.border,
    });
    expect(flatStyle(screen.getByTestId('onboarding-badge'))).toMatchObject({
      backgroundColor: Colors.dark.backgroundSelected,
    });
    expect(flatStyle(screen.getByText('Made in Ethiopia'))).toMatchObject({
      color: Colors.dark.accent,
    });
    expect(
      flatStyle(screen.getByText("Discover Ethiopia's Finest Handmade Crafts"))
    ).toMatchObject({
      color: Colors.dark.text,
    });
    expect(
      flatStyle(
        screen.getByText(
          'ArtisanConnect brings together weavers, potters, and artisans from across Ethiopia in one warm marketplace.'
        )
      )
    ).toMatchObject({
      color: Colors.dark.textSecondary,
    });

    FEATURES.forEach((feature, index) => {
      expect(flatStyle(screen.getByTestId(`onboarding-feature-icon-circle-${index}`))).toMatchObject({
        backgroundColor: Colors.dark.backgroundSelected,
      });
      expect(flatStyle(screen.getByTestId(`icon-${feature.icon}`))).toMatchObject({
        color: Colors.dark.secondaryAccent,
      });
      expect(flatStyle(screen.getByText(feature.title))).toMatchObject({
        color: Colors.dark.text,
      });
      expect(flatStyle(screen.getByText(feature.description))).toMatchObject({
        color: Colors.dark.textSecondary,
      });
    });

    expect(
      flatStyle(screen.getByText('You can browse as a guest and sign in later from the Profile tab.'))
    ).toMatchObject({
      color: Colors.dark.textSecondary,
    });
  });

  it('updates live during Light -> Dark -> Light rerender without remounting', async () => {
    setTheme('light');
    const view = await render(<OnboardingScreen />);

    expect(flatStyle(screen.getByTestId('onboarding-screen')).backgroundColor).toBe(
      Palette.warmIvory
    );
    expect(flatStyle(screen.getByTestId('onboarding-badge')).backgroundColor).toBe(
      Palette.terracottaSoft
    );

    setTheme('dark');
    await view.rerender(<OnboardingScreen />);

    expect(flatStyle(screen.getByTestId('onboarding-screen')).backgroundColor).toBe(
      Colors.dark.background
    );
    expect(flatStyle(screen.getByTestId('onboarding-hero-card'))).toMatchObject({
      backgroundColor: Colors.dark.backgroundElement,
      borderColor: Colors.dark.border,
    });
    expect(flatStyle(screen.getByTestId('onboarding-badge')).backgroundColor).toBe(
      Colors.dark.backgroundSelected
    );
    expect(flatStyle(screen.getByTestId('icon-color-palette-outline')).color).toBe(
      Colors.dark.secondaryAccent
    );

    setTheme('light');
    await view.rerender(<OnboardingScreen />);

    expect(flatStyle(screen.getByTestId('onboarding-screen')).backgroundColor).toBe(
      Palette.warmIvory
    );
    expect(flatStyle(screen.getByTestId('onboarding-hero-card'))).toMatchObject({
      backgroundColor: Palette.surface,
      borderColor: Palette.border,
    });
    expect(flatStyle(screen.getByTestId('onboarding-badge')).backgroundColor).toBe(
      Palette.terracottaSoft
    );
    expect(flatStyle(screen.getByTestId('icon-color-palette-outline')).color).toBe(
      Palette.forestGreen
    );
  });

  it('handles Get Started CTA, honors finishing guard, and does not navigate to /login', async () => {
    let resolveFinish!: () => void;
    mockCompleteOnboarding.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveFinish = resolve;
        })
    );

    await render(<OnboardingScreen />);

    const getStartedButton = screen.getByLabelText('Get started and browse ArtisanConnect');
    const signInButton = screen.getByLabelText('Sign in to an existing account');

    await act(async () => {
      fireEvent.press(getStartedButton);
    });

    expect(mockCompleteOnboarding).toHaveBeenCalledTimes(1);
    expect(getStartedButton.props.accessibilityState).toMatchObject({
      disabled: true,
      busy: true,
    });
    expect(signInButton.props.accessibilityState).toMatchObject({
      disabled: true,
      busy: false,
    });

    await act(async () => {
      fireEvent.press(getStartedButton);
      fireEvent.press(signInButton);
    });
    expect(mockCompleteOnboarding).toHaveBeenCalledTimes(1);
    expect(mockRouterReplace).not.toHaveBeenCalled();

    await act(async () => {
      resolveFinish();
    });

    await waitFor(() => {
      expect(getStartedButton.props.accessibilityState).toMatchObject({
        disabled: false,
        busy: false,
      });
      expect(signInButton.props.accessibilityState).toMatchObject({
        disabled: false,
        busy: false,
      });
    });
    expect(mockRouterReplace).not.toHaveBeenCalled();
  });

  it('calls completeOnboarding before navigating to /login from Sign In CTA', async () => {
    let resolveFinish!: () => void;
    mockCompleteOnboarding.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveFinish = resolve;
        })
    );

    await render(<OnboardingScreen />);

    const signInButton = screen.getByLabelText('Sign in to an existing account');

    await act(async () => {
      fireEvent.press(signInButton);
    });

    expect(mockCompleteOnboarding).toHaveBeenCalledTimes(1);
    expect(mockRouterReplace).not.toHaveBeenCalled();

    await act(async () => {
      resolveFinish();
    });

    await waitFor(() => {
      expect(mockRouterReplace).toHaveBeenCalledTimes(1);
      expect(mockRouterReplace).toHaveBeenCalledWith('/login');
    });
  });
});
