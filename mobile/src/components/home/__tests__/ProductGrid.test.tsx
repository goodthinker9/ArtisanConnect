/// <reference types="jest" />

import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import { ProductGrid } from '@/components/home/ProductGrid';
import { Colors } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';

jest.mock('@/components/home/ProductCard', () => ({
  ProductCard: () => null,
}));

jest.mock('@/context/ThemeContext', () => ({
  useThemeColors: jest.fn(),
}));

const mockedUseThemeColors = useThemeColors as jest.MockedFunction<typeof useThemeColors>;

describe('ProductGrid theme-aware badges', () => {
  it('uses light semantic colors for badgePill', async () => {
    mockedUseThemeColors.mockReturnValue(Colors.light as any);

    await render(
      <ProductGrid
        title="Featured Products"
        badgeLabel="8 items"
        products={[]}
        isFavorite={jest.fn(() => false)}
        onToggleFavorite={jest.fn()}
        onPressProduct={jest.fn()}
      />
    );

    expect(StyleSheet.flatten(screen.getByTestId('product-grid-badge').props.style)).toMatchObject({
      backgroundColor: Colors.light.successSoft,
    });
    expect(
      StyleSheet.flatten(screen.getByTestId('product-grid-badge-text').props.style)
    ).toMatchObject({
      color: Colors.light.secondaryAccent,
    });
  });

  it('uses dark semantic colors for badgePill and reset button', async () => {
    mockedUseThemeColors.mockReturnValue(Colors.dark as any);
    const onResetFilters = jest.fn();

    await render(
      <ProductGrid
        title="Featured Products"
        badgeLabel="8 items"
        products={[]}
        isFavorite={jest.fn(() => false)}
        onToggleFavorite={jest.fn()}
        onPressProduct={jest.fn()}
        onResetFilters={onResetFilters}
      />
    );

    expect(StyleSheet.flatten(screen.getByTestId('product-grid-badge').props.style)).toMatchObject({
      backgroundColor: Colors.dark.successSoft,
    });
    expect(
      StyleSheet.flatten(screen.getByTestId('product-grid-badge-text').props.style)
    ).toMatchObject({
      color: Colors.dark.secondaryAccent,
    });

    const resetButton = screen.getByLabelText('Clear active filters');
    expect(StyleSheet.flatten(resetButton.props.style)).toMatchObject({
      backgroundColor: Colors.dark.accent,
    });
    await fireEvent.press(resetButton);
    expect(onResetFilters).toHaveBeenCalledTimes(1);
  });
});
