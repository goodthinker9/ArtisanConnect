/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import React from 'react';

import ArtisanProductsScreen from '@/app/artisan/products';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('expo-image', () => ({
  Image: () => null,
}));

jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: jest.fn(() => false),
  },
  useFocusEffect: (cb: any) => {
    const React = require('react');
    React.useEffect(() => cb(), []);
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

jest.mock('@/context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/context/ThemeContext', () => ({
  useThemeContext: jest.fn(),
  useThemeColors: jest.fn(),
}));

jest.mock('@/context/NotificationsContext', () => ({
  useNotifications: jest.fn(() => ({ unreadCount: 0 })),
}));

jest.mock('@/services/artisanApi', () => ({
  ...jest.requireActual('@/services/artisanApi'),
  getArtisanProfile: jest.fn(),
  updateArtisanProfile: jest.fn(),
}));

jest.mock('@/services/artisanProductsApi', () => ({
  ...jest.requireActual('@/services/artisanProductsApi'),
  listArtisanProducts: jest.fn(),
}));

import { useAuth } from '@/context/AuthContext';
import { useNotifications } from '@/context/NotificationsContext';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';
import { getArtisanProfile, updateArtisanProfile } from '@/services/artisanApi';
import { listArtisanProducts } from '@/services/artisanProductsApi';
import { ApiError, ApiNetworkError } from '@/lib/api';
import { router } from 'expo-router';

const mockedUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockedUseNotifications = useNotifications as jest.MockedFunction<typeof useNotifications>;
const mockedUseThemeContext = useThemeContext as jest.MockedFunction<typeof useThemeContext>;
const mockedUseThemeColors = useThemeColors as jest.MockedFunction<typeof useThemeColors>;
const mockedGetProfile = getArtisanProfile as jest.MockedFunction<typeof getArtisanProfile>;
const mockedUpdateProfile = updateArtisanProfile as jest.MockedFunction<typeof updateArtisanProfile>;
const mockedListProducts = listArtisanProducts as jest.MockedFunction<typeof listArtisanProducts>;

const lightColors = {
  background: '#F7F3EA',
  backgroundElement: '#FFFFFF',
  backgroundSelected: '#F3E3DA',
  text: '#292824',
  textSecondary: '#666259',
  accent: '#B85C38',
  secondaryAccent: '#244A3D',
  border: '#E4DDD0',
  error: '#B33A3A',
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
  error: '#E07A7A',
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

const sampleProduct = {
  id: 'prod-1',
  artisan_profile_id: 'profile-1',
  category_id: 'cat-1',
  name: 'Woven Basket',
  description: 'A basket',
  base_price_etb: 100,
  status: 'draft' as const,
  category: { id: 'cat-1', name: 'Baskets', slug: 'baskets' },
  images: [{ id: 'img-1', image_url: 'https://example.com/p.png', is_primary: true }],
  default_variant: {
    id: 'var-1',
    title: 'Default',
    price_etb: 100,
    stock_quantity: 5,
    is_available: true,
  },
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

const sampleProduct2 = {
  ...sampleProduct,
  id: 'prod-2',
  name: 'Clay Pot',
  status: 'published' as const,
};

function setEligibleAuth(refreshImpl?: jest.Mock) {
  mockedUseAuth.mockReturnValue({
    isAuthenticated: true,
    user: baseUser,
    artisanProfile: {
      id: 'profile-1',
      business_name: 'Test Shop',
      slug: 'test-shop',
      craft_specialty: 'Weaving',
      verification_status: 'approved',
      is_accepting_orders: false,
    },
    accessToken: 'test-token',
    refreshArtisanProfile: refreshImpl ?? jest.fn().mockResolvedValue(undefined),
  } as any);
}

function setRestrictedAuth() {
  mockedUseAuth.mockReturnValue({
    isAuthenticated: true,
    user: { ...baseUser, role: 'customer' },
    artisanProfile: null,
    accessToken: 'test-token',
    refreshArtisanProfile: jest.fn(),
  } as any);
}

beforeEach(() => {
  jest.resetAllMocks();
  setEligibleAuth();
  mockedUseNotifications.mockReturnValue({ unreadCount: 0 } as any);
  setTheme(lightColors, 'light');
  mockedGetProfile.mockResolvedValue({ ...baseProfile } as any);
  mockedUpdateProfile.mockResolvedValue({ ...baseProfile, is_accepting_orders: true } as any);
  mockedListProducts.mockResolvedValue({
    products: [sampleProduct],
    pagination: { page: 1, limit: 20, total: 1, total_pages: 1 },
  } as any);
});

afterEach(() => {
  cleanup();
});

describe('ArtisanProductsScreen', () => {
  it('shows notifications button, hides badge at zero, formats 99+, updates live, and navigates', async () => {
    mockedUseNotifications.mockReturnValue({ unreadCount: 0 } as any);
    const view = await render(<ArtisanProductsScreen />);
    await waitFor(() => expect(screen.getByTestId('artisan-products-notifications-button')).toBeTruthy());

    const bell = screen.getByTestId('artisan-products-notifications-button');
    expect(bell.props.accessibilityLabel).toBe('Notifications');
    expect(screen.queryByTestId('artisan-products-notifications-badge')).toBeNull();

    mockedUseNotifications.mockReturnValue({ unreadCount: 4 } as any);
    await view.rerender(<ArtisanProductsScreen />);
    expect(bell.props.accessibilityLabel).toBe('Notifications, 4 unread');
    expect(screen.getByText('4')).toBeTruthy();

    mockedUseNotifications.mockReturnValue({ unreadCount: 120 } as any);
    await view.rerender(<ArtisanProductsScreen />);
    expect(bell.props.accessibilityLabel).toBe('Notifications, 99+ unread');
    expect(screen.getByText('99+')).toBeTruthy();

    fireEvent.press(bell);
    expect(router.push).toHaveBeenCalledWith('/notifications');
  });

  it('styles notifications button and badge with dark theme colors', async () => {
    setTheme(darkColors, 'dark');
    mockedUseNotifications.mockReturnValue({ unreadCount: 2 } as any);
    await render(<ArtisanProductsScreen />);
    await waitFor(() => expect(screen.getByTestId('artisan-products-notifications-button')).toBeTruthy());

    expect(
      StyleSheet.flatten(screen.getByTestId('artisan-products-notifications-button').props.style)
    ).toMatchObject({
      backgroundColor: darkColors.backgroundElement,
      borderColor: darkColors.border,
    });
    expect(
      StyleSheet.flatten(screen.getByTestId('artisan-products-notifications-badge').props.style)
    ).toMatchObject({
      backgroundColor: darkColors.accent,
    });
  });

  it('renders in light theme', async () => {
    await render(<ArtisanProductsScreen />);
    await waitFor(() => expect(screen.getByText('Shop Management')).toBeTruthy());
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    const flattened = StyleSheet.flatten(
      screen.getByTestId('artisan-products-screen').props.style
    );
    expect(flattened.backgroundColor).toBe(lightColors.background);
  });

  it('renders in dark theme', async () => {
    setTheme(darkColors, 'dark');
    await render(<ArtisanProductsScreen />);
    await waitFor(() => expect(screen.getByText('Shop Management')).toBeTruthy());
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    const flattened = StyleSheet.flatten(
      screen.getByTestId('artisan-products-screen').props.style
    );
    expect(flattened.backgroundColor).toBe(darkColors.background);
  });

  it('applies light theme colors to header, cards, badges, variant box, and edit button', async () => {
    setTheme(lightColors, 'light');
    await render(<ArtisanProductsScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());

    expect(StyleSheet.flatten(screen.getByTestId('artisan-products-top-bar').props.style)).toMatchObject({
      backgroundColor: lightColors.background,
      borderBottomColor: lightColors.border,
    });
    expect(StyleSheet.flatten(screen.getByTestId('artisan-shop-card').props.style)).toMatchObject({
      backgroundColor: lightColors.backgroundElement,
      borderColor: lightColors.border,
    });
    expect(StyleSheet.flatten(screen.getByTestId('artisan-approved-badge').props.style)).toMatchObject({
      backgroundColor: lightColors.backgroundSelected,
    });
    expect(StyleSheet.flatten(screen.getByTestId('artisan-deferred-card').props.style)).toMatchObject({
      backgroundColor: lightColors.backgroundSelected,
      borderColor: lightColors.border,
    });
    expect(StyleSheet.flatten(screen.getByTestId('artisan-products-count-pill').props.style)).toMatchObject({
      backgroundColor: lightColors.backgroundSelected,
    });
    expect(StyleSheet.flatten(screen.getByTestId('artisan-product-card-prod-1').props.style)).toMatchObject({
      backgroundColor: lightColors.backgroundElement,
      borderColor: lightColors.border,
    });
    expect(StyleSheet.flatten(screen.getByTestId('artisan-product-variant-box-prod-1').props.style)).toMatchObject({
      backgroundColor: lightColors.backgroundSelected,
      borderColor: lightColors.border,
    });
    expect(StyleSheet.flatten(screen.getByLabelText('Edit Woven Basket').props.style)).toMatchObject({
      backgroundColor: lightColors.backgroundSelected,
      borderColor: lightColors.secondaryAccent,
    });
  });

  it('applies dark theme colors to header, cards, badges, variant box, and edit button', async () => {
    setTheme(darkColors, 'dark');
    await render(<ArtisanProductsScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());

    expect(StyleSheet.flatten(screen.getByTestId('artisan-products-top-bar').props.style)).toMatchObject({
      backgroundColor: darkColors.background,
      borderBottomColor: darkColors.border,
    });
    expect(StyleSheet.flatten(screen.getByTestId('artisan-shop-card').props.style)).toMatchObject({
      backgroundColor: darkColors.backgroundElement,
      borderColor: darkColors.border,
    });
    expect(StyleSheet.flatten(screen.getByTestId('artisan-approved-badge').props.style)).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
    });
    expect(StyleSheet.flatten(screen.getByTestId('artisan-deferred-card').props.style)).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.border,
    });
    expect(StyleSheet.flatten(screen.getByTestId('artisan-products-count-pill').props.style)).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
    });
    expect(StyleSheet.flatten(screen.getByTestId('artisan-product-card-prod-1').props.style)).toMatchObject({
      backgroundColor: darkColors.backgroundElement,
      borderColor: darkColors.border,
    });
    expect(StyleSheet.flatten(screen.getByTestId('artisan-product-variant-box-prod-1').props.style)).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.border,
    });
    expect(StyleSheet.flatten(screen.getByLabelText('Edit Woven Basket').props.style)).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.secondaryAccent,
    });
  });

  it('applies dark theme borderBottomColor to restricted header divider', async () => {
    setTheme(darkColors, 'dark');
    setRestrictedAuth();
    await render(<ArtisanProductsScreen />);
    await waitFor(() =>
      expect(screen.getByTestId('artisan-products-restricted-top-bar')).toBeTruthy()
    );

    expect(
      StyleSheet.flatten(screen.getByTestId('artisan-products-restricted-top-bar').props.style)
    ).toMatchObject({
      backgroundColor: darkColors.background,
      borderBottomColor: darkColors.border,
    });
  });

  it('applies dark theme colors to loading state card', async () => {
    setTheme(darkColors, 'dark');
    mockedListProducts.mockReturnValueOnce(new Promise(() => {}) as any);
    await render(<ArtisanProductsScreen />);
    await waitFor(() => expect(screen.getByText('Loading your shop products...')).toBeTruthy());
    expect(StyleSheet.flatten(screen.getByTestId('artisan-products-state-card').props.style)).toMatchObject({
      backgroundColor: darkColors.backgroundElement,
      borderColor: darkColors.border,
    });
  });

  it('applies dark theme colors to empty state card', async () => {
    setTheme(darkColors, 'dark');
    mockedListProducts.mockResolvedValueOnce({
      products: [],
      pagination: { page: 1, limit: 20, total: 0, total_pages: 0 },
    } as any);
    await render(<ArtisanProductsScreen />);
    await waitFor(() => expect(screen.getByText('No products in your shop yet')).toBeTruthy());
    expect(StyleSheet.flatten(screen.getByTestId('artisan-products-state-card').props.style)).toMatchObject({
      backgroundColor: darkColors.backgroundElement,
      borderColor: darkColors.border,
    });
  });

  it('applies dark theme colors to product load error state card', async () => {
    setTheme(darkColors, 'dark');
    mockedListProducts.mockRejectedValueOnce(new ApiNetworkError('network'));
    await render(<ArtisanProductsScreen />);
    await waitFor(() => expect(screen.getByText('Could Not Load Products')).toBeTruthy());
    expect(StyleSheet.flatten(screen.getByTestId('artisan-products-state-card').props.style)).toMatchObject({
      backgroundColor: darkColors.backgroundElement,
      borderColor: darkColors.border,
    });
    expect(
      StyleSheet.flatten(
        screen.getByText('Could not reach the ArtisanConnect server. Check your connection and try again.').props.style
      )
    ).toMatchObject({ color: darkColors.error });
  });

  it('applies dark theme colors to inline toggle error banner', async () => {
    setTheme(darkColors, 'dark');
    mockedUpdateProfile.mockRejectedValueOnce(new ApiError(400, 'BAD', 'toggle failed'));
    await render(<ArtisanProductsScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    fireEvent(screen.getByLabelText('Accepting orders'), 'valueChange', true);
    await waitFor(() => expect(screen.getByTestId('artisan-toggle-error-banner')).toBeTruthy());

    expect(StyleSheet.flatten(screen.getByTestId('artisan-toggle-error-banner').props.style)).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.error,
    });
    expect(StyleSheet.flatten(screen.getByText('toggle failed').props.style)).toMatchObject({
      color: darkColors.error,
    });
  });

  it('redirects when unauthenticated', async () => {
    mockedUseAuth.mockReturnValue({
      isAuthenticated: false,
      user: null,
      artisanProfile: null,
      accessToken: null,
      refreshArtisanProfile: jest.fn(),
    } as any);
    await render(<ArtisanProductsScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'));
  });

  it('shows restricted access and returns to profile', async () => {
    setRestrictedAuth();
    await render(<ArtisanProductsScreen />);
    await waitFor(() =>
      expect(screen.getByText('Approved Artisan Access Required')).toBeTruthy()
    );
    fireEvent.press(screen.getByText('Return to Profile'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/profile'));
  });

  it('shows loading state', async () => {
    mockedListProducts.mockReturnValue(new Promise(() => {}) as any);
    await render(<ArtisanProductsScreen />);
    await waitFor(() =>
      expect(screen.getByText('Loading your shop products...')).toBeTruthy()
    );
  });

  it('shows empty product state', async () => {
    mockedListProducts.mockResolvedValue({
      products: [],
      pagination: { page: 1, limit: 20, total: 0, total_pages: 0 },
    } as any);
    await render(<ArtisanProductsScreen />);
    await waitFor(() =>
      expect(screen.getByText('No products in your shop yet')).toBeTruthy()
    );
  });

  it('shows product load error and retries', async () => {
    mockedListProducts.mockRejectedValueOnce(new ApiNetworkError('network'));
    await render(<ArtisanProductsScreen />);
    await waitFor(() => expect(screen.getByText('Could Not Load Products')).toBeTruthy());
    mockedListProducts.mockResolvedValue({
      products: [sampleProduct],
      pagination: { page: 1, limit: 20, total: 1, total_pages: 1 },
    } as any);
    fireEvent.press(screen.getByText('Retry'));
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
  });

  it('renders product card and status badge', async () => {
    await render(<ArtisanProductsScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    expect(screen.getByText('Draft')).toBeTruthy();
    expect(screen.getByText('Baskets')).toBeTruthy();
    expect(screen.getByText('View Details')).toBeTruthy();
  });

  it('shows edit button for draft product', async () => {
    await render(<ArtisanProductsScreen />);
    await waitFor(() => expect(screen.getByText('Edit Product')).toBeTruthy());
  });

  it('toggles accepting orders successfully', async () => {
    const refreshArtisanProfile = jest.fn().mockResolvedValue(undefined);
    setEligibleAuth(refreshArtisanProfile);
    mockedUpdateProfile.mockResolvedValue({ ...baseProfile, is_accepting_orders: true } as any);
    await render(<ArtisanProductsScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    fireEvent(screen.getByLabelText('Accepting orders'), 'valueChange', true);
    await waitFor(() =>
      expect(mockedUpdateProfile).toHaveBeenCalledWith('test-token', {
        is_accepting_orders: true,
      })
    );
    expect(refreshArtisanProfile).toHaveBeenCalled();
  });

  it('shows toggle error on failure', async () => {
    mockedUpdateProfile.mockRejectedValueOnce(new ApiError(400, 'BAD', 'toggle failed'));
    await render(<ArtisanProductsScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    fireEvent(screen.getByLabelText('Accepting orders'), 'valueChange', true);
    await waitFor(() => expect(screen.getByText('toggle failed')).toBeTruthy());
  });

  it('loads more products and deduplicates', async () => {
    mockedListProducts
      .mockResolvedValueOnce({
        products: [sampleProduct],
        pagination: { page: 1, limit: 20, total: 2, total_pages: 2 },
      } as any)
      .mockResolvedValueOnce({
        products: [sampleProduct, sampleProduct2],
        pagination: { page: 2, limit: 20, total: 2, total_pages: 2 },
      } as any);
    await render(<ArtisanProductsScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    await waitFor(() => expect(screen.getByText('Load More Products')).toBeTruthy());
    fireEvent.press(screen.getByText('Load More Products'));
    await waitFor(() => expect(screen.getByText('Clay Pot')).toBeTruthy());
    expect(screen.getAllByText('Woven Basket')).toHaveLength(1);
  });

  it('shows load-more error', async () => {
    mockedListProducts
      .mockResolvedValueOnce({
        products: [sampleProduct],
        pagination: { page: 1, limit: 20, total: 2, total_pages: 2 },
      } as any)
      .mockRejectedValueOnce(new ApiNetworkError('network'));
    await render(<ArtisanProductsScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    await waitFor(() => expect(screen.getByText('Load More Products')).toBeTruthy());
    fireEvent.press(screen.getByText('Load More Products'));
    await waitFor(() =>
      expect(screen.getByText(/Could not reach the ArtisanConnect server/)).toBeTruthy()
    );
  });

  it('navigates to product details, edit, new product, and profile', async () => {
    await render(<ArtisanProductsScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('View details for Woven Basket'));
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/artisan/products/[id]',
      params: { id: 'prod-1' },
    });
    fireEvent.press(screen.getByText('Edit Product'));
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/artisan/products/[id]/edit',
      params: { id: 'prod-1' },
    });
    fireEvent.press(screen.getByText('Add Product'));
    expect(router.push).toHaveBeenCalledWith('/artisan/products/new');
    fireEvent.press(screen.getByLabelText('Back to profile'));
    expect(router.replace).toHaveBeenCalledWith('/profile');
  });
});
