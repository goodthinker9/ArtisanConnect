/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import React from 'react';

import CreateArtisanProductScreen from '@/app/artisan/products/new';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: jest.fn(() => false),
  },
  Href: undefined,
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

jest.mock('@/components/auth/AuthButton', () => ({
  AuthButton: ({ label, onPress, accessibilityLabel }: any) => {
    const React = require('react');
    return React.createElement(
      'Pressable',
      { onPress, accessibilityLabel: accessibilityLabel || label },
      React.createElement('Text', null, label)
    );
  },
}));

jest.mock('@/components/artisan/ArtisanProductForm', () => {
  const React = require('react');
  return {
    ArtisanProductForm: ({ onSubmit, submitting, submitError, submitLabel, initialValues }: any) =>
      React.createElement(
        'View',
        null,
        React.createElement('Text', { testID: 'form-origin' }, `Origin:${initialValues?.originRegion ?? ''}`),
        React.createElement(
          'Pressable',
          {
            accessibilityLabel: submitLabel,
            onPress: () =>
              !submitting &&
              onSubmit({
                category_id: '11111111-1111-1111-1111-111111111111',
                name: 'New Basket',
                description: 'Desc',
                base_price_etb: 100,
                stock_quantity: 1,
                origin_region: initialValues?.originRegion || 'Addis Ababa',
                craftsmanship: null,
                materials: [],
                specifications: [],
                is_handmade: true,
              }),
          },
          React.createElement('Text', null, submitLabel)
        ),
        submitting ? React.createElement('Text', null, 'Submitting...') : null,
        submitError ? React.createElement('Text', null, submitError) : null
      ),
    fetchAllPublicCategories: jest.fn(),
  };
});

jest.mock('@/context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/context/ThemeContext', () => ({
  useThemeContext: jest.fn(),
  useThemeColors: jest.fn(),
}));

jest.mock('@/services/artisanApi', () => ({
  getArtisanProfile: jest.fn(),
}));

jest.mock('@/services/artisanProductsApi', () => ({
  ...jest.requireActual('@/services/artisanProductsApi'),
  createArtisanProduct: jest.fn(),
  isEligibleArtisanShopUser: jest.fn(() => true),
}));

import { useAuth } from '@/context/AuthContext';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';
import { getArtisanProfile } from '@/services/artisanApi';
import { createArtisanProduct, isEligibleArtisanShopUser } from '@/services/artisanProductsApi';
import { fetchAllPublicCategories } from '@/components/artisan/ArtisanProductForm';
import { ApiError, ApiNetworkError } from '@/lib/api';
import { router } from 'expo-router';

const mockedUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockedUseThemeContext = useThemeContext as jest.MockedFunction<typeof useThemeContext>;
const mockedUseThemeColors = useThemeColors as jest.MockedFunction<typeof useThemeColors>;
const mockedGetProfile = getArtisanProfile as jest.MockedFunction<typeof getArtisanProfile>;
const mockedCreate = createArtisanProduct as jest.MockedFunction<typeof createArtisanProduct>;
const mockedIsEligible = isEligibleArtisanShopUser as jest.MockedFunction<typeof isEligibleArtisanShopUser>;
const mockedFetchCategories = fetchAllPublicCategories as jest.MockedFunction<typeof fetchAllPublicCategories>;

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
  backgroundElement: '#24201A',
  backgroundSelected: '#2F2A23',
  text: '#F4EFE4',
  textSecondary: '#C8C0B2',
  accent: '#D47A56',
  secondaryAccent: '#6FA08F',
  border: '#3A342C',
};

function setTheme(colors: any, resolvedTheme: 'light' | 'dark') {
  mockedUseThemeColors.mockReturnValue(colors);
  mockedUseThemeContext.mockReturnValue({
    preference: resolvedTheme,
    setPreference: jest.fn(),
    resolvedTheme,
    isThemeReady: true,
  } as any);
}

const baseUser = {
  id: 'user-1',
  email: 'artisan@example.com',
  full_name: 'Artisan User',
  role: 'artisan',
  account_status: 'active',
  phone_number: null,
  created_at: '2026-01-01T00:00:00.000Z',
};

