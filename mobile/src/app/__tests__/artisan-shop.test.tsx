/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import ArtisanStorefrontScreen from '@/app/artisan-shop/[id]';
import { Colors } from '@/constants/theme';
import { useFavorites } from '@/context/FavoritesContext';
import { useThemeColors } from '@/context/ThemeContext';
import { ApiError, listPublicProducts } from '@/services/productsApi';
import { getPublicArtisan } from '@/services/publicArtisansApi';
import { router } from 'expo-router';

const ARTISAN_ID = '11111111-1111-4111-8111-111111111111';
let mockParams: { id?: string } = { id: ARTISAN_ID };

jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: jest.fn(() => false),
  },
  useLocalSearchParams: () => mockParams,
}));

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return { SafeAreaView: View };
});

jest.mock('@/components/home/SafeImage', () => ({
  SafeImage: () => null,
}));

jest.mock('@/components/home/TibebAccentStrip', () => ({
  TibebAccentStrip: () => null,
}));

jest.mock('@/components/home/ProductGrid', () => ({
  ProductGrid: ({ title, products, onPressProduct, onToggleFavorite }: any) => {
    const React = require('react');
    return React.createElement(
      'View',
      { testID: 'storefront-product-grid' },
      React.createElement('Text', null, title),
      ...products.map((p: any) =>
        React.createElement(
          'View',
          { key: p.id },
          React.createElement(
            'Pressable',
            { testID: `open-product-${p.id}`, onPress: () => onPressProduct(p) },
            React.createElement('Text', null, p.name)
          ),
          React.createElement('Pressable', {
            testID: `heart-product-${p.id}`,
            onPress: () => onToggleFavorite(p.id),
          })
        )
      )
    );
  },
}));

jest.mock('@/context/FavoritesContext', () => ({
  useFavorites: jest.fn(),
}));

jest.mock('@/context/ThemeContext', () => ({
  useThemeColors: jest.fn(),
}));

jest.mock('@/services/publicArtisansApi', () => ({
  ...jest.requireActual('@/services/publicArtisansApi'),
  getPublicArtisan: jest.fn(),
}));

jest.mock('@/services/productsApi', () => ({
  ...jest.requireActual('@/services/productsApi'),
  listPublicProducts: jest.fn(),
}));

const mockedUseFavorites = useFavorites as jest.MockedFunction<typeof useFavorites>;
const mockedUseThemeColors = useThemeColors as jest.MockedFunction<typeof useThemeColors>;
const mockedGetPublicArtisan = getPublicArtisan as jest.MockedFunction<typeof getPublicArtisan>;
const mockedListPublicProducts = listPublicProducts as jest.MockedFunction<
  typeof listPublicProducts
>;

const mockToggleFavorite = jest.fn();

const sampleArtisan = {
  id: ARTISAN_ID,
  business_name: 'Shiro Meda Looms',
  slug: 'shiro-meda-looms',
  craft_specialty: 'Handloom Weaving',
  bio: 'Family-run weaving workshop.',
  region: 'Addis Ababa',
  city: 'Gullele',
  profile_image_url: null,
  representative_product_image_url: null,
  is_accepting_orders: true,
  verified_at: '2026-12-01T00:00:00.000Z',
  published_product_count: 2,
};

function makeProduct(id: string, name: string) {
  return {
    id,
    name,
    slug: id,
    base_price_etb: 1200,
    origin_region: 'Addis Ababa',
    is_handmade: true,
    published_at: '2026-12-10T00:00:00.000Z',
    category: { id: 'cat-1', name: 'Textiles', slug: 'textiles' },
    artisan: {
      id: ARTISAN_ID,
      business_name: 'Shiro Meda Looms',
      slug: 'shiro-meda-looms',
      region: 'Addis Ababa',
      city: 'Gullele',
      profile_image_url: null,
      is_accepting_orders: true,
    },
    primary_image: null,
    images: [],
    default_variant: null,
    in_stock: true,
  };
}

beforeEach(() => {
  jest.resetAllMocks();
  mockParams = { id: ARTISAN_ID };
  mockedUseThemeColors.mockReturnValue(Colors.light as any);
  mockedUseFavorites.mockReturnValue({
    isFavorite: jest.fn(() => false),
    toggleFavorite: mockToggleFavorite,
  } as any);
});

afterEach(() => {
  cleanup();
});

