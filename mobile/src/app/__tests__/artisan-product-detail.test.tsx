/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert, StyleSheet } from 'react-native';
import React from 'react';

import ArtisanProductDetailScreen from '@/app/artisan/products/[id]';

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
  updateArtisanProductStock: jest.fn(),
  submitArtisanProduct: jest.fn(),
  archiveArtisanProduct: jest.fn(),
}));

import { useAuth } from '@/context/AuthContext';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';
import {
  archiveArtisanProduct,
  getArtisanProduct,
  submitArtisanProduct,
  updateArtisanProductStock,
} from '@/services/artisanProductsApi';
import { ApiError, ApiNetworkError } from '@/lib/api';
import { router, useLocalSearchParams } from 'expo-router';

const mockedUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockedUseThemeContext = useThemeContext as jest.MockedFunction<typeof useThemeContext>;
const mockedUseThemeColors = useThemeColors as jest.MockedFunction<typeof useThemeColors>;
const mockedGetProduct = getArtisanProduct as jest.MockedFunction<typeof getArtisanProduct>;
const mockedUpdateStock = updateArtisanProductStock as jest.MockedFunction<typeof updateArtisanProductStock>;
const mockedSubmit = submitArtisanProduct as jest.MockedFunction<typeof submitArtisanProduct>;
const mockedArchive = archiveArtisanProduct as jest.MockedFunction<typeof archiveArtisanProduct>;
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
  category_id: 'cat-1',
  name: 'Woven Basket',
  description: 'A basket',
  base_price_etb: 100,
  status: 'draft' as const,
  category: { id: 'cat-1', name: 'Baskets', slug: 'baskets' },
  images: [{ id: 'img-1', image_url: 'https://example.com/p.png', is_primary: true, display_order: 0, created_at: '2026-01-01T00:00:00.000Z' }],
  default_variant: {
    id: 'var-1',
    title: 'Default',
    price_etb: 100,
    stock_quantity: 5,
    is_available: true,
  },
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

const publishedProduct = { ...sampleProduct, status: 'published' as const, published_at: '2026-01-02T00:00:00.000Z' };
const rejectedProduct = { ...sampleProduct, status: 'rejected' as const, rejection_reason: 'Bad photo' };
const noImagesProduct = { ...sampleProduct, images: [] };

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
  mockedUpdateStock.mockResolvedValue({ product: { ...sampleProduct, default_variant: { ...sampleProduct.default_variant, stock_quantity: 10 } }, stock_quantity: 10 } as any);
  mockedSubmit.mockResolvedValue({ ...sampleProduct, status: 'pending' } as any);
  mockedArchive.mockResolvedValue({ ...publishedProduct, status: 'archived' } as any);
  (router.canGoBack as jest.Mock).mockReturnValue(false);
  jest.spyOn(Alert, 'alert').mockImplementation((title: any, msg: any, buttons: any) => {
    const btn = Array.isArray(buttons) ? buttons.find((b: any) => b.text === 'Archive') : null;
    if (btn?.onPress) btn.onPress();
  });
});

afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
});

