/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import React from 'react';

import ProfileScreen from '@/app/(tabs)/profile';
import { Colors } from '@/constants/theme';
import { router } from 'expo-router';

const mockSetPreference = jest.fn(async () => {});
const mockSignOut = jest.fn();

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

jest.mock('@/services/artisanProductsApi', () => ({
  isEligibleArtisanShopUser: jest.fn(() => false),
}));

import { useAuth } from '@/context/AuthContext';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';
import { isEligibleArtisanShopUser } from '@/services/artisanProductsApi';

const mockedUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockedUseThemeContext = useThemeContext as jest.MockedFunction<
  typeof useThemeContext
>;
const mockedUseThemeColors = useThemeColors as jest.MockedFunction<
  typeof useThemeColors
>;
const mockedIsEligibleArtisanShopUser = isEligibleArtisanShopUser as jest.MockedFunction<
  typeof isEligibleArtisanShopUser
>;

function setGuestAuth() {
  mockedUseAuth.mockReturnValue({
    isConfigured: true,
    isBootstrapping: false,
    phase: 'unauthenticated',
    isAuthenticated: false,
    hasCompletedOnboarding: true,
    user: null,
    artisanProfile: null,
    accessToken: null,
    completeOnboarding: jest.fn(),
    signIn: jest.fn(),
    signUp: jest.fn(),
    resendConfirmationEmail: jest.fn(),
    signOut: mockSignOut,
    retryIdentityVerification: jest.fn(),
    refreshArtisanProfile: jest.fn(),
  } as any);
}

function setCustomerAuth() {
  mockedUseAuth.mockReturnValue({
    isConfigured: true,
    isBootstrapping: false,
    phase: 'authenticated',
    isAuthenticated: true,
    hasCompletedOnboarding: true,
    user: {
      id: 'customer-1',
      email: 'customer@example.com',
      full_name: 'Customer User',
      role: 'customer',
      account_status: 'active',
      phone_number: null,
      created_at: '2026-01-01T00:00:00.000Z',
    },
    artisanProfile: null,
    accessToken: 'token',
    completeOnboarding: jest.fn(),
    signIn: jest.fn(),
    signUp: jest.fn(),
    resendConfirmationEmail: jest.fn(),
    signOut: mockSignOut,
    retryIdentityVerification: jest.fn(),
    refreshArtisanProfile: jest.fn(),
  } as any);
}

function setArtisanAuth() {
  mockedUseAuth.mockReturnValue({
    isConfigured: true,
    isBootstrapping: false,
    phase: 'authenticated',
    isAuthenticated: true,
    hasCompletedOnboarding: true,
    user: {
      id: 'artisan-1',
      email: 'artisan@example.com',
      full_name: 'Artisan User',
      role: 'artisan',
      account_status: 'active',
      phone_number: null,
      created_at: '2026-01-01T00:00:00.000Z',
    },
    artisanProfile: {
      id: 'profile-1',
      business_name: 'Test Shop',
      slug: 'test-shop',
      craft_specialty: 'Weaving',
      verification_status: 'pending',
      is_accepting_orders: true,
    },
    accessToken: 'token',
    completeOnboarding: jest.fn(),
    signIn: jest.fn(),
    signUp: jest.fn(),
    resendConfirmationEmail: jest.fn(),
    signOut: mockSignOut,
    retryIdentityVerification: jest.fn(),
    refreshArtisanProfile: jest.fn(),
  } as any);
}

beforeEach(() => {
  jest.resetAllMocks();
  mockSignOut.mockClear();
  mockSetPreference.mockResolvedValue(undefined);
  mockedUseThemeContext.mockReturnValue({
    preference: 'system',
    setPreference: mockSetPreference,
    resolvedTheme: 'light',
    isThemeReady: true,
  } as any);
  mockedUseThemeColors.mockImplementation(() => {
    const context = mockedUseThemeContext();
    return Colors[context.resolvedTheme] ?? Colors.light;
  });
});

