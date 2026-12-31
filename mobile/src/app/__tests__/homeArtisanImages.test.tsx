/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import HomeScreen from '@/app/(tabs)/index';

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
  Ionicons: () => null,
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
  useThemeContext: () => {
    const { Colors: ThemeColors } = require('@/constants/theme');
    return {
      preference: 'light',
      setPreference: jest.fn(),
      resolvedTheme: 'light',
      isThemeReady: true,
      colors: ThemeColors.light,
    };
  },
  useThemeColors: () => {
    const { Colors: ThemeColors } = require('@/constants/theme');
    return ThemeColors.light;
  },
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

jest.mock('expo-image', () => {
  const React = require('react');
  const { View } = require('react-native');

  const Image = (props: any) =>
    React.createElement(View, { testID: 'expo-image', ...props });

  return {
    Image,
    ImageContentFit: {},
    ImageSource: {},
  };
});

import { useCart } from '@/context/CartContext';
import { useFavorites } from '@/context/FavoritesContext';
import { useNotifications } from '@/context/NotificationsContext';
import { listPublicCategories } from '@/services/categoriesApi';
import { formatCatalogError, listPublicProducts, toProductCardItem } from '@/services/productsApi';
import { formatPublicArtisansError, listPublicArtisans } from '@/services/publicArtisansApi';

const mockedUseCart = useCart as jest.MockedFunction<typeof useCart>;
const mockedUseFavorites = useFavorites as jest.MockedFunction<typeof useFavorites>;
const mockedUseNotifications = useNotifications as jest.MockedFunction<typeof useNotifications>;
const mockedListPublicCategories = listPublicCategories as jest.MockedFunction<typeof listPublicCategories>;
const mockedListPublicProducts = listPublicProducts as jest.MockedFunction<typeof listPublicProducts>;
const mockedListPublicArtisans = listPublicArtisans as jest.MockedFunction<typeof listPublicArtisans>;

const baseArtisan = {
  id: 'artisan-1',
  business_name: 'Test Artisan',
  slug: 'test-artisan',
  craft_specialty: 'Weaving',
  region: 'Addis Ababa',
  city: 'Addis Ababa',
  is_accepting_orders: true,
};

const emptyPagination = { page: 1, limit: 50, total: 1, total_pages: 1 };

beforeEach(() => {
  jest.resetAllMocks();
  mockedUseCart.mockReturnValue({ totalQuantity: 0 } as any);
  mockedUseFavorites.mockReturnValue({
    isFavorite: jest.fn(() => false),
    toggleFavorite: jest.fn(),
  } as any);
  mockedUseNotifications.mockReturnValue({ unreadCount: 0 } as any);
  mockedListPublicCategories.mockResolvedValue({
    categories: [],
    pagination: { page: 1, limit: 50, total: 0, total_pages: 0 },
  } as any);
  mockedListPublicProducts.mockResolvedValue({
    products: [],
    pagination: { page: 1, limit: 12, total: 0, total_pages: 0 },
  } as any);
  (formatPublicArtisansError as jest.Mock).mockImplementation((err: unknown) => String(err));
  mockedUseCart.mockReturnValue({ totalQuantity: 0 } as any);
});

afterEach(() => {
  cleanup();
});

