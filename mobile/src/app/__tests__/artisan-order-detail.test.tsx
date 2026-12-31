/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import React from 'react';

import ArtisanOrderDetailScreen from '@/app/artisan/orders/[id]';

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
    useLocalSearchParams: jest.fn(() => ({ id: '12345678-1234-1234-1234-123456789012' })),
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

jest.mock('@/components/home/SafeImage', () => ({
  SafeImage: () => null,
}));

jest.mock('@/components/orders/OrderStatusBadge', () => ({
  OrderStatusBadge: ({ status }: any) => {
    const React = require('react');
    return React.createElement('Text', null, `Status: ${status}`);
  },
}));

jest.mock('@/components/auth/AuthButton', () => ({
  AuthButton: ({ label, onPress, accessibilityLabel }: any) => {
    const React = require('react');
    return React.createElement(
      'Pressable',
      { onPress, accessibilityLabel: accessibilityLabel || label },
      React.createElement('Text', null, label)
    );
  },
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/context/ThemeContext', () => ({
  useThemeContext: jest.fn(),
  useThemeColors: jest.fn(),
}));

jest.mock('@/services/artisanOrdersApi', () => ({
  getArtisanOrder: jest.fn(),
  acceptArtisanFulfillment: jest.fn(),
  rejectArtisanFulfillment: jest.fn(),
  prepareArtisanFulfillment: jest.fn(),
  markArtisanFulfillmentReady: jest.fn(),
}));

jest.mock('@/services/artisanProductsApi', () => ({
  ...jest.requireActual('@/services/artisanProductsApi'),
  isEligibleArtisanShopUser: jest.fn(() => true),
}));

import { useAuth } from '@/context/AuthContext';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';
import {
  getArtisanOrder,
  acceptArtisanFulfillment,
  rejectArtisanFulfillment,
  prepareArtisanFulfillment,
  markArtisanFulfillmentReady,
} from '@/services/artisanOrdersApi';
import { isEligibleArtisanShopUser } from '@/services/artisanProductsApi';
import { router, useLocalSearchParams } from 'expo-router';

const mockedUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockedUseThemeContext = useThemeContext as jest.MockedFunction<typeof useThemeContext>;
const mockedUseThemeColors = useThemeColors as jest.MockedFunction<typeof useThemeColors>;
const mockedGetOrder = getArtisanOrder as jest.MockedFunction<typeof getArtisanOrder>;
const mockedAccept = acceptArtisanFulfillment as jest.MockedFunction<typeof acceptArtisanFulfillment>;
const mockedReject = rejectArtisanFulfillment as jest.MockedFunction<typeof rejectArtisanFulfillment>;
const mockedPrepare = prepareArtisanFulfillment as jest.MockedFunction<typeof prepareArtisanFulfillment>;
const mockedReady = markArtisanFulfillmentReady as jest.MockedFunction<typeof markArtisanFulfillmentReady>;
const mockedIsEligible = isEligibleArtisanShopUser as jest.MockedFunction<typeof isEligibleArtisanShopUser>;
const mockedParams = useLocalSearchParams as jest.MockedFunction<any>;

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

