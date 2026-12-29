/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import CheckoutScreen from '@/app/checkout';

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

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: any) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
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
  cart: { id: 'c1' },
  items: [],
  totalQuantity: 0,
  availableItemCount: 0,
  unavailableItemCount: 0,
  hasUnavailableItems: false,
  subtotalEtb: 0,
  loading: false,
  error: null,
  refreshCart: jest.fn(async () => null),
};

beforeEach(() => {
  jest.resetAllMocks();
  mockedUseAuth.mockReturnValue({ isAuthenticated: false, user: null, accessToken: null } as any);
  mockedUseCart.mockReturnValue(baseCart as any);
  mockedUseThemeContext.mockReturnValue({ preference: 'system', setPreference: jest.fn(), resolvedTheme: 'light', isThemeReady: true } as any);
  mockedUseThemeColors.mockReturnValue(lightColors as any);
});

afterEach(() => {
  cleanup();
});

describe('CheckoutScreen', () => {
  it('renders customer-required state in light mode', async () => {
    await render(<CheckoutScreen />);
    await waitFor(() => {
      expect(screen.getByText('Customer Account Required')).toBeTruthy();
    });
  });

  it('renders customer-required state in dark mode', async () => {
    mockedUseThemeColors.mockReturnValue(darkColors as any);
    mockedUseThemeContext.mockReturnValue({ preference: 'dark', setPreference: jest.fn(), resolvedTheme: 'dark', isThemeReady: true } as any);
    await render(<CheckoutScreen />);
    await waitFor(() => {
      expect(screen.getByText('Customer Account Required')).toBeTruthy();
    });
  });
});
