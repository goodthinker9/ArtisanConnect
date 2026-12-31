/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import React from 'react';

import ArtisanOrdersScreen from '@/app/artisan/orders';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('expo-router', () => {
  const React = require('react');
  return {
    router: {
      push: jest.fn(),
      replace: jest.fn(),
      back: jest.fn(),
      canGoBack: jest.fn(() => false),
    },
    useFocusEffect: (cb: any) => {
      React.useEffect(() => cb(), []);
    },
    useLocalSearchParams: () => ({}),
    Href: undefined,
  };
});

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children, ...props }: any) => {
    const React = require('react');
    return React.createElement('View', props, children);
  },
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/components/home/TibebAccentStrip', () => ({
  TibebAccentStrip: () => null,
}));

jest.mock('@/components/orders/OrderStatusBadge', () => ({
  OrderStatusBadge: ({ status }: any) => {
    const React = require('react');
    return React.createElement('Text', null, `Status: ${status}`);
  },
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/context/ThemeContext', () => ({
  useThemeContext: jest.fn(),
  useThemeColors: jest.fn(),
}));

jest.mock('@/context/NotificationsContext', () => ({
  useNotifications: jest.fn(() => ({ unreadCount: 0 })),
}));

jest.mock('@/services/artisanOrdersApi', () => ({
  listArtisanOrders: jest.fn(),
}));

jest.mock('@/services/artisanProductsApi', () => ({
  ...jest.requireActual('@/services/artisanProductsApi'),
  isEligibleArtisanShopUser: jest.fn(() => true),
}));

import { useAuth } from '@/context/AuthContext';
import { useNotifications } from '@/context/NotificationsContext';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';
import { listArtisanOrders } from '@/services/artisanOrdersApi';
import { isEligibleArtisanShopUser } from '@/services/artisanProductsApi';
import { router } from 'expo-router';

const mockedUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockedUseNotifications = useNotifications as jest.MockedFunction<typeof useNotifications>;
const mockedUseThemeContext = useThemeContext as jest.MockedFunction<typeof useThemeContext>;
const mockedUseThemeColors = useThemeColors as jest.MockedFunction<typeof useThemeColors>;
const mockedListOrders = listArtisanOrders as jest.MockedFunction<typeof listArtisanOrders>;
const mockedIsEligible = isEligibleArtisanShopUser as jest.MockedFunction<typeof isEligibleArtisanShopUser>;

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
  ...lightColors,
  background: '#171512',
  backgroundElement: '#24201A',
  backgroundSelected: '#2F2A23',
  text: '#F4EFE4',
  textSecondary: '#C8C0B2',
  accent: '#D47A56',
  secondaryAccent: '#6FA08F',
  border: '#3A342C',
};

function setTheme(colors: any, resolvedTheme: 'light' | 'dark') {
  mockedUseThemeColors.mockReturnValue(colors);
  mockedUseThemeContext.mockReturnValue({
    preference: resolvedTheme,
    setPreference: jest.fn(),
    resolvedTheme,
    isThemeReady: true,
  } as any);
}

const baseUser = {
  id: 'user-1',
  email: 'artisan@example.com',
  full_name: 'Artisan User',
  role: 'artisan',
  account_status: 'active',
  phone_number: null,
  created_at: '2026-01-01T00:00:00.000Z',
};

