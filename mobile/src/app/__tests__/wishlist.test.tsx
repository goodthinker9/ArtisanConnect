/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn() },
  useFocusEffect: (cb: any) => {
    const React = require('react');
    React.useEffect(() => cb(), []);
  },
}));

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children, ...props }: any) => {
    const React = require('react');
    return React.createElement('View', props, children);
  },
}));

jest.mock('@/components/home/TibebAccentStrip', () => ({
  TibebAccentStrip: () => null,
}));

jest.mock('@/components/home/ProductGrid', () => ({
  ProductGrid: ({ title, products }: any) => {
    const React = require('react');
    return React.createElement(
      'View',
      { testID: 'wishlist-product-grid' },
      React.createElement('Text', null, title),
      ...products.map((p: any) => React.createElement('Text', { key: p.id }, p.name))
    );
  },
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/context/FavoritesContext', () => ({
  useFavorites: jest.fn(),
}));

jest.mock('@/context/ThemeContext', () => ({
  useThemeContext: jest.fn(),
  useThemeColors: jest.fn(),
}));

jest.mock('@/services/productsApi', () => ({
  ...jest.requireActual('@/services/productsApi'),
  getPublicProduct: jest.fn(),
  isValidUuid: jest.fn((id: string) => id.startsWith('valid-')),
  formatCatalogError: jest.fn(() => 'Could not load saved items.'),
}));

import WishlistScreen from '@/app/(tabs)/wishlist';
import { Colors, Palette } from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';
import { useFavorites } from '@/context/FavoritesContext';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';
import { getPublicProduct } from '@/services/productsApi';
import { router } from 'expo-router';

const mockedUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockedUseFavorites = useFavorites as jest.MockedFunction<typeof useFavorites>;
const mockedUseThemeContext = useThemeContext as jest.MockedFunction<typeof useThemeContext>;
const mockedUseThemeColors = useThemeColors as jest.MockedFunction<typeof useThemeColors>;
const mockedGetPublicProduct = getPublicProduct as jest.MockedFunction<typeof getPublicProduct>;

const lightColors = { ...Colors.light };
const darkColors = { ...Colors.dark };

function setTheme(resolvedTheme: 'light' | 'dark') {
  mockedUseThemeColors.mockReturnValue((resolvedTheme === 'dark' ? darkColors : lightColors) as any);
  mockedUseThemeContext.mockReturnValue({
    preference: resolvedTheme,
    setPreference: jest.fn(),
    resolvedTheme,
    isThemeReady: true,
  } as any);
}

function flatStyle(node: { props: { style?: any } }) {
  return StyleSheet.flatten(node.props.style) ?? {};
}

const sampleProduct = {
  id: 'valid-prod-1',
  name: 'Handwoven Netela',
  base_price_etb: 1200,
  images: [{ id: 'img-1', image_url: 'https://example.com/netela.png', alt_text: 'Netela', is_primary: true, display_order: 0 }],
  variants: [{ id: 'var-1', price_etb: 1200, stock_quantity: 4, is_available: true }],
  default_variant: { id: 'var-1', price_etb: 1200, stock_quantity: 4, is_available: true },
  artisan: { id: 'art-1', business_name: 'Addis Weavers' },
};

const mockToggleFavorite = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  setTheme('light');
  mockedUseAuth.mockReturnValue({
    isAuthenticated: false,
    user: null,
    accessToken: null,
  } as any);
  mockedUseFavorites.mockReturnValue({
    favoriteIds: [],
    wishlistItems: [],
    unavailableProductIds: [],
    wishlistLoading: false,
    wishlistError: null,
    isFavorite: jest.fn(() => true),
    toggleFavorite: mockToggleFavorite,
    refreshWishlist: jest.fn(),
  } as any);
  mockedGetPublicProduct.mockResolvedValue(sampleProduct as any);
});

afterEach(() => {
  cleanup();
});

