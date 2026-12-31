/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import { PromotionalBanner } from '@/components/home/PromotionalBanner';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('expo-linear-gradient', () => ({
  LinearGradient: ({ children }: any) => children,
}));

jest.mock('@/components/home/SafeImage', () => ({
  SafeImage: () => null,
}));

jest.mock('@/context/ThemeContext', () => ({
  useThemeContext: jest.fn(),
  useThemeColors: jest.fn(),
}));

import { useThemeColors, useThemeContext } from '@/context/ThemeContext';

const mockedUseThemeContext = useThemeContext as jest.MockedFunction<typeof useThemeContext>;
const mockedUseThemeColors = useThemeColors as jest.MockedFunction<typeof useThemeColors>;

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
const darkColors = { ...lightColors, background: '#171512', text: '#F4EFE4' };

beforeEach(() => {
  jest.resetAllMocks();
  mockedUseThemeContext.mockReturnValue({ preference: 'system', setPreference: jest.fn(), resolvedTheme: 'light', isThemeReady: true } as any);
  mockedUseThemeColors.mockReturnValue(lightColors as any);
});

afterEach(() => {
  cleanup();
});

describe('PromotionalBanner', () => {
  it('renders promotional content in light mode', async () => {
    const onPress = jest.fn();
    await render(<PromotionalBanner onPressExplore={onPress} />);
    await waitFor(() => {
      expect(screen.getByText('Discover Ethiopian Craftsmanship')).toBeTruthy();
      expect(screen.getByText('Explore crafts')).toBeTruthy();
    });
  });

  it('renders promotional content in dark mode', async () => {
    mockedUseThemeColors.mockReturnValue(darkColors as any);
    mockedUseThemeContext.mockReturnValue({ preference: 'dark', setPreference: jest.fn(), resolvedTheme: 'dark', isThemeReady: true } as any);
    const onPress = jest.fn();
    await render(<PromotionalBanner onPressExplore={onPress} />);
    await waitFor(() => {
      expect(screen.getByText('Discover Ethiopian Craftsmanship')).toBeTruthy();
    });
  });

  it('calls onPressExplore when CTA pressed', async () => {
    const onPress = jest.fn();
    await render(<PromotionalBanner onPressExplore={onPress} />);
    await waitFor(() => {
      expect(screen.getByLabelText('Explore crafts')).toBeTruthy();
    });
    fireEvent.press(screen.getByLabelText('Explore crafts'));
    expect(onPress).toHaveBeenCalled();
  });
});