const baseProfile = {
  id: 'profile-1',
  user_id: 'user-1',
  business_name: 'Test Shop',
  slug: 'test-shop',
  craft_specialty: 'Weaving',
  bio: null,
  region: 'Addis Ababa',
  city: 'Gullele',
  profile_image_bucket: 'bucket',
  profile_image_path: null,
  profile_image_metadata: {},
  verification_status: 'approved' as const,
  is_accepting_orders: false,
  verified_at: '2026-01-01T00:00:00.000Z',
  verified_by: 'admin-1',
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

const sampleOrder = {
  id: 'order-1',
  order_reference: 'ORD-001',
  order_status: 'pending',
  placed_at: '2026-01-01T00:00:00.000Z',
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
  delivery_status: 'pending',
  own_item_count: 2,
  first_own_product_name: 'Woven Basket',
};

const orderListResult = {
  items: [sampleOrder],
  page: 1,
  limit: 20,
  total: 1,
};

function setEligibleAuth() {
  mockedUseAuth.mockReturnValue({
    isAuthenticated: true,
    user: baseUser,
    artisanProfile: baseProfile,
    accessToken: 'test-token',
  } as any);
}

function setRestrictedAuth() {
  mockedUseAuth.mockReturnValue({
    isAuthenticated: true,
    user: { ...baseUser, role: 'customer' },
    artisanProfile: null,
    accessToken: 'test-token',
  } as any);
}

beforeEach(() => {
  jest.resetAllMocks();
  setEligibleAuth();
  mockedIsEligible.mockReturnValue(true);
  mockedUseNotifications.mockReturnValue({ unreadCount: 0 } as any);
  setTheme(lightColors, 'light');
  mockedListOrders.mockResolvedValue({ ...orderListResult, items: [{ ...sampleOrder }] } as any);
  (router.canGoBack as jest.Mock).mockReturnValue(false);
});

afterEach(() => {
  cleanup();
});

describe('ArtisanOrdersScreen', () => {
  it('renders in light theme', async () => {
    await render(<ArtisanOrdersScreen />);
    await waitFor(() => expect(screen.getByText('Artisan Orders')).toBeTruthy());
    const flattened = StyleSheet.flatten(screen.getByTestId('artisan-orders-screen').props.style);
    expect(flattened.backgroundColor).toBe(lightColors.background);
  });

  it('renders in dark theme', async () => {
    setTheme(darkColors, 'dark');
    await render(<ArtisanOrdersScreen />);
    await waitFor(() => expect(screen.getByText('Artisan Orders')).toBeTruthy());
    const flattened = StyleSheet.flatten(screen.getByTestId('artisan-orders-screen').props.style);
    expect(flattened.backgroundColor).toBe(darkColors.background);
  });

  it('redirects when unauthenticated', async () => {
    mockedUseAuth.mockReturnValue({ isAuthenticated: false, user: null, artisanProfile: null, accessToken: null } as any);
    await render(<ArtisanOrdersScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'));
  });

  it('shows restricted access', async () => {
    setRestrictedAuth();
    mockedIsEligible.mockReturnValue(false);
    await render(<ArtisanOrdersScreen />);
    await waitFor(() => expect(screen.getByText('Approved Artisan Access Required')).toBeTruthy());
  });

  it('shows loading state', async () => {
    mockedListOrders.mockReturnValue(new Promise(() => {}) as any);
    await render(<ArtisanOrdersScreen />);
    await waitFor(() => expect(screen.getByText('Loading your orders...')).toBeTruthy());
  });

  it('shows load error and retries', async () => {
    mockedListOrders.mockRejectedValueOnce(new Error('network'));
    await render(<ArtisanOrdersScreen />);
    await waitFor(() => expect(screen.getByText('Could Not Load Orders')).toBeTruthy());
    mockedListOrders.mockResolvedValue({ ...orderListResult, items: [{ ...sampleOrder }] } as any);
    fireEvent.press(screen.getByText('Retry'));
    await waitFor(() => expect(screen.getByText('ORD-001')).toBeTruthy());
  });

  it('shows empty state', async () => {
    mockedListOrders.mockResolvedValue({ items: [], page: 1, limit: 20, total: 0 } as any);
    await render(<ArtisanOrdersScreen />);
    await waitFor(() => expect(screen.getByText('No orders found')).toBeTruthy());
  });

  it('renders order card', async () => {
    await render(<ArtisanOrdersScreen />);
    await waitFor(() => expect(screen.getByText('ORD-001')).toBeTruthy());
    expect(screen.getByText('Status: pending')).toBeTruthy();
    expect(screen.getByText('Woven Basket')).toBeTruthy();
  });

  it('filters by order status chip', async () => {
    await render(<ArtisanOrdersScreen />);
    await waitFor(() => expect(screen.getByText('ORD-001')).toBeTruthy());
    fireEvent.press(screen.getByText('Confirmed'));
    await waitFor(() => expect(mockedListOrders).toHaveBeenCalled());
  });

  it('filters by fulfillment status chip', async () => {
    await render(<ArtisanOrdersScreen />);
    await waitFor(() => expect(screen.getByText('ORD-001')).toBeTruthy());
    fireEvent.press(screen.getByText('Accepted'));
    await waitFor(() => expect(mockedListOrders).toHaveBeenCalled());
  });

  it('searches by reference', async () => {
    await render(<ArtisanOrdersScreen />);
    await waitFor(() => expect(screen.getByText('ORD-001')).toBeTruthy());
    fireEvent.changeText(screen.getByLabelText('Search orders by reference'), 'ORD');
    await waitFor(() => expect(mockedListOrders).toHaveBeenCalled(), { timeout: 2000 });
  });

  it('refreshes orders', async () => {
    await render(<ArtisanOrdersScreen />);
    await waitFor(() => expect(screen.getByText('ORD-001')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Refresh orders'));
    await waitFor(() => expect(mockedListOrders).toHaveBeenCalled());
  });

  it('loads more orders', async () => {
    mockedListOrders
      .mockResolvedValueOnce({ items: [{ ...sampleOrder }], page: 1, limit: 20, total: 25 } as any)
      .mockResolvedValueOnce({
        items: [{ ...sampleOrder, id: 'order-2', order_reference: 'ORD-002' }],
        page: 2,
        limit: 20,
        total: 25,
      } as any);
    await render(<ArtisanOrdersScreen />);
    await waitFor(() => expect(screen.getByText('ORD-001')).toBeTruthy());
    fireEvent.press(screen.getByText('Load More Orders'));
    await waitFor(() => expect(screen.getByText('ORD-002')).toBeTruthy());
  });

  it('navigates to order detail', async () => {
    await render(<ArtisanOrdersScreen />);
    await waitFor(() => expect(screen.getByText('ORD-001')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Order ORD-001'));
    expect(router.push).toHaveBeenCalled();
  });

  it('handles back navigation', async () => {
    (router.canGoBack as jest.Mock).mockReturnValue(false);
    await render(<ArtisanOrdersScreen />);
    await waitFor(() => expect(screen.getByText('Artisan Orders')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Back to profile'));
    expect(router.replace).toHaveBeenCalledWith('/profile');
  });

  it('handles fallback navigation on restricted back', async () => {
    setRestrictedAuth();
    mockedIsEligible.mockReturnValue(false);
    await render(<ArtisanOrdersScreen />);
    await waitFor(() => expect(screen.getByText('Approved Artisan Access Required')).toBeTruthy());
    fireEvent.press(screen.getByText('Return to Profile'));
    expect(router.replace).toHaveBeenCalledWith('/profile');
  });

  it('shows notifications button, hides badge at zero, formats 99+, updates live, and navigates', async () => {
    mockedUseNotifications.mockReturnValue({ unreadCount: 0 } as any);
    const view = await render(<ArtisanOrdersScreen />);
    await waitFor(() => expect(screen.getByText('ORD-001')).toBeTruthy());

    const bell = screen.getByTestId('artisan-orders-notifications-button');
    expect(bell.props.accessibilityLabel).toBe('Notifications');
    expect(screen.queryByTestId('artisan-orders-notifications-badge')).toBeNull();

    mockedUseNotifications.mockReturnValue({ unreadCount: 5 } as any);
    await view.rerender(<ArtisanOrdersScreen />);
    expect(bell.props.accessibilityLabel).toBe('Notifications, 5 unread');
    expect(screen.getByText('5')).toBeTruthy();

    mockedUseNotifications.mockReturnValue({ unreadCount: 150 } as any);
    await view.rerender(<ArtisanOrdersScreen />);
    expect(bell.props.accessibilityLabel).toBe('Notifications, 99+ unread');
    expect(screen.getByText('99+')).toBeTruthy();

    fireEvent.press(bell);
    expect(router.push).toHaveBeenCalledWith('/notifications');
  });

  it('styles notifications button and badge with dark theme colors', async () => {
    setTheme(darkColors, 'dark');
    mockedUseNotifications.mockReturnValue({ unreadCount: 3 } as any);
    await render(<ArtisanOrdersScreen />);
    await waitFor(() => expect(screen.getByText('ORD-001')).toBeTruthy());

    expect(
      StyleSheet.flatten(screen.getByTestId('artisan-orders-notifications-button').props.style)
    ).toMatchObject({
      backgroundColor: darkColors.backgroundElement,
      borderColor: darkColors.border,
    });
    expect(
      StyleSheet.flatten(screen.getByTestId('artisan-orders-notifications-badge').props.style)
    ).toMatchObject({
      backgroundColor: darkColors.accent,
    });
  });
});
