/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import React from 'react';

import HomeScreen from '@/app/(tabs)/index';

jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    navigate: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: jest.fn(() => false),
  },
  useFocusEffect: jest.fn(),
}));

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

jest.mock('@/services/publicArtisansApi', () => ({
  listPublicArtisans: jest.fn(),
  formatPublicArtisansError: jest.fn((err: unknown) => String(err)),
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

import { useCart } from '@/context/CartContext';
import { useFavorites } from '@/context/FavoritesContext';
import { useNotifications } from '@/context/NotificationsContext';
import { listPublicCategories } from '@/services/categoriesApi';
import { formatCatalogError, listPublicProducts, toProductCardItem } from '@/services/productsApi';
import { formatPublicArtisansError, listPublicArtisans } from '@/services/publicArtisansApi';

jest.setTimeout(20000);

describe('HomeScreen Verified Ethiopian Artisans', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    (useCart as jest.Mock).mockReturnValue({ totalQuantity: 0 });
    (useFavorites as jest.Mock).mockReturnValue({
      isFavorite: jest.fn(() => false),
      toggleFavorite: jest.fn(),
    });
    (useNotifications as jest.Mock).mockReturnValue({ unreadCount: 0 });
    (listPublicCategories as jest.Mock).mockResolvedValue({
      categories: [],
      pagination: { page: 1, limit: 50, total: 0, total_pages: 0 },
    });
    (listPublicArtisans as jest.Mock).mockResolvedValue({
      artisans: [
        {
          id: 'art-1',
          business_name: 'Shiro Meda',
          slug: 'shiro-meda',
          craft_specialty: 'Handwoven Textiles',
          region: 'Addis Ababa',
          city: 'Dessie',
          profile_image_url: null,
          representative_product_image_url: null,
          is_accepting_orders: true,
        },
        {
          id: 'art-2',
          business_name: 'Kechene Pottery',
          slug: 'kechene-pottery',
          craft_specialty: 'Pottery & Ceramics',
          region: 'Addis Ababa',
          city: 'Kechene',
          profile_image_url: null,
          representative_product_image_url: null,
          is_accepting_orders: true,
        },
        {
          id: 'art-3',
          business_name: 'Dorze Weavers',
          slug: 'dorze-weavers',
          craft_specialty: 'Traditional Clothing',
          region: 'South Ethiopia',
          city: 'Arba Minch',
          profile_image_url: null,
          representative_product_image_url: null,
          is_accepting_orders: true,
        },
      ],
      pagination: { page: 1, limit: 50, total: 3, total_pages: 1 },
    });
    (formatPublicArtisansError as jest.Mock).mockImplementation((err: unknown) => String(err));
    (formatCatalogError as jest.Mock).mockImplementation((err: unknown) => String(err));
    (toProductCardItem as jest.Mock).mockImplementation((product: any) => ({
      id: product.id,
      name: product.name,
      artisanName: product.artisan?.business_name ?? '',
      priceEtb: product.base_price_etb ?? 0,
      image: product.primary_image?.image_url ?? null,
      imageAlt: product.name,
      inStock: true,
    }));
  });

  afterEach(() => {
    cleanup();
  });

  it('deduplicates artisans from loaded products and configures horizontal scrolling', async () => {
    const products = [
      {
        id: 'p1',
        name: 'Product One',
        artisan: {
          id: 'art-1',
          business_name: 'Shiro Meda',
          city: 'Dessie',
          region: 'Addis Ababa',
          profile_image_url: null,
        },
        category: { id: 'cat-1', name: 'Handwoven Textiles', slug: 'handwoven-textiles' },
        base_price_etb: 1200,
        primary_image: { image_url: 'http://img/p1' },
        images: [],
      },
      {
        id: 'p2',
        name: 'Product Two',
        artisan: {
          id: 'art-1',
          business_name: 'Shiro Meda',
          city: 'Dessie',
          region: 'Addis Ababa',
          profile_image_url: null,
        },
        category: { id: 'cat-2', name: 'Leather Crafts', slug: 'leather-crafts' },
        base_price_etb: 1350,
        primary_image: { image_url: 'http://img/p2' },
        images: [],
      },
      {
        id: 'p3',
        name: 'Product Three',
        artisan: {
          id: 'art-2',
          business_name: 'Kechene Pottery',
          city: 'Kechene',
          region: 'Addis Ababa',
          profile_image_url: null,
        },
        category: { id: 'cat-3', name: 'Pottery & Ceramics', slug: 'pottery-ceramics' },
        base_price_etb: 900,
        primary_image: { image_url: 'http://img/p3' },
        images: [],
      },
      {
        id: 'p4',
        name: 'Product Four',
        artisan: {
          id: 'art-3',
          business_name: 'Dorze Weavers',
          city: 'Arba Minch',
          region: 'South Ethiopia',
          profile_image_url: null,
        },
        category: { id: 'cat-4', name: 'Traditional Clothing', slug: 'traditional-clothing' },
        base_price_etb: 2500,
        primary_image: { image_url: 'http://img/p4' },
        images: [],
      },
    ];

    (listPublicProducts as jest.Mock).mockResolvedValue({
      products,
      pagination: { page: 1, limit: 12, total: 4, total_pages: 1 },
    });

    await render(<HomeScreen />);

    await waitFor(() => {
      expect(screen.getByText('Verified Ethiopian Artisans')).toBeTruthy();
    });

    const horizontalScroll = screen.getByTestId('artisan-horizontal-scroll');
    expect(horizontalScroll.props.horizontal).toBe(true);
    expect(horizontalScroll.props.nestedScrollEnabled).toBe(true);
    expect(horizontalScroll.props.directionalLockEnabled).toBe(true);

    expect(
      screen.getAllByLabelText('Shiro Meda, Handwoven Textiles, Dessie, Addis Ababa')
    ).toHaveLength(1);
    expect(
      screen.getByLabelText('Kechene Pottery, Pottery & Ceramics, Kechene, Addis Ababa')
    ).toBeTruthy();
    expect(
      screen.getByLabelText('Dorze Weavers, Traditional Clothing, Arba Minch, South Ethiopia')
    ).toBeTruthy();

    fireEvent.press(
      screen.getByLabelText('Kechene Pottery, Pottery & Ceramics, Kechene, Addis Ababa')
    );
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/artisan-shop/[id]',
      params: { id: 'art-2' },
    });
  });
});
