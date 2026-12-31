/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert, StyleSheet } from 'react-native';
import React from 'react';

import EditArtisanProductScreen from '@/app/artisan/products/[id]/edit';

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
  useLocalSearchParams: jest.fn(() => ({ id: '12345678-1234-1234-1234-123456789012' })),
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

jest.mock('@/components/artisan/ProductImagesManager', () => ({
  ProductImagesManager: ({ images }: any) => {
    const React = require('react');
    return React.createElement('Text', { testID: 'product-images-manager' }, `Images: ${images?.length ?? 0}`);
  },
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/context/ThemeContext', () => ({
  useThemeContext: jest.fn(),
  useThemeColors: jest.fn(),
}));

jest.mock('@/services/artisanProductsApi', () => ({
  ...jest.requireActual('@/services/artisanProductsApi'),
  getArtisanProduct: jest.fn(),
  updateArtisanProduct: jest.fn(),
  submitArtisanProduct: jest.fn(),
}));

jest.mock('@/services/categoriesApi', () => ({
  listPublicCategories: jest.fn().mockResolvedValue({
    categories: [{ id: '11111111-1111-1111-1111-111111111111', name: 'Baskets', slug: 'baskets', is_active: true, description: null }],
    pagination: { page: 1, limit: 50, total: 1, total_pages: 1 },
  }),
}));

import { useAuth } from '@/context/AuthContext';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';
import { getArtisanProduct, updateArtisanProduct, submitArtisanProduct } from '@/services/artisanProductsApi';
import { listPublicCategories } from '@/services/categoriesApi';
import { ApiError, ApiNetworkError } from '@/lib/api';
import { router, useLocalSearchParams } from 'expo-router';

const mockedUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockedUseThemeContext = useThemeContext as jest.MockedFunction<typeof useThemeContext>;
const mockedUseThemeColors = useThemeColors as jest.MockedFunction<typeof useThemeColors>;
const mockedGetProduct = getArtisanProduct as jest.MockedFunction<typeof getArtisanProduct>;
const mockedUpdate = updateArtisanProduct as jest.MockedFunction<typeof updateArtisanProduct>;
const mockedSubmit = submitArtisanProduct as jest.MockedFunction<typeof submitArtisanProduct>;
const mockedCategories = listPublicCategories as jest.MockedFunction<typeof listPublicCategories>;
const mockedParams = useLocalSearchParams as jest.MockedFunction<any>;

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
  id: '12345678-1234-1234-1234-123456789012',
  artisan_profile_id: 'profile-1',
  category_id: '11111111-1111-1111-1111-111111111111',
  name: 'Woven Basket',
  description: 'A basket',
  base_price_etb: 100,
  status: 'draft' as const,
  category: { id: '11111111-1111-1111-1111-111111111111', name: 'Baskets', slug: 'baskets' },
  images: [{ id: 'img-1', image_url: 'https://example.com/p.png', is_primary: true, display_order: 0, created_at: '2026-01-01T00:00:00.000Z' }],
  default_variant: { id: 'var-1', title: 'Default', price_etb: 100, stock_quantity: 5, is_available: true },
  rejection_reason: null,
  published_at: null,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
  materials: [],
  specifications: [],
  craftsmanship: null,
  origin_region: 'Addis Ababa',
  is_handmade: true,
};

const rejectedProduct = { ...sampleProduct, status: 'rejected' as const, rejection_reason: 'Bad photo' };
const publishedProduct = { ...sampleProduct, status: 'published' as const };

function setEligibleAuth() {
  mockedUseAuth.mockReturnValue({
    isAuthenticated: true,
    user: baseUser,
    artisanProfile: baseProfile,
    accessToken: 'test-token',
  } as any);
}

function setRestrictedAuth() {
  mockedUseAuth.mockReturnValue({
    isAuthenticated: true,
    user: { ...baseUser, role: 'customer' },
    artisanProfile: null,
    accessToken: 'test-token',
  } as any);
}

beforeEach(() => {
  jest.resetAllMocks();
  setEligibleAuth();
  setTheme(lightColors, 'light');
  mockedParams.mockReturnValue({ id: '12345678-1234-1234-1234-123456789012' });
  mockedGetProduct.mockResolvedValue({ ...sampleProduct } as any);
  mockedCategories.mockResolvedValue({
    categories: [{ id: '11111111-1111-1111-1111-111111111111', name: 'Baskets', slug: 'baskets', is_active: true, description: null }],
    pagination: { page: 1, limit: 50, total: 1, total_pages: 1 },
  } as any);
  mockedUpdate.mockResolvedValue({ ...sampleProduct, name: 'Updated Basket' } as any);
  mockedSubmit.mockResolvedValue({ ...sampleProduct, status: 'pending' } as any);
  (router.canGoBack as jest.Mock).mockReturnValue(false);
});

afterEach(() => {
  cleanup();
});