const baseProfile = {
  id: 'profile-1',
  user_id: 'user-1',
  business_name: 'Test Shop',
  slug: 'test-shop',
  craft_specialty: 'Weaving',
  bio: null,
  region: 'Addis Ababa',
  city: 'Gullele',
  profile_image_bucket: 'bucket',
  profile_image_path: null,
  profile_image_metadata: {},
  verification_status: 'approved' as const,
  is_accepting_orders: false,
  verified_at: '2026-01-01T00:00:00.000Z',
  verified_by: 'admin-1',
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

function setEligibleAuth() {
  mockedUseAuth.mockReturnValue({
    isAuthenticated: true,
    user: baseUser,
    artisanProfile: baseProfile,
    accessToken: 'test-token',
  } as any);
}

beforeEach(() => {
  jest.resetAllMocks();
  setEligibleAuth();
  mockedIsEligible.mockReturnValue(true);
  setTheme(lightColors, 'light');
  mockedFetchCategories.mockResolvedValue([
    { id: '11111111-1111-1111-1111-111111111111', name: 'Baskets', slug: 'baskets', is_active: true, description: null },
  ] as any);
  mockedGetProfile.mockResolvedValue({ ...baseProfile } as any);
  mockedCreate.mockResolvedValue({ id: '22222222-2222-2222-2222-222222222222' } as any);
  (router.canGoBack as jest.Mock).mockReturnValue(false);
});

afterEach(() => {
  cleanup();
});

describe('CreateArtisanProductScreen', () => {
  it('renders in light theme', async () => {
    await render(<CreateArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Create Draft Product')).toBeTruthy());
    const flattened = StyleSheet.flatten(screen.getByTestId('artisan-product-new-screen').props.style);
    expect(flattened.backgroundColor).toBe(lightColors.background);
  });

  it('renders in dark theme', async () => {
    setTheme(darkColors, 'dark');
    await render(<CreateArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Create Draft Product')).toBeTruthy());
    const flattened = StyleSheet.flatten(screen.getByTestId('artisan-product-new-screen').props.style);
    expect(flattened.backgroundColor).toBe(darkColors.background);
  });

  it('redirects when unauthenticated', async () => {
    mockedUseAuth.mockReturnValue({ isAuthenticated: false, user: null, artisanProfile: null, accessToken: null } as any);
    await render(<CreateArtisanProductScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'));
  });

  it('shows restricted access for ineligible user', async () => {
    mockedUseAuth.mockReturnValue({
      isAuthenticated: true,
      user: { ...baseUser, role: 'customer' },
      artisanProfile: null,
      accessToken: 'test-token',
    } as any);
    mockedIsEligible.mockReturnValue(false);
    await render(<CreateArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Approved Artisan Access Required')).toBeTruthy());
  });

  it('shows loading state', async () => {
    mockedFetchCategories.mockReturnValue(new Promise(() => {}) as any);
    await render(<CreateArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Loading categories and shop defaults...')).toBeTruthy());
  });

  it('shows load error and retries', async () => {
    mockedFetchCategories.mockRejectedValueOnce(new ApiError(500, 'ERR', 'boom'));
    await render(<CreateArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Unable to Prepare Form')).toBeTruthy());
    mockedFetchCategories.mockResolvedValue([
      { id: '11111111-1111-1111-1111-111111111111', name: 'Baskets', slug: 'baskets', is_active: true, description: null },
    ] as any);
    fireEvent.press(screen.getByText('Retry'));
    await waitFor(() => expect(screen.getByText('Create Draft Product')).toBeTruthy());
  });

  it('loads categories and artisan profile', async () => {
    await render(<CreateArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Create Draft Product')).toBeTruthy());
    expect(mockedFetchCategories).toHaveBeenCalled();
    expect(mockedGetProfile).toHaveBeenCalledWith('test-token');
  });

  it('shows empty-category guard', async () => {
    mockedFetchCategories.mockResolvedValue([]);
    await render(<CreateArtisanProductScreen />);
    await waitFor(() =>
      expect(screen.getByText('No active categories are available yet. Please try again later.')).toBeTruthy()
    );
  });

  it('passes default origin region from artisan profile', async () => {
    mockedGetProfile.mockResolvedValue({ ...baseProfile, region: 'Oromia' } as any);
    await render(<CreateArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Origin:Oromia')).toBeTruthy());
  });

  it('creates product and navigates to product detail', async () => {
    await render(<CreateArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Create Draft Product')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Create Draft Product'));
    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith({
        pathname: '/artisan/products/[id]',
        params: { id: '22222222-2222-2222-2222-222222222222', created: '1' },
      })
    );
  });

  it('shows product creation failure and error display', async () => {
    mockedCreate.mockRejectedValueOnce(new ApiError(400, 'BAD', 'Could not create product.'));
    await render(<CreateArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Create Draft Product')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Create Draft Product'));
    await waitFor(() => expect(screen.getByText('Could not create product.')).toBeTruthy());
  });

  it('handles back navigation', async () => {
    (router.canGoBack as jest.Mock).mockReturnValue(true);
    await render(<CreateArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Create Draft Product')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Back to shop management'));
    expect(router.back).toHaveBeenCalled();
  });

  it('handles fallback back navigation', async () => {
    (router.canGoBack as jest.Mock).mockReturnValue(false);
    await render(<CreateArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Create Draft Product')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Back to shop management'));
    expect(router.replace).toHaveBeenCalledWith('/artisan/products');
  });

  it('prevents duplicate submit while request is pending', async () => {
    let resolveCreate: any;
    mockedCreate.mockReturnValue(new Promise((resolve) => { resolveCreate = resolve; }) as any);
    await render(<CreateArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Create Draft Product')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Create Draft Product'));
    fireEvent.press(screen.getByLabelText('Create Draft Product'));
    expect(mockedCreate).toHaveBeenCalledTimes(1);
    resolveCreate({ id: '22222222-2222-2222-2222-222222222222' });
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
  });
});
