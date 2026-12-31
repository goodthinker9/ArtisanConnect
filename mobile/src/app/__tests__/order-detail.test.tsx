/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { Alert, Platform } from 'react-native';

import OrderDetailsScreen from '@/app/order/[id]';
import { useAuth } from '@/context/AuthContext';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';
import {
  cancelCustomerOrder,
  getCustomerOrder,
} from '@/services/ordersApi';
import { createReview, deleteReview, updateReview } from '@/services/reviewsApi';
import { CustomerOrderDetailResult } from '@/types/order';
import { CustomerReviewRecord } from '@/types/review';

const ORDER_ID_1 = '11111111-1111-4111-8111-111111111111';
const ORDER_ID_2 = '22222222-2222-4222-8222-222222222222';
const ITEM_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ITEM_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PROD_1 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const PROD_2 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

let mockParams: { id?: string } = { id: ORDER_ID_1 };

jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    navigate: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: jest.fn(() => false),
  },
  useLocalSearchParams: () => mockParams,
}));

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return {
    SafeAreaView: View,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});

jest.mock('@/components/orders/OrderPaymentSection', () => ({
  OrderPaymentSection: () => null,
}));

jest.mock('@/components/orders/OrderTrackingTimeline', () => ({
  OrderTrackingTimeline: () => null,
}));

jest.mock('@/components/home/SafeImage', () => ({
  SafeImage: () => null,
}));

jest.mock('@/components/home/TibebAccentStrip', () => ({
  TibebAccentStrip: () => null,
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/context/ThemeContext', () => ({
  useThemeContext: jest.fn(),
  useThemeColors: jest.fn(),
}));

jest.mock('@/services/ordersApi', () => ({
  ...jest.requireActual('@/services/ordersApi'),
  getCustomerOrder: jest.fn(),
  cancelCustomerOrder: jest.fn(),
}));

jest.mock('@/services/reviewsApi', () => ({
  ...jest.requireActual('@/services/reviewsApi'),
  createReview: jest.fn(),
  updateReview: jest.fn(),
  deleteReview: jest.fn(),
}));

const mockedUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockedUseThemeContext = useThemeContext as jest.MockedFunction<typeof useThemeContext>;
const mockedUseThemeColors = useThemeColors as jest.MockedFunction<typeof useThemeColors>;
const mockedGetCustomerOrder = getCustomerOrder as jest.MockedFunction<typeof getCustomerOrder>;
const mockedCancelCustomerOrder = cancelCustomerOrder as jest.MockedFunction<
  typeof cancelCustomerOrder
>;
const mockedCreateReview = createReview as jest.MockedFunction<typeof createReview>;
const mockedUpdateReview = updateReview as jest.MockedFunction<typeof updateReview>;
const mockedDeleteReview = deleteReview as jest.MockedFunction<typeof deleteReview>;

const lightColors = {
  background: '#F7F3EA',
  backgroundElement: '#FFFFFF',
  backgroundSelected: '#F3E3DA',
  text: '#292824',
  textSecondary: '#666259',
  accent: '#B85C38',
  secondaryAccent: '#244A3D',
  border: '#E4DDD0',
  error: '#B3261E',
};
const darkColors = { ...lightColors, background: '#171512', text: '#F4EFE4' };

function makeReview(overrides: Partial<CustomerReviewRecord> = {}): CustomerReviewRecord {
  return {
    id: 'rev-1',
    order_item_id: ITEM_1,
    product_id: PROD_1,
    rating: 5,
    title: 'Wonderful scarf',
    comment: 'Superb craftsmanship',
    is_visible: true,
    created_at: '2026-12-21T00:00:00.000Z',
    updated_at: '2026-12-21T00:00:00.000Z',
    ...overrides,
  };
}

