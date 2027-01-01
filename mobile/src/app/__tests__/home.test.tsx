/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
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
import { formatCatalogError, listPublicProducts, toProductCardItem } from '@/services/productsApi';
import { formatPublicArtisansError, listPublicArtisans } from '@/services/publicArtisansApi';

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
const mockedFormatPublicArtisansError = formatPublicArtisansError as jest.MockedFunction<
  typeof formatPublicArtisansError
>;
const mockedToProductCardItem = toProductCardItem as jest.MockedFunction<
  typeof toProductCardItem
>;
const mockedFormatCatalogError = formatCatalogError as jest.MockedFunction<
  typeof formatCatalogError
>;

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { router } = require('expo-router');

const makeProduct = (id: string, name: string) => ({
  id,
  name,
  artisan: { id: `artisan-${id}`, business_name: 'Artisan' },
  category: { id: 'cat-1', name: 'Crafts', slug: 'crafts' },
  base_price_etb: 100,
  primary_image: { image_url: `http://img/${id}` },
  images: [],
});

const pageOnePagination = { page: 1, limit: 12, total: 2, total_pages: 2 };
const pageTwoPagination = { page: 2, limit: 12, total: 2, total_pages: 2 };
const singlePagePagination = { page: 1, limit: 12, total: 1, total_pages: 1 };

const nearBottomEvent = {
  nativeEvent: {
    contentOffset: { y: 500 },
    contentSize: { height: 600, width: 400 },
    layoutMeasurement: { height: 200, width: 400 },
  },
};

beforeEach(() => {
  jest.useRealTimers();
  jest.resetAllMocks();
  mockedUseCart.mockReturnValue({ totalQuantity: 0 } as any);
  mockedUseFavorites.mockReturnValue({
    isFavorite: jest.fn(() => false),
    toggleFavorite: jest.fn(),
  } as any);
  mockedUseNotifications.mockReturnValue({
    unreadCount: 5,
  } as any);
  mockedUseThemeContext.mockReturnValue({
    preference: 'system',
    setPreference: jest.fn(async () => {}),
    resolvedTheme: 'light',
    isThemeReady: true,
  } as any);
  mockedUseThemeColors.mockReturnValue({
    background: '#F7F3EA',
    backgroundElement: '#FFFFFF',
    backgroundSelected: '#F3E3DA',
    text: '#292824',
    textSecondary: '#666259',
    accent: '#B85C38',
    secondaryAccent: '#244A3D',
    successSoft: '#E4ECE8',
    border: '#E4DDD0',
  } as any);
  mockedListPublicCategories.mockResolvedValue({
    categories: [],
    pagination: { page: 1, limit: 50, total: 0, total_pages: 0 },
  } as any);
  mockedListPublicProducts.mockReset();
  mockedListPublicProducts.mockResolvedValue({
    products: [],
    pagination: { page: 1, limit: 12, total: 0, total_pages: 0 },
  } as any);
  mockedListPublicArtisans.mockReset();
  mockedListPublicArtisans.mockResolvedValue({
    artisans: [],
    pagination: { page: 1, limit: 50, total: 0, total_pages: 0 },
  } as any);
  mockedFormatPublicArtisansError.mockImplementation((err: unknown) => String(err));
  mockedToProductCardItem.mockImplementation((product: any) => ({
    id: product.id,
    name: product.name,
    artisanName: product.artisan?.business_name ?? '',
    priceEtb: product.base_price_etb ?? 0,
    image: product.primary_image?.image_url ?? null,
    imageAlt: product.name,
    inStock: true,
  }));
  mockedFormatCatalogError.mockImplementation((err: unknown) => String(err));
  (router.push as jest.Mock).mockClear();
});

afterEach(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  try {
    jest.runOnlyPendingTimers();
  } catch {
    // ignore
  }
  await cleanup();
  jest.useRealTimers();
});