describe('EditArtisanProductScreen', () => {
  it('renders in light theme', async () => {
    await render(<EditArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Edit Product')).toBeTruthy());
    const flattened = StyleSheet.flatten(screen.getByTestId('artisan-product-edit-screen').props.style);
    expect(flattened.backgroundColor).toBe(lightColors.background);
  });

  it('renders in dark theme', async () => {
    setTheme(darkColors, 'dark');
    await render(<EditArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Edit Product')).toBeTruthy());
    const flattened = StyleSheet.flatten(screen.getByTestId('artisan-product-edit-screen').props.style);
    expect(flattened.backgroundColor).toBe(darkColors.background);
  });

  it('redirects when unauthenticated', async () => {
    mockedUseAuth.mockReturnValue({ isAuthenticated: false, user: null, artisanProfile: null, accessToken: null } as any);
    await render(<EditArtisanProductScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'));
  });

  it('shows restricted access', async () => {
    setRestrictedAuth();
    await render(<EditArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Approved Artisan Access Required')).toBeTruthy());
  });

  it('shows loading state', async () => {
    mockedGetProduct.mockReturnValue(new Promise(() => {}) as any);
    await render(<EditArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Loading product details...')).toBeTruthy());
  });

  it('shows load error and retries', async () => {
    mockedGetProduct.mockRejectedValueOnce(new ApiNetworkError('network'));
    await render(<EditArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Could Not Load Product')).toBeTruthy());
    mockedGetProduct.mockResolvedValue({ ...sampleProduct } as any);
    fireEvent.press(screen.getByText('Retry'));
    await waitFor(() => expect(screen.getByText('Save Changes')).toBeTruthy());
  });

  it('shows not-found product', async () => {
    mockedGetProduct.mockRejectedValueOnce(new ApiError(404, 'NOT_FOUND', 'not found'));
    await render(<EditArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('This product was not found in your shop.')).toBeTruthy());
  });

  it('shows invalid product id', async () => {
    mockedParams.mockReturnValue({ id: 'not-a-uuid' });
    await render(<EditArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Invalid product identifier.')).toBeTruthy());
  });

  it('shows non-editable status for published product', async () => {
    mockedGetProduct.mockResolvedValue({ ...publishedProduct } as any);
    await render(<EditArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Published products cannot be edited directly.')).toBeTruthy());
  });

  it('renders product and form', async () => {
    await render(<EditArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Save Changes')).toBeTruthy());
    expect(screen.getByText('Current Status')).toBeTruthy();
    expect(screen.getByDisplayValue('Woven Basket')).toBeTruthy();
    expect(screen.getByText('Images: 1')).toBeTruthy();
  });

  it('saves with no changes', async () => {
    await render(<EditArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Save Changes')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Save Changes'));
    await waitFor(() => expect(screen.getByText('No changes to save.')).toBeTruthy());
  });

  it('saves successfully', async () => {
    await render(<EditArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Save Changes')).toBeTruthy());
    fireEvent.changeText(screen.getByLabelText('Product Name *'), 'Updated Basket');
    await waitFor(() => expect(screen.getByDisplayValue('Updated Basket')).toBeTruthy());
    fireEvent.press(screen.getByText('Save Changes'));
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalled());
  });

  it('shows save failure', async () => {
    mockedUpdate.mockRejectedValueOnce(new ApiError(400, 'BAD', 'save failed'));
    await render(<EditArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Save Changes')).toBeTruthy());
    fireEvent.changeText(screen.getByLabelText('Product Name *'), 'Updated Basket');
    await waitFor(() => expect(screen.getByDisplayValue('Updated Basket')).toBeTruthy());
    fireEvent.press(screen.getByText('Save Changes'));
    await waitFor(() => expect(screen.getByText('save failed')).toBeTruthy());
  });

  it('resubmits rejected product successfully', async () => {
    mockedGetProduct.mockResolvedValue({ ...rejectedProduct } as any);
    await render(<EditArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Save & Resubmit for Review')).toBeTruthy());
    fireEvent.press(screen.getByText('Save & Resubmit for Review'));
    await waitFor(() => expect(mockedSubmit).toHaveBeenCalled());
  });

  it('shows resubmit failure', async () => {
    mockedGetProduct.mockResolvedValue({ ...rejectedProduct } as any);
    mockedSubmit.mockRejectedValueOnce(new ApiError(400, 'BAD', 'resubmit failed'));
    await render(<EditArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Save & Resubmit for Review')).toBeTruthy());
    fireEvent.press(screen.getByText('Save & Resubmit for Review'));
    await waitFor(() => expect(screen.getByText('resubmit failed')).toBeTruthy());
  });

  it('shows rejection reason', async () => {
    mockedGetProduct.mockResolvedValue({ ...rejectedProduct } as any);
    await render(<EditArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Rejection Reason')).toBeTruthy());
    expect(screen.getByText('Bad photo')).toBeTruthy();
  });

  it('handles back navigation', async () => {
    (router.canGoBack as jest.Mock).mockReturnValue(false);
    await render(<EditArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Edit Product')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Back to shop management'));
    expect(router.replace).toHaveBeenCalledWith('/artisan/products');
  });

  it('handles fallback navigation on restricted back', async () => {
    setRestrictedAuth();
    await render(<EditArtisanProductScreen />);
    await waitFor(() => expect(screen.getByText('Approved Artisan Access Required')).toBeTruthy());
    fireEvent.press(screen.getByText('Return to Profile'));
    expect(router.replace).toHaveBeenCalledWith('/profile');
  });
});