function makeDetail(
  overrides?: Partial<CustomerOrderDetailResult> & {
    orderStatus?: string;
    orderId?: string;
    item1Review?: CustomerReviewRecord | null;
    item2Review?: CustomerReviewRecord | null;
  }
): CustomerOrderDetailResult {
  const orderId = overrides?.orderId ?? ORDER_ID_1;
  const status = overrides?.orderStatus ?? 'delivered';
  return {
    order: {
      id: orderId,
      order_reference: `AC-${orderId.slice(0, 6)}`,
      customer_id: 'cust-1',
      order_status: status,
      subtotal_etb: 2000,
      delivery_fee_etb: 0,
      total_etb: 2000,
      total_quantity: 2,
      currency: 'ETB',
      idempotency_key: null,
      cancellation_reason: null,
      cancelled_at: null,
      placed_at: '2026-12-20T00:00:00.000Z',
      created_at: '2026-12-20T00:00:00.000Z',
      updated_at: '2026-12-20T00:00:00.000Z',
    },
    items: [
      {
        id: ITEM_1,
        product_id: PROD_1,
        product_variant_id: 'var-1',
        artisan_profile_id: 'art-1',
        product_name_snapshot: 'Tibeb Scarf',
        artisan_name_snapshot: 'Loom Studio',
        variant_title_snapshot: 'Standard',
        selected_variations_snapshot: {},
        image_url_snapshot: null,
        quantity: 1,
        unit_price_etb: 1200,
        line_total_etb: 1200,
        review: overrides?.item1Review ?? null,
      },
      {
        id: ITEM_2,
        product_id: PROD_2,
        product_variant_id: 'var-2',
        artisan_profile_id: 'art-2',
        product_name_snapshot: 'Clay Jebena',
        artisan_name_snapshot: 'Clay Studio',
        variant_title_snapshot: 'Standard',
        selected_variations_snapshot: {},
        image_url_snapshot: null,
        quantity: 1,
        unit_price_etb: 800,
        line_total_etb: 800,
        review: overrides?.item2Review ?? null,
      },
    ],
    address: null,
    payments: [],
    delivery: null,
    tracking_events: [],
    ...overrides,
  };
}

function mockAuthenticatedCustomer(id = 'cust-1', token = 'tok-1') {
  mockedUseAuth.mockReturnValue({
    isAuthenticated: true,
    user: { id, role: 'customer', account_status: 'active', full_name: 'Buyer' },
    accessToken: token,
  } as any);
}

beforeEach(() => {
  jest.resetAllMocks();
  mockParams = { id: ORDER_ID_1 };
  mockedUseAuth.mockReturnValue({ isAuthenticated: false, user: null, accessToken: null } as any);
  mockedUseThemeContext.mockReturnValue({
    preference: 'system',
    setPreference: jest.fn(),
    resolvedTheme: 'light',
    isThemeReady: true,
  } as any);
  mockedUseThemeColors.mockReturnValue(lightColors as any);
});

afterEach(() => {
  cleanup();
});