describe('ArtisanProductDetailScreen', () => {
  it('renders in light theme', async () => {
    await render(<ArtisanProductDetailScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    const flattened = StyleSheet.flatten(screen.getByTestId('artisan-product-detail-screen').props.style);
    expect(flattened.backgroundColor).toBe(lightColors.background);
  });

  it('renders in dark theme', async () => {
    setTheme(darkColors, 'dark');
    await render(<ArtisanProductDetailScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    const flattened = StyleSheet.flatten(screen.getByTestId('artisan-product-detail-screen').props.style);
    expect(flattened.backgroundColor).toBe(darkColors.background);
  });

  it('redirects when unauthenticated', async () => {
    mockedUseAuth.mockReturnValue({ isAuthenticated: false, user: null, artisanProfile: null, accessToken: null } as any);
    await render(<ArtisanProductDetailScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'));
  });

  it('shows restricted access', async () => {
    setRestrictedAuth();
    await render(<ArtisanProductDetailScreen />);
    await waitFor(() => expect(screen.getByText('Approved Artisan Access Required')).toBeTruthy());
  });

  it('shows loading state', async () => {
    mockedGetProduct.mockReturnValue(new Promise(() => {}) as any);
    await render(<ArtisanProductDetailScreen />);
    await waitFor(() => expect(screen.getByText('Loading product details...')).toBeTruthy());
  });

  it('shows load error and retries', async () => {
    mockedGetProduct.mockRejectedValueOnce(new ApiNetworkError('network'));
    await render(<ArtisanProductDetailScreen />);
    await waitFor(() => expect(screen.getByText('Could Not Load Product')).toBeTruthy());
    mockedGetProduct.mockResolvedValue({ ...sampleProduct } as any);
    fireEvent.press(screen.getByText('Retry'));
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
  });

  it('shows not-found product', async () => {
    mockedGetProduct.mockRejectedValueOnce(new ApiError(404, 'NOT_FOUND', 'not found'));
    await render(<ArtisanProductDetailScreen />);
    await waitFor(() => expect(screen.getByText('This product was not found in your shop.')).toBeTruthy());
  });

  it('shows invalid product id', async () => {
    mockedParams.mockReturnValue({ id: 'not-a-uuid' });
    await render(<ArtisanProductDetailScreen />);
    await waitFor(() => expect(screen.getByText('Invalid product identifier.')).toBeTruthy());
  });

  it('renders product, status, images, and default variant', async () => {
    await render(<ArtisanProductDetailScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    expect(screen.getByText('Draft')).toBeTruthy();
    expect(screen.getByText('Images: 1')).toBeTruthy();
    expect(screen.getByText('Default')).toBeTruthy();
    expect(screen.getByText('In Stock')).toBeTruthy();
  });

  it('shows created draft success banner', async () => {
    mockedParams.mockReturnValue({ id: '12345678-1234-1234-1234-123456789012', created: '1' });
    mockedGetProduct.mockResolvedValue({ ...noImagesProduct } as any);
    await render(<ArtisanProductDetailScreen />);
    await waitFor(() => expect(screen.getByText(/Draft saved!/)).toBeTruthy());
  });

  it('validates stock input', async () => {
    await render(<ArtisanProductDetailScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    const input = screen.getByLabelText('Update Stock Quantity');
    fireEvent.changeText(input, 'abc');
    await waitFor(() => expect(screen.getByDisplayValue('abc')).toBeTruthy());
    fireEvent.press(screen.getByText('Save Stock'));
    await waitFor(() => expect(screen.getByText('Stock quantity must be a whole number (0 or greater).')).toBeTruthy());
  });

  it('saves stock successfully', async () => {
    await render(<ArtisanProductDetailScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    const input = screen.getByLabelText('Update Stock Quantity');
    fireEvent.changeText(input, '10');
    await waitFor(() => expect(screen.getByDisplayValue('10')).toBeTruthy());
    fireEvent.press(screen.getByText('Save Stock'));
    await waitFor(() => expect(screen.getByText('Stock quantity saved.')).toBeTruthy());
    expect(mockedUpdateStock).toHaveBeenCalledWith('test-token', '12345678-1234-1234-1234-123456789012', { stock_quantity: 10 });
  });

  it('shows stock save failure', async () => {
    mockedUpdateStock.mockRejectedValueOnce(new ApiError(400, 'BAD', 'stock failed'));
    await render(<ArtisanProductDetailScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    const input = screen.getByLabelText('Update Stock Quantity');
    fireEvent.changeText(input, '10');
    await waitFor(() => expect(screen.getByDisplayValue('10')).toBeTruthy());
    fireEvent.press(screen.getByText('Save Stock'));
    await waitFor(() => expect(screen.getByText('stock failed')).toBeTruthy());
  });

  it('blocks submit without images', async () => {
    mockedGetProduct.mockResolvedValue({ ...noImagesProduct } as any);
    await render(<ArtisanProductDetailScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    fireEvent.press(screen.getByText('Submit for Review'));
    await waitFor(() => expect(screen.getByText(/Upload at least 1 product image above/)).toBeTruthy());
  });

  it('blocks submit without stock', async () => {
    mockedGetProduct.mockResolvedValue({ ...sampleProduct, default_variant: { ...sampleProduct.default_variant, stock_quantity: 0 } } as any);
    await render(<ArtisanProductDetailScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    fireEvent.press(screen.getByText('Submit for Review'));
    await waitFor(() => expect(screen.getByText(/Add at least 1 unit of stock above/)).toBeTruthy());
  });

  it('submits for review successfully', async () => {
    await render(<ArtisanProductDetailScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    fireEvent.press(screen.getByText('Submit for Review'));
    await waitFor(() => expect(screen.getByText('Product submitted for moderation review.')).toBeTruthy());
    expect(mockedSubmit).toHaveBeenCalledWith('test-token', '12345678-1234-1234-1234-123456789012');
  });

  it('archives published product', async () => {
    mockedGetProduct.mockResolvedValue({ ...publishedProduct } as any);
    await render(<ArtisanProductDetailScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    fireEvent.press(screen.getByText('Archive Product'));
    await waitFor(() => expect(screen.getByText('Product archived and removed from active selling flows.')).toBeTruthy());
    expect(mockedArchive).toHaveBeenCalledWith('test-token', '12345678-1234-1234-1234-123456789012');
  });

  it('navigates to edit product', async () => {
    await render(<ArtisanProductDetailScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    fireEvent.press(screen.getByText('Edit Product'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/artisan/products/[id]/edit', params: { id: '12345678-1234-1234-1234-123456789012' } });
  });

  it('handles back navigation', async () => {
    (router.canGoBack as jest.Mock).mockReturnValue(false);
    await render(<ArtisanProductDetailScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Back to shop management'));
    expect(router.replace).toHaveBeenCalledWith('/artisan/products');
  });

  it('refreshes product', async () => {
    await render(<ArtisanProductDetailScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    mockedGetProduct.mockResolvedValue({ ...sampleProduct, name: 'Updated Basket' } as any);
    fireEvent.press(screen.getByLabelText('Refresh product details'));
    await waitFor(() => expect(screen.getByText('Updated Basket')).toBeTruthy());
  });

  it('shows rejection reason for rejected product', async () => {
    mockedGetProduct.mockResolvedValue({ ...rejectedProduct } as any);
    await render(<ArtisanProductDetailScreen />);
    await waitFor(() => expect(screen.getByText('Rejection Reason')).toBeTruthy());
    expect(screen.getByText('Bad photo')).toBeTruthy();
  });
});