const sampleDetail = {
  id: '12345678-1234-1234-1234-123456789012',
  order_reference: 'ORD-001',
  order_status: 'pending',
  placed_at: '2026-01-01T00:00:00.000Z',
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
  delivery: {
    delivery_status: 'pending',
    tracking_number: 'TRK-123',
    dispatched_at: null,
    delivered_at: null,
    tracking_events: [
      {
        id: 'ev-1',
        event_status: 'dispatched',
        location: 'Addis Ababa',
        description: 'Package dispatched',
        occurred_at: '2026-01-02T00:00:00.000Z',
        created_at: '2026-01-02T00:00:00.000Z',
      },
    ],
  },
  delivery_region: 'Addis Ababa',
  delivery_city: 'Gullele',
  items: [
    {
      id: 'item-1',
      product_id: 'prod-1',
      product_variant_id: 'var-1',
      artisan_profile_id: 'profile-1',
      product_name_snapshot: 'Woven Basket',
      artisan_name_snapshot: 'Test Shop',
      variant_title_snapshot: 'Standard',
      selected_variations_snapshot: null,
      image_url_snapshot: null,
      quantity: 2,
      unit_price_etb: 100,
      line_total_etb: 200,
      fulfillment: {
        id: 'ful-1',
        fulfillment_status: 'pending',
        accepted_at: null,
        preparing_at: null,
        ready_at: null,
        rejected_at: null,
        rejection_reason: null,
        cancelled_at: null,
        cancellation_reason: null,
        fulfilled_at: null,
        events: [],
      },
    },
  ],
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
  mockedParams.mockReturnValue({ id: '12345678-1234-1234-1234-123456789012' });
  setTheme(lightColors, 'light');
  mockedGetOrder.mockResolvedValue({ ...sampleDetail } as any);
  mockedAccept.mockResolvedValue({} as any);
  mockedPrepare.mockResolvedValue({} as any);
  mockedReady.mockResolvedValue({} as any);
  mockedReject.mockResolvedValue({} as any);
  (router.canGoBack as jest.Mock).mockReturnValue(false);
});

afterEach(() => {
  cleanup();
});