describe('HomeScreen pull-to-refresh race guards', () => {
  it('invokes the refresh callback via the refresh control trigger', async () => {
    const p1 = makeProduct('p1', 'Product One');
    mockedListPublicProducts.mockResolvedValueOnce({
      products: [p1],
      pagination: pageOnePagination,
    } as any);

    await render(<HomeScreen />);
    await waitFor(() => {
      expect(screen.getByText('Product One')).toBeTruthy();
    });

    const refreshTrigger = screen.getByTestId('home-refresh-trigger');
    await fireEvent.press(refreshTrigger);

    await waitFor(() => {
      expect(mockedListPublicProducts.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
  });

  it('refresh requests page 1 with limit 12', async () => {
    const p1 = makeProduct('p1', 'Product One');
    const p2 = makeProduct('p2', 'Product Two');
    mockedListPublicProducts
      .mockResolvedValueOnce({ products: [p1], pagination: pageOnePagination } as any)
      .mockResolvedValueOnce({ products: [p2], pagination: singlePagePagination } as any);

    await render(<HomeScreen />);
    await waitFor(() => {
      expect(screen.getByText('Product One')).toBeTruthy();
    });

    const refreshTrigger = screen.getByTestId('home-refresh-trigger');
    await fireEvent.press(refreshTrigger);

    await waitFor(() => {
      expect(mockedListPublicProducts).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 1, limit: 12, sort: 'newest_images_first' }),
        expect.anything()
      );
    });
  });

  it('aborts an in-flight load-more when refresh starts', async () => {
    const p1 = makeProduct('p1', 'Product One');
    const p3 = makeProduct('p3', 'Product Three');

    mockedListPublicProducts
      .mockResolvedValueOnce({ products: [p1], pagination: pageOnePagination } as any)
      .mockImplementationOnce((_params: any, signal: any) => {
        return new Promise((_resolve, reject) => {
          if (signal) {
            signal.addEventListener(
              'abort',
              () => reject(new Error('Aborted')),
              { once: true }
            );
          }
        });
      })
      .mockResolvedValueOnce({ products: [p3], pagination: singlePagePagination } as any);

    await render(<HomeScreen />);
    await waitFor(() => {
      expect(screen.getByText('Product One')).toBeTruthy();
    });

    const scroll = screen.getByTestId('home-scroll');
    fireEvent.scroll(scroll, nearBottomEvent);

    await waitFor(() => {
      expect(screen.getByText('Loading more...')).toBeTruthy();
    });

    const refreshTrigger = screen.getByTestId('home-refresh-trigger');
    await fireEvent.press(refreshTrigger);

    await waitFor(() => {
      expect(screen.getByText('Product Three')).toBeTruthy();
    });

    expect(screen.queryByText('Product Two')).toBeNull();
    expect(screen.queryByText('Product One')).toBeNull();

    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  it('refreshed products replace old products', async () => {
    const p1 = makeProduct('p1', 'Product One');
    const p2 = makeProduct('p2', 'Product Two');
    const pRefresh = makeProduct('pRefresh', 'Refreshed Product');

    mockedListPublicProducts
      .mockResolvedValueOnce({ products: [p1], pagination: pageOnePagination } as any)
      .mockResolvedValueOnce({ products: [p2], pagination: pageTwoPagination } as any)
      .mockResolvedValueOnce({ products: [pRefresh], pagination: pageOnePagination } as any);

    await render(<HomeScreen />);
    await waitFor(() => {
      expect(screen.getByText('Product One')).toBeTruthy();
    });

    const scroll = screen.getByTestId('home-scroll');
    fireEvent.scroll(scroll, nearBottomEvent);
    await waitFor(() => {
      expect(screen.getByText('Product Two')).toBeTruthy();
    });

    const refreshTrigger = screen.getByTestId('home-refresh-trigger');
    await fireEvent.press(refreshTrigger);
    await waitFor(() => {
      expect(screen.getByText('Refreshed Product')).toBeTruthy();
    });

    expect(screen.queryByText('Product Two')).toBeNull();
  });

  it('refresh recovers refreshing state after an error', async () => {
    const p1 = makeProduct('p1', 'Product One');
    mockedListPublicProducts
      .mockResolvedValueOnce({ products: [p1], pagination: pageOnePagination } as any)
      .mockRejectedValueOnce(new Error('refresh boom'));

    await render(<HomeScreen />);
    await waitFor(() => {
      expect(screen.getByText('Product One')).toBeTruthy();
    });

    const refreshTrigger = screen.getByTestId('home-refresh-trigger');
    await fireEvent.press(refreshTrigger);

    await waitFor(() => {
      expect(screen.getByText(/refresh boom/)).toBeTruthy();
    });

    mockedListPublicProducts.mockResolvedValueOnce({
      products: [p1],
      pagination: pageOnePagination,
    } as any);
    await fireEvent.press(refreshTrigger);
    await waitFor(() => {
      expect(mockedListPublicProducts.mock.calls.length).toBeGreaterThanOrEqual(3);
    });
  });
  it('shows each artisan once when the artisan API returns duplicates', async () => {
    const artisanA = {
      id: 'artisan-a',
      business_name: 'Artisan A',
      slug: 'artisan-a',
      craft_specialty: 'Crafts',
      region: 'Addis Ababa',
      city: 'Addis Ababa',
      profile_image_url: null,
      is_accepting_orders: true,
    };
    const artisanB = {
      id: 'artisan-b',
      business_name: 'Artisan B',
      slug: 'artisan-b',
      craft_specialty: 'Crafts',
      region: 'Addis Ababa',
      city: 'Addis Ababa',
      profile_image_url: null,
      is_accepting_orders: true,
    };

    mockedListPublicArtisans.mockResolvedValueOnce({
      artisans: [artisanA, { ...artisanA }, artisanB],
      pagination: { page: 1, limit: 50, total: 2, total_pages: 1 },
    } as any);

    await render(<HomeScreen />);
    await waitFor(() => {
      expect(screen.getByText('Verified Ethiopian Artisans')).toBeTruthy();
    });

    expect(
      screen.getAllByLabelText('Artisan A, Crafts, Addis Ababa, Addis Ababa')
    ).toHaveLength(1);
    expect(
      screen.getAllByLabelText('Artisan B, Crafts, Addis Ababa, Addis Ababa')
    ).toHaveLength(1);
  });

  it('scrolling during refresh does not trigger another page request', async () => {
    const p1 = makeProduct('p1', 'Product One');
    const pRefresh = makeProduct('pRefresh', 'Refreshed Product');

    let resolveRefresh: (value: any) => void = () => {};
    const refreshPromise = new Promise((resolve) => {
      resolveRefresh = resolve;
    });

    mockedListPublicProducts
      .mockResolvedValueOnce({ products: [p1], pagination: pageOnePagination } as any)
      .mockImplementationOnce(() => refreshPromise as any);

    await render(<HomeScreen />);
    await waitFor(() => {
      expect(screen.getByText('Product One')).toBeTruthy();
    });

    const refreshTrigger = screen.getByTestId('home-refresh-trigger');
    await fireEvent.press(refreshTrigger);

    const scroll = screen.getByTestId('home-scroll');
    fireEvent.scroll(scroll, nearBottomEvent);
    fireEvent.scroll(scroll, nearBottomEvent);

    expect(mockedListPublicProducts).toHaveBeenCalledTimes(2);

    resolveRefresh({ products: [pRefresh], pagination: singlePagePagination });

    await waitFor(() => {
      expect(screen.getByText('Refreshed Product')).toBeTruthy();
    });

    expect(mockedListPublicProducts).toHaveBeenCalledTimes(2);
  });

});
