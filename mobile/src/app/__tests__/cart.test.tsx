/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import CartScreen from '@/app/cart';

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

jest.mock('@/context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/context/CartContext', () => ({
  useCart: jest.fn(),
}));

jest.mock('@/context/ThemeContext', () => ({
  useThemeContext: jest.fn(),
  useThemeColors: jest.fn(),
}));

import { useAuth } from '@/context/AuthContext';
import { useCart } from '@/context/CartContext';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';

const mockedUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockedUseCart = useCart as jest.MockedFunction<typeof useCart>;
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

const baseCart = {
  items: [],
  totalQuantity: 0,
  availableItemCount: 0,
  unavailableItemCount: 0,
  hasUnavailableItems: false,
  subtotalEtb: 0,
  loading: false,
  refreshing: false,
  error: null,
  clearingCart: false,
  isItemPending: jest.fn(() => false),
  refreshCart: jest.fn(async () => {}),
  updateItemQuantity: jest.fn(async () => ({ ok: true, message: 'ok' })),
  removeItem: jest.fn(async () => ({ ok: true, message: 'ok' })),
  clearCart: jest.fn(async () => ({ ok: true, message: 'ok' })),
};

beforeEach(() => {
  jest.resetAllMocks();
  mockedUseAuth.mockReturnValue({ isAuthenticated: true, user: { role: 'customer' } } as any);
  mockedUseCart.mockReturnValue(baseCart as any);
  mockedUseThemeContext.mockReturnValue({ preference: 'system', setPreference: jest.fn(), resolvedTheme: 'light', isThemeReady: true } as any);
  mockedUseThemeColors.mockReturnValue(lightColors as any);
});

afterEach(() => {
  cleanup();
});

describe('CartScreen', () => {
  it('renders empty cart in light mode', async () => {
    await render(<CartScreen />);
    await waitFor(() => {
      expect(screen.getByText('Your Cart is Empty')).toBeTruthy();
    });
  });

  it('renders empty cart in dark mode', async () => {
    mockedUseThemeColors.mockReturnValue(darkColors as any);
    mockedUseThemeContext.mockReturnValue({ preference: 'dark', setPreference: jest.fn(), resolvedTheme: 'dark', isThemeReady: true } as any);
    await render(<CartScreen />);
    await waitFor(() => {
      expect(screen.getByText('Your Cart is Empty')).toBeTruthy();
    });
  });
});
