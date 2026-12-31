/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, render, waitFor } from '@testing-library/react-native';
import React from 'react';

const mockThemeProviderProps: any[] = [];
const mockStatusBarProps: any[] = [];
const mockProtectedScreens: Array<{ guard: boolean; screenNames: string[] }> = [];
const mockUseThemeContext = jest.fn();

jest.mock('expo-font', () => ({
  useFonts: jest.fn(() => [true, null]),
}));

jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(),
  hideAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('expo-status-bar', () => ({
  StatusBar: (props: any) => {
    mockStatusBarProps.push(props);
    return null;
  },
}));

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }: any) => children,
}));

jest.mock('expo-router', () => {
  const React = require('react');
  const Stack: any = ({ children }: any) => children;
  Stack.Screen = () => null;
  Stack.Protected = ({ guard, children }: any) => {
    const collectScreenNames = (nodes: any): string[] => {
      const names: string[] = [];
      React.Children.forEach(nodes, (child: any) => {
        if (!child || !child.props) return;
        if (child.type === Stack.Screen && typeof child.props.name === 'string') {
          names.push(child.props.name);
        }
      });
      return names;
    };
    mockProtectedScreens.push({
      guard: Boolean(guard),
      screenNames: collectScreenNames(children),
    });
    return guard ? children : null;
  };

  const fonts = {
    regular: { fontFamily: 'System', fontWeight: '400' },
    medium: { fontFamily: 'System', fontWeight: '500' },
    bold: { fontFamily: 'System', fontWeight: '600' },
    heavy: { fontFamily: 'System', fontWeight: '700' },
  };

  return {
    DefaultTheme: {
      dark: false,
      colors: {
        primary: 'rgb(0, 122, 255)',
        background: 'rgb(242, 242, 242)',
        card: 'rgb(255, 255, 255)',
        text: 'rgb(28, 28, 30)',
        border: 'rgb(216, 216, 216)',
        notification: 'rgb(255, 59, 48)',
      },
      fonts,
    },
    DarkTheme: {
      dark: true,
      colors: {
        primary: 'rgb(10, 132, 255)',
        background: 'rgb(1, 1, 1)',
        card: 'rgb(18, 18, 18)',
        text: 'rgb(229, 229, 231)',
        border: 'rgb(39, 39, 41)',
        notification: 'rgb(255, 69, 58)',
      },
      fonts,
    },
    Stack,
    ThemeProvider: ({ value, children }: any) => {
      mockThemeProviderProps.push(value);
      return children;
    },
    router: { replace: jest.fn(), push: jest.fn(), back: jest.fn() },
    useGlobalSearchParams: jest.fn(() => ({})),
    usePathname: jest.fn(() => '/'),
  };
});

jest.mock('@/components/SplashScreenController', () => ({
  SplashScreenController: () => null,
}));

jest.mock('@/components/FirstLaunchIntroOverlay', () => ({
  FirstLaunchIntroOverlay: () => null,
}));

jest.mock('@/components/SessionResetBridge', () => ({
  SessionResetBridge: () => null,
}));

jest.mock('@/components/auth/IdentityUnavailableScreen', () => ({
  IdentityUnavailableScreen: () => null,
}));

jest.mock('@/context/AuthContext', () => ({
  AuthProvider: ({ children }: any) => children,
  useAuth: jest.fn(() => ({
    isBootstrapping: true,
    phase: 'bootstrapping',
    hasCompletedOnboarding: true,
    isAuthenticated: false,
    user: null,
    artisanProfile: null,
  })),
}));

jest.mock('@/context/ThemeContext', () => ({
  ThemeProvider: ({ children }: any) => children,
  useThemeContext: () => mockUseThemeContext(),
  useThemeColors: () => {
    const { Colors: ThemeColors } = require('@/constants/theme');
    return mockUseThemeContext()?.resolvedTheme === 'dark' ? ThemeColors.dark : ThemeColors.light;
  },
}));

jest.mock('@/context/CartContext', () => ({
  CartProvider: ({ children }: any) => children,
}));

jest.mock('@/context/FavoritesContext', () => ({
  FavoritesProvider: ({ children }: any) => children,
}));

jest.mock('@/context/NotificationsContext', () => ({
  NotificationsProvider: ({ children }: any) => children,
}));

jest.mock('@/context/PushNotificationProvider', () => ({
  PushNotificationProvider: ({ children }: any) => children,
}));

import { DarkTheme as mockDarkTheme, DefaultTheme as mockDefaultTheme } from 'expo-router';
import RootLayout from '@/app/_layout';
import { Colors } from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';

const mockedUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;

beforeEach(() => {
  mockThemeProviderProps.length = 0;
  mockStatusBarProps.length = 0;
  mockProtectedScreens.length = 0;
  mockedUseAuth.mockReturnValue({
    isBootstrapping: true,
    phase: 'bootstrapping',
    hasCompletedOnboarding: true,
    isAuthenticated: false,
    user: null,
    artisanProfile: null,
  } as any);
  mockUseThemeContext.mockReturnValue({
    preference: 'light',
    resolvedTheme: 'light',
    isThemeReady: true,
    setPreference: jest.fn(),
  });
});

afterEach(() => {
  cleanup();
});