describe('OrderDetailsScreen', () => {
  it('renders sign-in required in light mode', async () => {
    await render(<OrderDetailsScreen />);
    await waitFor(() => {
      expect(screen.getByText('Sign In Required')).toBeTruthy();
    });
  });

  it('renders sign-in required in dark mode', async () => {
    mockedUseThemeColors.mockReturnValue(darkColors as any);
    mockedUseThemeContext.mockReturnValue({
      preference: 'dark',
      setPreference: jest.fn(),
      resolvedTheme: 'dark',
      isThemeReady: true,
    } as any);
    await render(<OrderDetailsScreen />);
    await waitFor(() => {
      expect(screen.getByText('Sign In Required')).toBeTruthy();
    });
  });

  it('shows Write Review on delivered items when order has no existing reviews', async () => {
    mockAuthenticatedCustomer();
    mockedGetCustomerOrder.mockResolvedValueOnce(makeDetail());

    await render(<OrderDetailsScreen />);

    await waitFor(() => expect(screen.getByTestId(`write-review-${ITEM_1}`)).toBeTruthy());
    expect(screen.getByTestId(`write-review-${ITEM_2}`)).toBeTruthy();
    expect(screen.queryByTestId(`edit-review-${ITEM_1}`)).toBeNull();
    expect(screen.queryByTestId(`delete-review-${ITEM_1}`)).toBeNull();
  });

  it('hydrates existing reviews for one or multiple items and prepopulates Edit modal correctly', async () => {
    mockAuthenticatedCustomer();
    const rev1 = makeReview({ id: 'rev-1', order_item_id: ITEM_1, rating: 5, title: 'Scarf review' });
    const rev2 = makeReview({
      id: 'rev-2',
      order_item_id: ITEM_2,
      product_id: PROD_2,
      rating: 4,
      title: 'Jebena review',
      comment: 'Solid clay',
    });
    mockedGetCustomerOrder.mockResolvedValueOnce(
      makeDetail({ item1Review: rev1, item2Review: rev2 })
    );

    await render(<OrderDetailsScreen />);

    await waitFor(() => expect(screen.getByText('Reviewed (5/5)')).toBeTruthy());
    expect(screen.getByText('Reviewed (4/5)')).toBeTruthy();
    expect(screen.getByTestId(`edit-review-${ITEM_1}`)).toBeTruthy();
    expect(screen.getByTestId(`delete-review-${ITEM_1}`)).toBeTruthy();
    expect(screen.getByTestId(`edit-review-${ITEM_2}`)).toBeTruthy();
    expect(screen.getByTestId(`delete-review-${ITEM_2}`)).toBeTruthy();
    expect(screen.queryByTestId(`write-review-${ITEM_1}`)).toBeNull();

    // Open edit modal for item 2 and verify item 2's review is pre-populated
    await act(async () => {
      fireEvent.press(screen.getByTestId(`edit-review-${ITEM_2}`));
    });
    await waitFor(() => expect(screen.getByTestId('review-form-modal')).toBeTruthy());
    await waitFor(() => {
      expect(screen.getByTestId('review-title-input').props.value).toBe('Jebena review');
      expect(screen.getByTestId('review-comment-input').props.value).toBe('Solid clay');
    });
  });

  it('hides review actions for non-delivered orders even if payload includes a review', async () => {
    mockAuthenticatedCustomer();
    mockedGetCustomerOrder.mockResolvedValueOnce(
      makeDetail({ orderStatus: 'shipped', item1Review: makeReview() })
    );

    await render(<OrderDetailsScreen />);

    await waitFor(() => expect(screen.getByText('Tibeb Scarf')).toBeTruthy());
    expect(screen.queryByTestId(`write-review-${ITEM_1}`)).toBeNull();
    expect(screen.queryByTestId(`edit-review-${ITEM_1}`)).toBeNull();
    expect(screen.queryByTestId(`delete-review-${ITEM_1}`)).toBeNull();
  });

  it('supports create -> edit -> delete lifecycle and keeps UI state synchronized', async () => {
    const originalOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
      const del = buttons?.find((b) => b.style === 'destructive');
      del?.onPress?.();
    });

    try {
      mockAuthenticatedCustomer();
      mockedGetCustomerOrder.mockResolvedValueOnce(makeDetail());
      mockedCreateReview.mockResolvedValueOnce(
        makeReview({ id: 'rev-new', rating: 4, title: 'Nice', comment: 'Good buy' })
      );
      mockedUpdateReview.mockResolvedValueOnce(
        makeReview({ id: 'rev-new', rating: 5, title: 'Updated!', comment: 'Even better' })
      );
      mockedDeleteReview.mockResolvedValueOnce({ deleted_review_id: 'rev-new' });

      await render(<OrderDetailsScreen />);
      await waitFor(() => expect(screen.getByTestId(`write-review-${ITEM_1}`)).toBeTruthy());

      // Create
      await act(async () => {
        fireEvent.press(screen.getByTestId(`write-review-${ITEM_1}`));
      });
      await waitFor(() => expect(screen.getByTestId('review-form-modal')).toBeTruthy());
      await act(async () => {
        fireEvent.press(screen.getByTestId('review-star-4'));
        fireEvent.changeText(screen.getByTestId('review-title-input'), 'Nice');
        fireEvent.changeText(screen.getByTestId('review-comment-input'), 'Good buy');
      });
      await act(async () => {
        fireEvent.press(screen.getByTestId('review-submit-button'));
      });
      await waitFor(() => expect(screen.getByText('Reviewed (4/5)')).toBeTruthy());
      expect(mockedCreateReview).toHaveBeenCalledTimes(1);

      // Edit
      await act(async () => {
        fireEvent.press(screen.getByTestId(`edit-review-${ITEM_1}`));
      });
      await waitFor(() => expect(screen.getByTestId('review-form-modal')).toBeTruthy());
      await waitFor(() =>
        expect(screen.getByTestId('review-title-input').props.value).toBe('Nice')
      );
      await act(async () => {
        fireEvent.press(screen.getByTestId('review-star-5'));
        fireEvent.changeText(screen.getByTestId('review-title-input'), 'Updated!');
        fireEvent.changeText(screen.getByTestId('review-comment-input'), 'Even better');
      });
      await act(async () => {
        fireEvent.press(screen.getByTestId('review-submit-button'));
      });
      await waitFor(() => expect(screen.getByText('Reviewed (5/5)')).toBeTruthy());
      expect(mockedUpdateReview).toHaveBeenCalledWith('tok-1', 'rev-new', {
        rating: 5,
        title: 'Updated!',
        comment: 'Even better',
      });

      // Delete
      await act(async () => {
        fireEvent.press(screen.getByTestId(`delete-review-${ITEM_1}`));
      });
      await waitFor(() => expect(screen.getByTestId(`write-review-${ITEM_1}`)).toBeTruthy());
      expect(mockedDeleteReview).toHaveBeenCalledWith('tok-1', 'rev-new');
      expect(screen.queryByText('Reviewed (5/5)')).toBeNull();
    } finally {
      alertSpy.mockRestore();
      Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
    }
  });

  it('clears stale review state when switching order or customer account', async () => {
    mockAuthenticatedCustomer('cust-1', 'tok-1');
    mockedGetCustomerOrder
      .mockResolvedValueOnce(makeDetail({ orderId: ORDER_ID_1, item1Review: makeReview({ rating: 5 }) }))
      .mockResolvedValueOnce(makeDetail({ orderId: ORDER_ID_2, item1Review: null }));

    const { rerender } = await render(<OrderDetailsScreen />);
    await waitFor(() => expect(screen.getByText('Reviewed (5/5)')).toBeTruthy());

    // Switch to another order without reviews
    mockParams = { id: ORDER_ID_2 };
    mockAuthenticatedCustomer('cust-2', 'tok-2');
    await rerender(<OrderDetailsScreen />);

    await waitFor(() => expect(screen.getByTestId(`write-review-${ITEM_1}`)).toBeTruthy());
    expect(screen.queryByText('Reviewed (5/5)')).toBeNull();
  });

  it('re-hydrates safely when review data is missing or malformed', async () => {
    mockAuthenticatedCustomer();
    const detailWithMalformed = makeDetail();
    (detailWithMalformed.items[0] as any).review = { id: '', rating: 99 };
    (detailWithMalformed.items[1] as any).review = undefined;
    mockedGetCustomerOrder.mockResolvedValueOnce(detailWithMalformed);

    await render(<OrderDetailsScreen />);
    await waitFor(() => expect(screen.getByTestId(`write-review-${ITEM_1}`)).toBeTruthy());
    expect(screen.getByTestId(`write-review-${ITEM_2}`)).toBeTruthy();
  });

  it('shows Cancel Order only for pending unpaid orders and updates state on confirmed cancel', async () => {
    const originalOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
      const destructive = buttons?.find((b) => b.style === 'destructive');
      destructive?.onPress?.();
    });

    try {
      mockAuthenticatedCustomer();
      const pendingDetail = makeDetail({ orderStatus: 'pending' });
      const cancelledDetail = makeDetail({ orderStatus: 'cancelled' });
      mockedGetCustomerOrder.mockResolvedValueOnce(pendingDetail);
      mockedCancelCustomerOrder.mockResolvedValueOnce(cancelledDetail);

      await render(<OrderDetailsScreen />);
      await waitFor(() => expect(screen.getByTestId('cancel-order-button')).toBeTruthy());

      await act(async () => {
        fireEvent.press(screen.getByTestId('cancel-order-button'));
      });

      await waitFor(() => {
        expect(mockedCancelCustomerOrder).toHaveBeenCalledWith('tok-1', ORDER_ID_1);
        expect(screen.getByTestId('order-cancel-success')).toBeTruthy();
        expect(screen.queryByTestId('cancel-order-button')).toBeNull();
      });
    } finally {
      alertSpy.mockRestore();
      Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
    }
  });

  it('hides Cancel Order when order has a succeeded payment or is not pending', async () => {
    mockAuthenticatedCustomer();
    const paidDetail = makeDetail({ orderStatus: 'pending' });
    paidDetail.payments = [
      {
        id: 'pay-1',
        provider: 'chapa',
        tx_ref: 'tx-1',
        provider_reference: 'ref-1',
        amount_etb: 2000,
        currency: 'ETB',
        payment_status: 'succeeded',
        is_server_verified: true,
        verified_at: '2026-12-20T00:00:00.000Z',
        failure_reason: null,
        created_at: '2026-12-20T00:00:00.000Z',
        updated_at: '2026-12-20T00:00:00.000Z',
      },
    ];
    mockedGetCustomerOrder.mockResolvedValueOnce(paidDetail);

    await render(<OrderDetailsScreen />);
    await waitFor(() => expect(screen.getByText('Tibeb Scarf')).toBeTruthy());
    expect(screen.queryByTestId('cancel-order-button')).toBeNull();
  });
});
