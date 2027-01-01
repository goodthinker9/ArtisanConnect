/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import ExploreScreen from '@/app/(tabs)/explore';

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

jest.mock('@/context/FavoritesContext', () => ({
  useFavorites: jest.fn(),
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

import { useFavorites } from '@/context/FavoritesContext';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';
import { listPublicCategories } from '@/services/categoriesApi';
import { formatCatalogError, listPublicProducts, toProductCardItem } from '@/services/productsApi';

const mockedUseFavorites = useFavorites as jest.MockedFunction<typeof useFavorites>;
const mockedUseThemeContext = useThemeContext as jest.MockedFunction<typeof useThemeContext>;
const mockedUseThemeColors = useThemeColors as jest.MockedFunction<typeof useThemeColors>;
const mockedListPublicCategories = listPublicCategories as jest.MockedFunction<typeof listPublicCategories>;
const mockedListPublicProducts = listPublicProducts as jest.MockedFunction<typeof listPublicProducts>;
const mockedFormatCatalogError = formatCatalogError as jest.MockedFunction<typeof formatCatalogError>;
const mockedToProductCardItem = toProductCardItem as jest.MockedFunction<typeof toProductCardItem>;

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
  background: '#171512',
  backgroundElement: '#24201A',
  backgroundSelected: '#2F2A23',
  text: '#F4EFE4',
  textSecondary: '#C8C0B2',
  accent: '#D47A56',
  secondaryAccent: '#6FA08F',
  border: '#3A342C',
};

beforeEach(() => {
  jest.useRealTimers();
  jest.resetAllMocks();
  mockedUseFavorites.mockReturnValue({
    isFavorite: jest.fn(() => false),
    toggleFavorite: jest.fn(),
  } as any);
  mockedUseThemeContext.mockReturnValue({
    preference: 'system',
    setPreference: jest.fn(async () => {}),
    resolvedTheme: 'light',
    isThemeReady: true,
  } as any);
  mockedUseThemeColors.mockReturnValue(lightColors as any);
  mockedListPublicCategories.mockResolvedValue({
    categories: [],
    pagination: { page: 1, limit: 50, total: 0, total_pages: 0 },
  } as any);
  mockedListPublicProducts.mockReset();
  mockedListPublicProducts.mockResolvedValue({
    products: [],
    pagination: { page: 1, limit: 12, total: 0, total_pages: 0 },
  } as any);
  mockedFormatCatalogError.mockImplementation((err: unknown) => String(err));
  mockedToProductCardItem.mockImplementation((product: any) => ({
    id: product.id,
    name: product.name,
    artisanName: product.artisan?.business_name ?? '',
    priceEtb: product.base_price_etb ?? 0,
    image: product.primary_image?.image_url ?? null,
    imageAlt: product.name,
    inStock: true,
  }));
  (router.push as jest.Mock).mockClear();
});

afterEach(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  try {
    jest.runOnlyPendingTimers();
  } catch {
    // ignore
  }
  cleanup();
  jest.useRealTimers();
});

describe('ExploreScreen light mode', () => {
  it('renders header and empty state in light mode', async () => {
    await render(<ExploreScreen />);
    await waitFor(() => {
      expect(screen.getByText('Explore Crafts')).toBeTruthy();
    });
  });

  it('renders products and navigates on press', async () => {
    const p1 = makeProduct('p1', 'Product One');
    mockedListPublicProducts.mockResolvedValueOnce({
      products: [p1],
      pagination: pageOnePagination,
    } as any);

    await render(<ExploreScreen />);
    await waitFor(() => {
      expect(screen.getByText('Product One')).toBeTruthy();
    });

    const card = screen.getByLabelText('Product One, 100 ETB, by Artisan');
    fireEvent.press(card);
    expect(router.push).toHaveBeenCalled();
  });
});

describe('ExploreScreen dark mode', () => {
  it('renders in dark mode', async () => {
    mockedUseThemeColors.mockReturnValue(darkColors as any);
    mockedUseThemeContext.mockReturnValue({
      preference: 'dark',
      setPreference: jest.fn(async () => {}),
      resolvedTheme: 'dark',
      isThemeReady: true,
    } as any);

    await render(<ExploreScreen />);
    await waitFor(() => {
      expect(screen.getByText('Explore Crafts')).toBeTruthy();
    });
  });
});

describe('ExploreScreen search, filters, sort', () => {
  it('commits search after debounce', async () => {
    jest.useFakeTimers();
    await render(<ExploreScreen />);
    const input = screen.getByLabelText('Search products and artisans');
    fireEvent.changeText(input, 'basket');
    jest.advanceTimersByTime(400);
    await waitFor(() => {
      expect(mockedListPublicProducts).toHaveBeenCalled();
    });
    jest.useRealTimers();
  });

  it('selects a category', async () => {
    mockedListPublicCategories.mockResolvedValueOnce({
      categories: [{ id: 'cat-1', name: 'Crafts', slug: 'crafts', icon_name: null }],
      pagination: { page: 1, limit: 50, total: 1, total_pages: 1 },
    } as any);
    await render(<ExploreScreen />);
    await waitFor(() => {
      expect(screen.getByText('Crafts')).toBeTruthy();
    });
    fireEvent.press(screen.getByLabelText('Crafts category'));
  });

  it('changes sort', async () => {
    await render(<ExploreScreen />);
    await waitFor(() => {
      expect(screen.getByText('Price: Low–High')).toBeTruthy();
    });
    fireEvent.press(screen.getByText('Price: Low–High'));
  });

  it('defaults to newest_images_first and keeps Newest sort selectable', async () => {
    await render(<ExploreScreen />);
    await waitFor(() => {
      expect(mockedListPublicProducts).toHaveBeenCalledWith(
        expect.objectContaining({ sort: 'newest_images_first' }),
        expect.any(Object)
      );
    });

    expect(screen.getByText('Featured')).toBeTruthy();
    expect(screen.getByText('Newest')).toBeTruthy();

    fireEvent.press(screen.getByText('Newest'));
    await waitFor(() => {
      expect(mockedListPublicProducts).toHaveBeenCalledWith(
        expect.objectContaining({ sort: 'newest' }),
        expect.any(Object)
      );
    });
  });
});

describe('ExploreScreen loading, empty, error', () => {
  it('shows loading state', async () => {
    let resolve: any;
    mockedListPublicProducts.mockImplementationOnce(
      () => new Promise((r) => { resolve = r; })
    );
    await render(<ExploreScreen />);
    expect(screen.getByText('Searching Catalog...')).toBeTruthy();
    resolve({ products: [], pagination: { page: 1, limit: 12, total: 0, total_pages: 0 } });
  });

  it('shows empty state via ProductGrid', async () => {
    await render(<ExploreScreen />);
    await waitFor(() => {
      expect(screen.getByText('No published products matched your search or filters.')).toBeTruthy();
    });
  });

  it('shows error state', async () => {
    mockedListPublicProducts.mockRejectedValueOnce(new Error('boom'));
    await render(<ExploreScreen />);
    await waitFor(() => {
      expect(screen.getByText('Could Not Load Crafts')).toBeTruthy();
    });
  });
});