describe('ArtisanStorefrontScreen', () => {
  it('shows invalid link state for malformed UUID', async () => {
    mockParams = { id: 'invalid-id' };
    await render(<ArtisanStorefrontScreen />);

    await waitFor(() => expect(screen.getByTestId('artisan-storefront-invalid')).toBeTruthy());
    expect(mockedGetPublicArtisan).not.toHaveBeenCalled();
  });

  it('shows not found state when backend returns 404', async () => {
    mockedGetPublicArtisan.mockRejectedValueOnce(
      new ApiError(404, 'ARTISAN_NOT_FOUND', 'missing')
    );
    mockedListPublicProducts.mockResolvedValueOnce({
      products: [],
      pagination: { page: 1, limit: 12, total: 0, total_pages: 0 },
    });

    await render(<ArtisanStorefrontScreen />);
    await waitFor(() =>
      expect(screen.getByTestId('artisan-storefront-not-found')).toBeTruthy()
    );
  });

  it('shows error state and retries loading storefront', async () => {
    mockedGetPublicArtisan
      .mockRejectedValueOnce(new Error('Server down'))
      .mockResolvedValueOnce(sampleArtisan);
    mockedListPublicProducts
      .mockResolvedValueOnce({
        products: [],
        pagination: { page: 1, limit: 12, total: 0, total_pages: 0 },
      })
      .mockResolvedValueOnce({
        products: [makeProduct('prod-1', 'Netela Scarf')],
        pagination: { page: 1, limit: 12, total: 1, total_pages: 1 },
      });

    await render(<ArtisanStorefrontScreen />);
    await waitFor(() => expect(screen.getByTestId('artisan-storefront-error')).toBeTruthy());

    await act(async () => {
      fireEvent.press(screen.getByTestId('artisan-storefront-retry'));
    });

    await waitFor(() => expect(screen.getByText('Netela Scarf')).toBeTruthy());
  });

  it('renders storefront details, products, pagination, navigation, and wishlist toggle', async () => {
    mockedGetPublicArtisan.mockResolvedValueOnce(sampleArtisan);
    mockedListPublicProducts
      .mockResolvedValueOnce({
        products: [makeProduct('prod-1', 'Netela Scarf')],
        pagination: { page: 1, limit: 12, total: 2, total_pages: 2 },
      })
      .mockResolvedValueOnce({
        products: [makeProduct('prod-2', 'Tibeb Shawl')],
        pagination: { page: 2, limit: 12, total: 2, total_pages: 2 },
      });

    await render(<ArtisanStorefrontScreen />);

    await waitFor(() => expect(screen.getByTestId('artisan-profile-card')).toBeTruthy());
    expect(screen.getByText('Family-run weaving workshop.')).toBeTruthy();
    expect(screen.getByText('Verified Artisan')).toBeTruthy();
    expect(screen.getByText('Accepting Orders')).toBeTruthy();
    expect(screen.getByText('2 Crafts')).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByTestId('heart-product-prod-1'));
    });
    expect(mockToggleFavorite).toHaveBeenCalledWith('prod-1');

    await act(async () => {
      fireEvent.press(screen.getByTestId('open-product-prod-1'));
    });
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/product/[id]',
      params: { id: 'prod-1' },
    });

    await act(async () => {
      fireEvent.press(screen.getByTestId('artisan-storefront-load-more'));
    });
    await waitFor(() => expect(screen.getByText('Tibeb Shawl')).toBeTruthy());
  });

  it('shows paused banner, empty catalog state, and dark theme styling', async () => {
    mockedUseThemeColors.mockReturnValue(Colors.dark as any);
    mockedGetPublicArtisan.mockResolvedValue({
      ...sampleArtisan,
      is_accepting_orders: false,
      published_product_count: 0,
    });
    mockedListPublicProducts.mockResolvedValue({
      products: [],
      pagination: { page: 1, limit: 12, total: 0, total_pages: 0 },
    });

    await render(<ArtisanStorefrontScreen />);

    await waitFor(() => expect(screen.getByTestId('artisan-paused-banner')).toBeTruthy());
    expect(screen.getByTestId('artisan-storefront-empty')).toBeTruthy();
    expect(screen.getByText('Paused Orders')).toBeTruthy();
    expect(
      StyleSheet.flatten(screen.getByTestId('artisan-storefront-screen').props.style)
    ).toMatchObject({ backgroundColor: Colors.dark.background });
  });
});