describe('ArtisanOrderDetailScreen', () => {
  it('renders in light theme', async () => {
    await render(<ArtisanOrderDetailScreen />);
    await waitFor(() => expect(screen.getByText('Order Header')).toBeTruthy());
    const flattened = StyleSheet.flatten(screen.getByTestId('artisan-order-detail-screen').props.style);
    expect(flattened.backgroundColor).toBe(lightColors.background);
  });

  it('renders in dark theme', async () => {
    setTheme(darkColors, 'dark');
    await render(<ArtisanOrderDetailScreen />);
    await waitFor(() => expect(screen.getByText('Order Header')).toBeTruthy());
    const flattened = StyleSheet.flatten(screen.getByTestId('artisan-order-detail-screen').props.style);
    expect(flattened.backgroundColor).toBe(darkColors.background);
  });

  it('redirects when unauthenticated', async () => {
    mockedUseAuth.mockReturnValue({ isAuthenticated: false, user: null, artisanProfile: null, accessToken: null } as any);
    await render(<ArtisanOrderDetailScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'));
  });

  it('shows restricted access', async () => {
    setRestrictedAuth();
    mockedIsEligible.mockReturnValue(false);
    await render(<ArtisanOrderDetailScreen />);
    await waitFor(() => expect(screen.getByText('Approved Artisan Access Required')).toBeTruthy());
  });

  it('shows invalid order id', async () => {
    mockedParams.mockReturnValue({ id: 'not-a-uuid' });
    await render(<ArtisanOrderDetailScreen />);
    await waitFor(() => expect(screen.getByText('Invalid Order Link')).toBeTruthy());
  });

  it('shows loading state', async () => {
    mockedGetOrder.mockReturnValue(new Promise(() => {}) as any);
    await render(<ArtisanOrderDetailScreen />);
    await waitFor(() => expect(screen.getByText('Loading order details...')).toBeTruthy());
  });

  it('shows load error and retries', async () => {
    mockedGetOrder.mockRejectedValueOnce(new Error('network'));
    await render(<ArtisanOrderDetailScreen />);
    await waitFor(() => expect(screen.getByText('Could Not Load Order Details')).toBeTruthy());
    mockedGetOrder.mockResolvedValue({ ...sampleDetail } as any);
    fireEvent.press(screen.getByText('Retry'));
    await waitFor(() => expect(screen.getByText('Order Header')).toBeTruthy());
  });

  it('renders order detail', async () => {
    await render(<ArtisanOrderDetailScreen />);
    await waitFor(() => expect(screen.getByText('Order Header')).toBeTruthy());
    expect(screen.getByText('Woven Basket')).toBeTruthy();
    expect(screen.getByText('Delivery Information')).toBeTruthy();
  });

  it('renders delivery info and tracking', async () => {
    await render(<ArtisanOrderDetailScreen />);
    await waitFor(() => expect(screen.getByText('TRK-123')).toBeTruthy());
    expect(screen.getByText('Package dispatched')).toBeTruthy();
  });

  it('pull-to-refresh', async () => {
    await render(<ArtisanOrderDetailScreen />);
    await waitFor(() => expect(screen.getByText('Order Header')).toBeTruthy());
    // refresh button
    fireEvent.press(screen.getByLabelText('Refresh order details'));
    await waitFor(() => expect(mockedGetOrder).toHaveBeenCalled());
  });

  it('accept action and confirmation', async () => {
    await render(<ArtisanOrderDetailScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    fireEvent.press(screen.getByText('Accept'));
    await waitFor(() => expect(screen.getByText('Accept this item?')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Confirm accept'));
  });

  it('prepare action and confirmation', async () => {
    // set item to accepted status
    const acceptedDetail = {
      ...sampleDetail,
      items: [{ ...sampleDetail.items[0], fulfillment: { ...sampleDetail.items[0].fulfillment, fulfillment_status: 'accepted' } }],
    };
    mockedGetOrder.mockResolvedValue(acceptedDetail as any);
    await render(<ArtisanOrderDetailScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    fireEvent.press(screen.getByText('Mark Preparing'));
    await waitFor(() => expect(screen.getByText('Mark as preparing?')).toBeTruthy());
  });

  it('ready action and confirmation', async () => {
    const preparingDetail = {
      ...sampleDetail,
      items: [{ ...sampleDetail.items[0], fulfillment: { ...sampleDetail.items[0].fulfillment, fulfillment_status: 'preparing' } }],
    };
    mockedGetOrder.mockResolvedValue(preparingDetail as any);
    await render(<ArtisanOrderDetailScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    fireEvent.press(screen.getByText('Mark Ready'));
    await waitFor(() => expect(screen.getByText('Mark ready for shipment?')).toBeTruthy());
  });

  it('reject modal, validation, and submission', async () => {
    await render(<ArtisanOrderDetailScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    fireEvent.press(screen.getByText('Reject'));
    await waitFor(() => expect(screen.getByText('Reject this item?')).toBeTruthy());
    // submit with empty reason should show validation (button disabled); type reason
    const reasonInput = screen.getByLabelText('Rejection reason');
    fireEvent.changeText(reasonInput, 'Bad quality');
    await waitFor(() => expect(screen.getByText('11/500')).toBeTruthy());
    const submitBtn = screen.getByLabelText('Submit rejection');
    fireEvent.press(submitBtn);
    await waitFor(() => expect(mockedReject).toHaveBeenCalled());
  });

  it('shows success action message', async () => {
    mockedAccept.mockResolvedValue({} as any);
    await render(<ArtisanOrderDetailScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    fireEvent.press(screen.getByText('Accept'));
    await waitFor(() => expect(screen.getByText('Accept this item?')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Confirm accept'));
    await waitFor(() => expect(screen.getByText('Item accepted.')).toBeTruthy(), { timeout: 3000 });
  });

  it('shows failure action message', async () => {
    mockedAccept.mockRejectedValueOnce(new Error('fail'));
    await render(<ArtisanOrderDetailScreen />);
    await waitFor(() => expect(screen.getByText('Woven Basket')).toBeTruthy());
    fireEvent.press(screen.getByText('Accept'));
    await waitFor(() => expect(screen.getByText('Accept this item?')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Confirm accept'));
    await waitFor(() => expect(screen.getByText(/Could not update this item/)).toBeTruthy(), { timeout: 3000 });
  });

  it('handles back navigation', async () => {
    (router.canGoBack as jest.Mock).mockReturnValue(false);
    await render(<ArtisanOrderDetailScreen />);
    await waitFor(() => expect(screen.getByText('Order Header')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Back to artisan orders'));
    expect(router.replace).toHaveBeenCalledWith('/artisan/orders');
  });
});
