/// <reference types="jest" />

import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import { CategoryList } from '@/components/home/CategoryList';
import { Colors } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('@/context/ThemeContext', () => ({
  useThemeColors: jest.fn(),
}));

const mockedUseThemeColors = useThemeColors as jest.MockedFunction<typeof useThemeColors>;

const sampleCategories = [
  { id: 'cat-1', label: 'Traditional Clothing', icon: 'shirt-outline' as const },
  { id: 'cat-2', label: 'Jewelry', icon: 'diamond-outline' as const },
];

describe('CategoryList', () => {
  it('applies light semantic theme colors and triggers selection', async () => {
    mockedUseThemeColors.mockReturnValue(Colors.light as any);
    const onSelectCategory = jest.fn();

    await render(
      <CategoryList
        categories={sampleCategories}
        selectedCategoryId="cat-1"
        onSelectCategory={onSelectCategory}
      />
    );

    const selectedChip = screen.getByLabelText('Traditional Clothing category');
    const unselectedChip = screen.getByLabelText('Jewelry category');

    expect(StyleSheet.flatten(selectedChip.props.style)).toMatchObject({
      backgroundColor: Colors.light.accent,
      borderColor: Colors.light.accent,
    });
    expect(StyleSheet.flatten(unselectedChip.props.style)).toMatchObject({
      backgroundColor: Colors.light.backgroundElement,
      borderColor: Colors.light.border,
    });

    await fireEvent.press(unselectedChip);
    expect(onSelectCategory).toHaveBeenCalledWith('cat-2');
  });

  it('applies dark semantic theme colors for selected and unselected chips', async () => {
    mockedUseThemeColors.mockReturnValue(Colors.dark as any);

    await render(
      <CategoryList
        categories={sampleCategories}
        selectedCategoryId="cat-2"
        onSelectCategory={jest.fn()}
      />
    );

    const selectedChip = screen.getByLabelText('Jewelry category');
    const unselectedChip = screen.getByLabelText('Traditional Clothing category');

    expect(StyleSheet.flatten(selectedChip.props.style)).toMatchObject({
      backgroundColor: Colors.dark.accent,
      borderColor: Colors.dark.accent,
    });
    expect(StyleSheet.flatten(unselectedChip.props.style)).toMatchObject({
      backgroundColor: Colors.dark.backgroundElement,
      borderColor: Colors.dark.border,
    });
  });
});
