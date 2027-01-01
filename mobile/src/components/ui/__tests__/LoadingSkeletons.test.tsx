/// <reference types="jest" />

import { render, screen } from '@testing-library/react-native';
import React from 'react';

import {
  ArtisanDashboardSkeleton,
  ArtisanOrdersSkeleton,
  CategoryListSkeleton,
  ProductDetailSkeleton,
  ProductGridSkeleton,
} from '@/components/ui/LoadingSkeletons';
import { Colors } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';

jest.mock('@/context/ThemeContext', () => ({
  useThemeColors: jest.fn(),
}));

const mockedUseThemeColors = useThemeColors as jest.MockedFunction<typeof useThemeColors>;

describe('LoadingSkeletons', () => {
  it('renders ProductGridSkeleton with title and accessible label in light theme', async () => {
    mockedUseThemeColors.mockReturnValue(Colors.light as any);

    await render(
      <ProductGridSkeleton
        title="Loading Ethiopian Crafts..."
        count={4}
        testID="home-products-skeleton"
      />
    );

    expect(screen.getByTestId('home-products-skeleton')).toBeTruthy();
    expect(screen.getByText('Loading Ethiopian Crafts...')).toBeTruthy();
    expect(screen.getByLabelText('Loading Ethiopian Crafts...')).toBeTruthy();
  });

  it('renders CategoryListSkeleton in dark theme', async () => {
    mockedUseThemeColors.mockReturnValue(Colors.dark as any);

    await render(<CategoryListSkeleton count={4} testID="home-categories-skeleton" />);

    expect(
      screen.getByTestId('home-categories-skeleton', { includeHiddenElements: true })
    ).toBeTruthy();
  });

  it('renders ProductDetailSkeleton with accessible status text', async () => {
    mockedUseThemeColors.mockReturnValue(Colors.light as any);

    await render(<ProductDetailSkeleton testID="product-detail-skeleton" />);

    expect(screen.getByTestId('product-detail-skeleton')).toBeTruthy();
    expect(screen.getByText('Loading Craft Details')).toBeTruthy();
  });

  it('renders ArtisanDashboardSkeleton with accessible status text', async () => {
    mockedUseThemeColors.mockReturnValue(Colors.dark as any);

    await render(<ArtisanDashboardSkeleton testID="artisan-products-skeleton" />);

    expect(screen.getByTestId('artisan-products-skeleton')).toBeTruthy();
    expect(screen.getByText('Loading your shop products...')).toBeTruthy();
  });

  it('renders ArtisanOrdersSkeleton with accessible status text', async () => {
    mockedUseThemeColors.mockReturnValue(Colors.light as any);

    await render(<ArtisanOrdersSkeleton testID="artisan-orders-skeleton" />);

    expect(screen.getByTestId('artisan-orders-skeleton')).toBeTruthy();
    expect(screen.getByText('Loading your orders...')).toBeTruthy();
  });
});
