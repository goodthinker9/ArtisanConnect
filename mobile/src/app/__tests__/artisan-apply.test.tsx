/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import React from 'react';

import ArtisanApplyScreen from '@/app/artisan/apply';

jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    navigate: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: jest.fn(() => false),
  },
}));

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children, ...props }: any) => {
    const React = require('react');
    return React.createElement('View', props, children);
  },
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/components/home/TibebAccentStrip', () => ({
  TibebAccentStrip: () => null,
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/context/ThemeContext', () => ({
  useThemeContext: jest.fn(),
  useThemeColors: jest.fn(),
}));

import { useAuth } from '@/context/AuthContext';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';
import { router } from 'expo-router';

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
const darkColors = {
  ...lightColors,
  background: '#171512',
  text: '#F4EFE4',
};

function setUnauthenticated() {
  mockedUseAuth.mockReturnValue({
    isAuthenticated: false,
    artisanProfile: null,
  } as any);
}

function setCustomer() {
  mockedUseAuth.mockReturnValue({
    isAuthenticated: true,
    artisanProfile: null,
  } as any);
}

function setArtisan() {
  mockedUseAuth.mockReturnValue({
    isAuthenticated: true,
    artisanProfile: {
      id: 'profile-1',
      business_name: 'Test Shop',
    },
  } as any);
}

beforeEach(() => {
  jest.resetAllMocks();
  mockedUseThemeContext.mockReturnValue({
    preference: 'system',
    setPreference: jest.fn(),
    resolvedTheme: 'light',
    isThemeReady: true,
  } as any);
  mockedUseThemeColors.mockReturnValue(lightColors as any);
});

afterEach(() => {
  cleanup();
});

describe('ArtisanApplyScreen', () => {
  it('redirects unauthenticated users to login', async () => {
    setUnauthenticated();
    render(<ArtisanApplyScreen />);
    await waitFor(() => {
      expect(router.replace).toHaveBeenCalledWith('/login');
    });
  });

  it('renders in light theme', async () => {
    setCustomer();
    render(<ArtisanApplyScreen />);
    await waitFor(() => {
      expect(screen.getByText('Become an Artisan')).toBeTruthy();
    });
    const flattened = StyleSheet.flatten(
      screen.getByTestId('artisan-apply-screen').props.style
    );
    expect(flattened.backgroundColor).toBe(lightColors.background);
  });

  it('renders in dark theme', async () => {
    setCustomer();
    mockedUseThemeColors.mockReturnValue(darkColors as any);
    mockedUseThemeContext.mockReturnValue({
      preference: 'dark',
      setPreference: jest.fn(),
      resolvedTheme: 'dark',
      isThemeReady: true,
    } as any);
    render(<ArtisanApplyScreen />);
    await waitFor(() => {
      expect(screen.getByText('Become an Artisan')).toBeTruthy();
    });
    const flattened = StyleSheet.flatten(
      screen.getByTestId('artisan-apply-screen').props.style
    );
    expect(flattened.backgroundColor).toBe(darkColors.background);
  });

  it('shows expected content', async () => {
    setCustomer();
    render(<ArtisanApplyScreen />);
    await waitFor(() => {
      expect(screen.getByText('Become an Artisan')).toBeTruthy();
    });
    expect(screen.getByText('What to expect')).toBeTruthy();
    expect(screen.getByText('Start Application')).toBeTruthy();
    expect(
      screen.getByText('ArtisanConnect supports Ethiopian weavers, potters, jewelers, and other makers.')
    ).toBeTruthy();
  });

  it('starts application and navigates to profile', async () => {
    setCustomer();
    render(<ArtisanApplyScreen />);
    await waitFor(() => {
      expect(screen.getByText('Start Application')).toBeTruthy();
    });
    fireEvent.press(screen.getByText('Start Application'));
    await waitFor(() => {
      expect(router.push).toHaveBeenCalledWith('/artisan/profile');
    });
  });

  it('shows existing profile actions and navigates', async () => {
    setArtisan();
    render(<ArtisanApplyScreen />);
    await waitFor(() => {
      expect(screen.getByText('You already have an artisan profile.')).toBeTruthy();
    });
    expect(screen.getByText('Edit Artisan Profile')).toBeTruthy();
    expect(screen.getByText('Verification Status')).toBeTruthy();

    fireEvent.press(screen.getByText('Edit Artisan Profile'));
    await waitFor(() => {
      expect(router.push).toHaveBeenCalledWith('/artisan/profile');
    });

    fireEvent.press(screen.getByText('Verification Status'));
    await waitFor(() => {
      expect(router.push).toHaveBeenCalledWith('/artisan/verification');
    });
  });
});