describe('HomeScreen artisan image selection', () => {
  it('uses the profile image when it is available', async () => {
    mockedListPublicArtisans.mockResolvedValueOnce({
      artisans: [
        {
          ...baseArtisan,
          profile_image_url: 'https://example.com/profile.jpg',
          representative_product_image_url: 'https://example.com/product.jpg',
        },
      ],
      pagination: emptyPagination,
    } as any);

    await render(<HomeScreen />);

    await waitFor(() => {
      expect(screen.getByText('Verified Ethiopian Artisans')).toBeTruthy();
    });

    const images = screen.getAllByTestId('expo-image');
    const image = images.find((img: any) => img.props.source === 'https://example.com/profile.jpg');
    expect(image).toBeTruthy();
    expect(screen.queryByTestId('safe-image-fallback')).toBeNull();
  });

  it('uses a representative product image when the profile image is missing', async () => {
    mockedListPublicArtisans.mockResolvedValueOnce({
      artisans: [
        {
          ...baseArtisan,
          profile_image_url: null,
          representative_product_image_url: 'https://example.com/product.jpg',
        },
      ],
      pagination: emptyPagination,
    } as any);

    await render(<HomeScreen />);

    await waitFor(() => {
      expect(screen.getByText('Verified Ethiopian Artisans')).toBeTruthy();
    });

    const images = screen.getAllByTestId('expo-image');
    const image = images.find((img: any) => img.props.source === 'https://example.com/product.jpg');
    expect(image).toBeTruthy();
    expect(screen.queryByTestId('safe-image-fallback')).toBeNull();
  });

  it('shows the fallback when neither image is available', async () => {
    mockedListPublicArtisans.mockResolvedValueOnce({
      artisans: [
        {
          ...baseArtisan,
          profile_image_url: null,
          representative_product_image_url: null,
        },
      ],
      pagination: emptyPagination,
    } as any);

    await render(<HomeScreen />);

    await waitFor(() => {
      expect(screen.getByText('Verified Ethiopian Artisans')).toBeTruthy();
    });

    expect(screen.getByTestId('safe-image-fallback')).toBeTruthy();
  });

  it('loads a later page to find an image-bearing artisan', async () => {
    mockedListPublicArtisans
      .mockResolvedValueOnce({
        artisans: [
          {
            ...baseArtisan,
            id: 'fallback-1',
            business_name: 'Fallback Artisan',
            profile_image_url: null,
            representative_product_image_url: null,
          },
        ],
        pagination: { page: 1, limit: 50, total: 2, total_pages: 2 },
      } as any)
      .mockResolvedValueOnce({
        artisans: [
          {
            ...baseArtisan,
            id: 'shiro-meda',
            business_name: 'Shiro Meda',
            profile_image_url: null,
            representative_product_image_url: 'https://example.com/shiro.jpg',
          },
        ],
        pagination: { page: 2, limit: 50, total: 2, total_pages: 2 },
      } as any);

    await render(<HomeScreen />);

    await waitFor(() => {
      expect(screen.getByText('Shiro Meda')).toBeTruthy();
    });

    const images = screen.getAllByTestId('expo-image');
    const image = images.find(
      (img: any) => img.props.source === 'https://example.com/shiro.jpg'
    );
    expect(image).toBeTruthy();
    expect(mockedListPublicArtisans).toHaveBeenCalledTimes(2);
  });

  it('does not display duplicate artisans across pages', async () => {
    const duplicate = {
      ...baseArtisan,
      id: 'dup-1',
      business_name: 'Duplicate Artisan',
      profile_image_url: null,
      representative_product_image_url: null,
    };

    mockedListPublicArtisans
      .mockResolvedValueOnce({
        artisans: [duplicate],
        pagination: { page: 1, limit: 50, total: 1, total_pages: 2 },
      } as any)
      .mockResolvedValueOnce({
        artisans: [{ ...duplicate }],
        pagination: { page: 2, limit: 50, total: 1, total_pages: 2 },
      } as any);

    await render(<HomeScreen />);

    await waitFor(() => {
      expect(screen.getByText('Verified Ethiopian Artisans')).toBeTruthy();
    });

    expect(
      screen.getAllByLabelText('Duplicate Artisan, Weaving, Addis Ababa, Addis Ababa')
    ).toHaveLength(1);
  });

  it('stops paginating at the last available page', async () => {
    mockedListPublicArtisans
      .mockResolvedValueOnce({
        artisans: [
          {
            ...baseArtisan,
            id: 'fallback-1',
            business_name: 'Fallback One',
            profile_image_url: null,
            representative_product_image_url: null,
          },
        ],
        pagination: { page: 1, limit: 50, total: 2, total_pages: 2 },
      } as any)
      .mockResolvedValueOnce({
        artisans: [
          {
            ...baseArtisan,
            id: 'fallback-2',
            business_name: 'Fallback Two',
            profile_image_url: null,
            representative_product_image_url: null,
          },
        ],
        pagination: { page: 2, limit: 50, total: 2, total_pages: 2 },
      } as any);

    await render(<HomeScreen />);

    await waitFor(() => {
      expect(screen.getByText('Verified Ethiopian Artisans')).toBeTruthy();
    });

    expect(mockedListPublicArtisans).toHaveBeenCalledTimes(2);
  });

  it('does not crash when the artisans API fails', async () => {
    mockedListPublicArtisans.mockRejectedValueOnce(new Error('artisan boom'));

    await render(<HomeScreen />);

    await waitFor(() => {
      expect(screen.getByText(/artisan boom/)).toBeTruthy();
    });
  });
});
