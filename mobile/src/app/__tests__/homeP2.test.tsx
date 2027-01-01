/// <reference types="jest" />

import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import HomeScreen from '@/app/(tabs)/index';
import { Colors } from '@/constants/theme';

jest.mock('expo-router', () => {
  const React = require('react');
  return {
    router: {
      push: jest.fn(),
      navigate: jest.fn(),
      replace: jest.fn(),
      back: jest.fn(),
      canGoBack: jest.fn(() => false),
    },
    useFocusEffect: (effect: () => void | (() => void)) =>
      React.useEffect(effect, [effect]),
  };
});

jest.mock('@expo/vector-icons', () => ({
  Ionicons: Object.assign(() => null, {
    glyphMap: {
      'pricetag-outline': 1,
      'shirt-outline': 1,
      'diamond-outline': 1,
      'sunny-outline': 1,
      'moon-outline': 1,
      'desktop-outline': 1,
    },
  }),
}));

jest.mock('@/context/CartContext', () => ({
  useCart: jest.fn(),
}));

jest.mock('@/context/FavoritesContext', () => ({
  useFavorites: jest.fn(),
}));

jest.mock('@/context/NotificationsContext', () => ({
  useNotifications: jest.fn(),
}));

jest.mock('@/context/ThemeContext', () => ({
  useThemeContext: jest.fn(),
  useThemeColors: jest.fn(),
}));

jest.mock('@/services/categoriesApi', () => ({
  listPublicCategories: jest.fn(),
}));

jest.mock('@/services/productsApi', () => ({
  listPublicProducts: jest.fn(),
  formatCatalogError: jest.fn((err: unknown) => String(err)),
  toProductCardItem: jest.fn((product: any) => ({
    id: product.id,
    name: product.name,
    artisanName: product.artisan?.business_name ?? '',
    priceEtb: product.base_price_etb ?? 0,
    image: product.primary_image?.image_url ?? null,
    imageAlt: product.name,
    inStock: true,
  })),
}));

jest.mock('@/services/publicArtisansApi', () => ({
  listPublicArtisans: jest.fn(),
  formatPublicArtisansError: jest.fn((err: unknown) => String(err)),
}));

import { useCart } from '@/context/CartContext';
import { useFavorites } from '@/context/FavoritesContext';
import { useNotifications } from '@/context/NotificationsContext';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';
import { listPublicCategories } from '@/services/categoriesApi';
import { listPublicProducts } from '@/services/productsApi';
import { listPublicArtisans } from '@/services/publicArtisansApi';

const mockedUseCart = useCart as jest.MockedFunction<typeof useCart>;
const mockedUseFavorites = useFavorites as jest.MockedFunction<typeof useFavorites>;
const mockedUseNotifications = useNotifications as jest.MockedFunction<
  typeof useNotifications
>;
const mockedUseThemeContext = useThemeContext as jest.MockedFunction<
  typeof useThemeContext
>;
const mockedUseThemeColors = useThemeColors as jest.MockedFunction<
  typeof useThemeColors
>;
const mockedListPublicCategories = listPublicCategories as jest.MockedFunction<
  typeof listPublicCategories
>;
const mockedListPublicProducts = listPublicProducts as jest.MockedFunction<
  typeof listPublicProducts
>;
const mockedListPublicArtisans = listPublicArtisans as jest.MockedFunction<
  typeof listPublicArtisans
>;

const makeCategory = (id: string, name: string) => ({
  id,
  slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
  name,
  description: null,
  icon_name: 'pricetag-outline',
  display_order: 0,
  is_active: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
});