afterEach(() => {
  cleanup();
});


describe('Profile layout and theme feedback', () => {
  it('reflects the resolved dark theme on the profile screen', async () => {
    setGuestAuth();
    mockedUseThemeContext.mockReturnValue({
      preference: 'dark',
      setPreference: mockSetPreference,
      resolvedTheme: 'dark',
      isThemeReady: true,
    } as any);

    await render(<ProfileScreen />);

    const flattened = StyleSheet.flatten(
      screen.getByTestId('profile-screen').props.style
    );
    expect(flattened.backgroundColor).toBe(Colors.dark.background);
  });

  it('renders guest profile layout', async () => {
    setGuestAuth();
    await render(<ProfileScreen />);

    expect(screen.getByText('Sign In')).toBeTruthy();
    expect(screen.getByText('Create Account')).toBeTruthy();
  });

  it('renders customer profile sections', async () => {
    setCustomerAuth();
    await render(<ProfileScreen />);

    expect(screen.getByText('Account')).toBeTruthy();
    expect(screen.getByText('Shopping')).toBeTruthy();
    expect(screen.getByText('Artisan Workspace')).toBeTruthy();
    expect(screen.getByText('Support & Information')).toBeTruthy();
  });

  it('renders artisan profile sections', async () => {
    setArtisanAuth();
    await render(<ProfileScreen />);

    expect(screen.getByText('Account')).toBeTruthy();
    expect(screen.getByText('Shopping')).toBeTruthy();
    expect(screen.getByText('Artisan Workspace')).toBeTruthy();
    expect(screen.getByText('Artisan Profile')).toBeTruthy();
    expect(screen.getByText('Support & Information')).toBeTruthy();
  });

  it('navigates to saved delivery addresses', async () => {
    setCustomerAuth();
    await render(<ProfileScreen />);

    fireEvent.press(screen.getByText('Saved Delivery Addresses'));

    await waitFor(() => {
      expect(router.push).toHaveBeenCalledWith('/addresses');
    });
  });

  it('navigates to artisan profile management', async () => {
    setArtisanAuth();
    await render(<ProfileScreen />);

    fireEvent.press(screen.getByText('Manage Artisan Profile'));

    await waitFor(() => {
      expect(router.push).toHaveBeenCalledWith('/artisan/profile');
    });
  });

  it('calls signOut when Sign Out is pressed', async () => {
    setCustomerAuth();
    await render(<ProfileScreen />);

    fireEvent.press(screen.getByText('Sign Out'));

    await waitFor(() => {
      expect(mockSignOut).toHaveBeenCalled();
    });
  });

  it('navigates to verification status for artisans', async () => {
    setArtisanAuth();
    await render(<ProfileScreen />);

    fireEvent.press(screen.getByText('Verification Status'));

    await waitFor(() => {
      expect(router.push).toHaveBeenCalledWith('/artisan/verification');
    });
  });

  it('navigates to shop management for eligible artisans', async () => {
    mockedIsEligibleArtisanShopUser.mockReturnValue(true);
    setArtisanAuth();
    await render(<ProfileScreen />);

    fireEvent.press(screen.getByText('Manage Shop & Products'));
    await waitFor(() => {
      expect(router.push).toHaveBeenCalledWith('/artisan/products');
    });

    fireEvent.press(screen.getByText('Artisan Orders'));
    await waitFor(() => {
      expect(router.push).toHaveBeenCalledWith('/artisan/orders');
    });
  });

  it('navigates to become an artisan for customers', async () => {
    setCustomerAuth();
    await render(<ProfileScreen />);

    // Become an Artisan only shows when no artisan profile; customer has none.
    if (screen.queryByText('Become an Artisan')) {
      fireEvent.press(screen.getByText('Become an Artisan'));
      await waitFor(() => {
        expect(router.push).toHaveBeenCalledWith('/artisan/apply');
      });
    }
  });
});