describe('WishlistScreen theme migration', () => {
  it('renders empty state with preserved light colors and switches cleanly to dark mode', async () => {
    setTheme('light');
    const view = await render(<WishlistScreen />);

    expect(flatStyle(screen.getByTestId('wishlist-screen'))).toMatchObject({
      backgroundColor: Palette.warmIvory,
    });
    expect(flatStyle(screen.getByText('Wishlist'))).toMatchObject({ color: Palette.charcoal });
    expect(flatStyle(screen.getByTestId('wishlist-count-badge'))).toMatchObject({
      backgroundColor: Palette.forestGreenSoft,
    });
    expect(flatStyle(screen.getByText('0 Saved'))).toMatchObject({ color: Palette.forestGreen });
    expect(flatStyle(screen.getByTestId('wishlist-empty-card'))).toMatchObject({
      backgroundColor: Palette.surface,
      borderColor: Palette.border,
    });
    expect(flatStyle(screen.getByText('No saved crafts yet'))).toMatchObject({ color: Palette.charcoal });
    expect(flatStyle(screen.getByTestId('wishlist-browse-cta'))).toMatchObject({
      backgroundColor: Palette.terracotta,
    });
    expect(flatStyle(screen.getByText('Browse Home'))).toMatchObject({ color: Palette.surface });

    setTheme('dark');
    await view.rerender(<WishlistScreen />);

    expect(flatStyle(screen.getByTestId('wishlist-screen'))).toMatchObject({
      backgroundColor: darkColors.background,
    });
    expect(flatStyle(screen.getByText('Wishlist'))).toMatchObject({ color: darkColors.text });
    expect(flatStyle(screen.getByTestId('wishlist-count-badge'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
    });
    expect(flatStyle(screen.getByText('0 Saved'))).toMatchObject({ color: darkColors.secondaryAccent });
    expect(flatStyle(screen.getByTestId('wishlist-empty-card'))).toMatchObject({
      backgroundColor: darkColors.backgroundElement,
      borderColor: darkColors.border,
    });
    expect(flatStyle(screen.getByText('No saved crafts yet'))).toMatchObject({ color: darkColors.text });
    expect(flatStyle(screen.getByTestId('wishlist-browse-cta'))).toMatchObject({
      backgroundColor: darkColors.accent,
    });
    expect(flatStyle(screen.getByText('Browse Home'))).toMatchObject({ color: Palette.surface });

    fireEvent.press(screen.getByTestId('wishlist-browse-cta'));
    expect(router.navigate).toHaveBeenCalledWith('/');
  });

  it('renders populated wishlist items in dark mode', async () => {
    setTheme('dark');
    mockedUseFavorites.mockReturnValue({
      favoriteIds: ['valid-prod-1'],
      isFavorite: jest.fn(() => true),
      toggleFavorite: mockToggleFavorite,
    } as any);

    await render(<WishlistScreen />);
    await waitFor(() => expect(screen.getByText('Handwoven Netela')).toBeTruthy());

    expect(screen.getByTestId('wishlist-product-grid')).toBeTruthy();
    expect(flatStyle(screen.getByTestId('wishlist-count-badge'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
    });
    expect(flatStyle(screen.getByText('1 Saved'))).toMatchObject({ color: darkColors.secondaryAccent });
  });

  it('renders notice banner on fetch error in light and dark modes', async () => {
    mockedUseFavorites.mockReturnValue({
      favoriteIds: ['valid-prod-1'],
      isFavorite: jest.fn(() => true),
      toggleFavorite: mockToggleFavorite,
    } as any);
    mockedGetPublicProduct.mockRejectedValue(new Error('network error'));

    setTheme('light');
    const view = await render(<WishlistScreen />);
    await waitFor(() => expect(screen.getByTestId('wishlist-notice-banner')).toBeTruthy());

    expect(flatStyle(screen.getByTestId('wishlist-notice-banner'))).toMatchObject({
      backgroundColor: Palette.terracottaSoft,
      borderColor: Palette.terracotta,
    });
    expect(flatStyle(screen.getByText('Could not load saved items.'))).toMatchObject({
      color: Palette.terracottaDark,
    });
    expect(flatStyle(screen.getByText('Retry'))).toMatchObject({ color: Palette.terracotta });

    setTheme('dark');
    await view.rerender(<WishlistScreen />);

    expect(flatStyle(screen.getByTestId('wishlist-notice-banner'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.accent,
    });
    expect(flatStyle(screen.getByText('Could not load saved items.'))).toMatchObject({
      color: darkColors.text,
    });
    expect(flatStyle(screen.getByText('Retry'))).toMatchObject({ color: darkColors.accent });
  });

  it('renders unavailable items in light and dark modes and calls toggleFavorite on Remove', async () => {
    mockedUseFavorites.mockReturnValue({
      favoriteIds: ['missing-id-1'],
      isFavorite: jest.fn(() => true),
      toggleFavorite: mockToggleFavorite,
    } as any);

    setTheme('light');
    const view = await render(<WishlistScreen />);
    await waitFor(() => expect(screen.getByTestId('wishlist-unavailable-card')).toBeTruthy());

    expect(flatStyle(screen.getByTestId('wishlist-unavailable-card'))).toMatchObject({
      backgroundColor: Palette.surface,
      borderColor: Palette.border,
    });
    expect(flatStyle(screen.getByTestId('wishlist-unavailable-row-missing-id-1'))).toMatchObject({
      backgroundColor: Palette.warmIvory,
    });
    expect(flatStyle(screen.getByTestId('wishlist-remove-missing-id-1'))).toMatchObject({
      backgroundColor: Palette.terracottaSoft,
    });
    expect(flatStyle(screen.getByText('Remove'))).toMatchObject({ color: Palette.terracotta });

    setTheme('dark');
    await view.rerender(<WishlistScreen />);

    expect(flatStyle(screen.getByTestId('wishlist-unavailable-card'))).toMatchObject({
      backgroundColor: darkColors.backgroundElement,
      borderColor: darkColors.border,
    });
    expect(flatStyle(screen.getByText('Unavailable Saved Items (1)'))).toMatchObject({
      color: darkColors.text,
    });
    expect(flatStyle(screen.getByTestId('wishlist-unavailable-row-missing-id-1'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
    });
    expect(flatStyle(screen.getByText('Product unavailable'))).toMatchObject({
      color: darkColors.textSecondary,
    });
    expect(flatStyle(screen.getByTestId('wishlist-remove-missing-id-1'))).toMatchObject({
      backgroundColor: darkColors.backgroundElement,
    });
    expect(flatStyle(screen.getByText('Remove'))).toMatchObject({ color: darkColors.accent });

    fireEvent.press(screen.getByTestId('wishlist-remove-missing-id-1'));
    expect(mockToggleFavorite).toHaveBeenCalledWith('missing-id-1');
  });

  it('uses hydrated server items for authenticated users without calling getPublicProduct', async () => {
    const refreshWishlist = jest.fn();
    mockedUseAuth.mockReturnValue({
      isAuthenticated: true,
      user: { id: 'cust-1', role: 'customer', account_status: 'active' },
      accessToken: 'tok-1',
    } as any);
    mockedUseFavorites.mockReturnValue({
      favoriteIds: ['valid-prod-1'],
      wishlistItems: [
        {
          product_id: 'valid-prod-1',
          name: 'Server Hydrated Netela',
          artisan_name: 'Addis Weavers',
          price_etb: 1450,
          image_url: 'https://example.com/netela.png',
          image_alt: 'Netela',
          in_stock: true,
          saved_at: '2026-12-30T00:00:00.000Z',
        },
      ],
      unavailableProductIds: [],
      wishlistLoading: false,
      wishlistError: null,
      isFavorite: jest.fn(() => true),
      toggleFavorite: mockToggleFavorite,
      refreshWishlist,
    } as any);

    await render(<WishlistScreen />);
    await waitFor(() => expect(screen.getByText('Server Hydrated Netela')).toBeTruthy());
    expect(mockedGetPublicProduct).not.toHaveBeenCalled();
    expect(refreshWishlist).toHaveBeenCalled();
  });
});