beforeEach(() => {
  jest.clearAllMocks();
  mockedUseCart.mockReturnValue({ totalQuantity: 2 } as any);
  mockedUseFavorites.mockReturnValue({
    isFavorite: jest.fn(() => false),
    toggleFavorite: jest.fn(),
  } as any);
  mockedUseNotifications.mockReturnValue({ unreadCount: 3 } as any);
  mockedUseThemeContext.mockReturnValue({
    preference: 'light',
    setPreference: jest.fn(async () => {}),
    resolvedTheme: 'light',
    isThemeReady: true,
  } as any);
  mockedUseThemeColors.mockReturnValue(Colors.light as any);
  mockedListPublicCategories.mockResolvedValue({
    categories: [],
    pagination: { page: 1, limit: 50, total: 0, total_pages: 0 },
  } as any);
  mockedListPublicProducts.mockResolvedValue({
    products: [],
    pagination: { page: 1, limit: 12, total: 0, total_pages: 0 },
  } as any);
  mockedListPublicArtisans.mockResolvedValue({
    artisans: [],
    pagination: { page: 1, limit: 50, total: 0, total_pages: 0 },
  } as any);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('HomeScreen P2 appearance toggle and approved categories', () => {
  it('cycles appearance Light -> Dark -> System -> Light on single tap with feedback', async () => {
    let now = 10_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    const setPreference = jest.fn(async () => {});

    mockedUseThemeContext.mockReturnValue({
      preference: 'light',
      setPreference,
      resolvedTheme: 'light',
      isThemeReady: true,
    } as any);

    const { rerender } = await render(<HomeScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('home-appearance-control')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('home-appearance-control'));
    await waitFor(() => {
      expect(setPreference).toHaveBeenCalledWith('dark');
      expect(screen.getByText('Appearance: Dark')).toBeTruthy();
    });

    mockedUseThemeContext.mockReturnValue({
      preference: 'dark',
      setPreference,
      resolvedTheme: 'dark',
      isThemeReady: true,
    } as any);
    mockedUseThemeColors.mockReturnValue(Colors.dark as any);
    await rerender(<HomeScreen />);

    now += 500;
    await fireEvent.press(screen.getByTestId('home-appearance-control'));
    await waitFor(() => {
      expect(setPreference).toHaveBeenCalledWith('system');
      expect(screen.getByText('Appearance: System')).toBeTruthy();
    });

    mockedUseThemeContext.mockReturnValue({
      preference: 'system',
      setPreference,
      resolvedTheme: 'light',
      isThemeReady: true,
    } as any);
    mockedUseThemeColors.mockReturnValue(Colors.light as any);
    await rerender(<HomeScreen />);

    now += 500;
    await fireEvent.press(screen.getByTestId('home-appearance-control'));
    await waitFor(() => {
      expect(setPreference).toHaveBeenCalledWith('light');
      expect(screen.getByText('Appearance: Light')).toBeTruthy();
    });
  });

  it('shows only approved customer-facing categories and filters by backend ID', async () => {
    mockedListPublicCategories.mockResolvedValueOnce({
      categories: [
        makeCategory('cat-pub', 'Public Cat'),
        makeCategory('cat-cust', 'Cust Orders Active Cat'),
        makeCategory('cat-mig19', 'Mig019 Cat'),
        makeCategory('cat-mig20', 'Mig020 Cat'),
        makeCategory('cat-cart', 'Cart Active Cat'),
        makeCategory('cat-pay', 'Payment Test Cat'),
        makeCategory('cat-fulfill', 'Artisan Fulfillment Cat'),
        makeCategory('cat-jewelry', 'Jewelry'),
        makeCategory('cat-clothing', 'Traditional Clothing'),
      ],
      pagination: { page: 1, limit: 50, total: 9, total_pages: 1 },
    } as any);

    await render(<HomeScreen />);

    await waitFor(() => {
      expect(screen.getByLabelText('Traditional Clothing category')).toBeTruthy();
      expect(screen.getByLabelText('Jewelry category')).toBeTruthy();
    });

    expect(screen.queryByLabelText('Public Cat category')).toBeNull();
    expect(screen.queryByLabelText('Cust Orders Active Cat category')).toBeNull();
    expect(screen.queryByLabelText('Mig019 Cat category')).toBeNull();
    expect(screen.queryByLabelText('Mig020 Cat category')).toBeNull();
    expect(screen.queryByLabelText('Cart Active Cat category')).toBeNull();
    expect(screen.queryByLabelText('Payment Test Cat category')).toBeNull();
    expect(screen.queryByLabelText('Artisan Fulfillment Cat category')).toBeNull();

    await fireEvent.press(screen.getByLabelText('Jewelry category'));

    await waitFor(() => {
      expect(mockedListPublicProducts).toHaveBeenLastCalledWith(
        expect.objectContaining({ category_id: 'cat-jewelry' }),
        expect.anything()
      );
    });
  });
});