describe('RootLayout theme wiring', () => {
  it('passes LightNavTheme and StatusBar style="dark" in light mode', async () => {
    await render(<RootLayout />);

    await waitFor(() => {
      expect(mockThemeProviderProps.length).toBeGreaterThan(0);
      expect(mockStatusBarProps.length).toBeGreaterThan(0);
    });

    const navTheme = mockThemeProviderProps[mockThemeProviderProps.length - 1];
    const statusBar = mockStatusBarProps[mockStatusBarProps.length - 1];

    expect(navTheme.dark).toBe(false);
    expect(navTheme.colors).toEqual({
      primary: Colors.light.accent,
      background: Colors.light.background,
      card: Colors.light.backgroundElement,
      text: Colors.light.text,
      border: Colors.light.border,
      notification: mockDefaultTheme.colors.notification,
    });
    expect(navTheme.fonts).toBe(mockDefaultTheme.fonts);
    expect(statusBar.style).toBe('dark');
  });

  it('passes DarkNavTheme and StatusBar style="light" in dark mode', async () => {
    mockUseThemeContext.mockReturnValue({
      preference: 'dark',
      resolvedTheme: 'dark',
      isThemeReady: true,
      setPreference: jest.fn(),
    });

    await render(<RootLayout />);

    await waitFor(() => {
      expect(mockThemeProviderProps.length).toBeGreaterThan(0);
      expect(mockStatusBarProps.length).toBeGreaterThan(0);
    });

    const navTheme = mockThemeProviderProps[mockThemeProviderProps.length - 1];
    const statusBar = mockStatusBarProps[mockStatusBarProps.length - 1];

    expect(navTheme.dark).toBe(true);
    expect(navTheme.colors).toEqual({
      primary: Colors.dark.accent,
      background: Colors.dark.background,
      card: Colors.dark.backgroundElement,
      text: Colors.dark.text,
      border: Colors.dark.border,
      notification: mockDarkTheme.colors.notification,
    });
    expect(navTheme.fonts).toBe(mockDarkTheme.fonts);
    expect(statusBar.style).toBe('light');
  });

  it('updates navigation theme and StatusBar when resolvedTheme changes', async () => {
    const rendered = await render(<RootLayout />);

    await waitFor(() => {
      expect(mockStatusBarProps[mockStatusBarProps.length - 1]?.style).toBe('dark');
    });
    expect(mockThemeProviderProps[mockThemeProviderProps.length - 1].dark).toBe(false);

    mockUseThemeContext.mockReturnValue({
      preference: 'dark',
      resolvedTheme: 'dark',
      isThemeReady: true,
      setPreference: jest.fn(),
    });

    await rendered.rerender(<RootLayout />);

    await waitFor(() => {
      expect(mockStatusBarProps[mockStatusBarProps.length - 1]?.style).toBe('light');
    });

    const latestNavTheme = mockThemeProviderProps[mockThemeProviderProps.length - 1];
    expect(latestNavTheme.dark).toBe(true);
    expect(latestNavTheme.colors.background).toBe(Colors.dark.background);
    expect(latestNavTheme.colors.card).toBe(Colors.dark.backgroundElement);
    expect(latestNavTheme.colors.text).toBe(Colors.dark.text);
    expect(latestNavTheme.colors.border).toBe(Colors.dark.border);
    expect(latestNavTheme.colors.notification).toBe(mockDarkTheme.colors.notification);
    expect(latestNavTheme.fonts).toBe(mockDarkTheme.fonts);
  });
});

describe('RootLayout protected route guards', () => {
  it('registers artisan-shop/[id] once inside mainRoutesAvailable when onboarding is complete', async () => {
    mockedUseAuth.mockReturnValue({
      isBootstrapping: false,
      phase: 'authenticated',
      hasCompletedOnboarding: true,
      isAuthenticated: true,
      user: { id: 'user-1', role: 'customer' },
      artisanProfile: null,
    } as any);

    await render(<RootLayout />);

    await waitFor(() => {
      expect(mockProtectedScreens.length).toBeGreaterThan(0);
    });

    const mainGroups = mockProtectedScreens.filter((g) =>
      g.screenNames.includes('artisan-shop/[id]')
    );
    expect(mainGroups).toHaveLength(1);
    expect(mainGroups[0].guard).toBe(true);
    expect(mainGroups[0].screenNames).toEqual(
      expect.arrayContaining(['(tabs)', 'product/[id]', 'artisan-shop/[id]', 'cart', 'notifications'])
    );
    expect(
      mainGroups[0].screenNames.filter((name) => name === 'artisan-shop/[id]')
    ).toHaveLength(1);
  });

  it('guards artisan-shop/[id] from users who have not completed onboarding', async () => {
    mockedUseAuth.mockReturnValue({
      isBootstrapping: false,
      phase: 'unauthenticated',
      hasCompletedOnboarding: false,
      isAuthenticated: false,
      user: null,
      artisanProfile: null,
    } as any);

    await render(<RootLayout />);

    await waitFor(() => {
      expect(mockProtectedScreens.length).toBeGreaterThan(0);
    });

    const mainGroup = mockProtectedScreens.find((g) =>
      g.screenNames.includes('artisan-shop/[id]')
    );
    expect(mainGroup).toBeDefined();
    expect(mainGroup?.guard).toBe(false);
  });

  it('guards artisan-shop/[id] from suspended accounts', async () => {
    mockedUseAuth.mockReturnValue({
      isBootstrapping: false,
      phase: 'suspended',
      hasCompletedOnboarding: true,
      isAuthenticated: true,
      user: { id: 'user-1', role: 'customer' },
      artisanProfile: null,
    } as any);

    await render(<RootLayout />);

    await waitFor(() => {
      expect(mockProtectedScreens.length).toBeGreaterThan(0);
    });

    const mainGroup = mockProtectedScreens.find((g) =>
      g.screenNames.includes('artisan-shop/[id]')
    );
    expect(mainGroup).toBeDefined();
    expect(mainGroup?.guard).toBe(false);
  });
});
