/// <reference types="jest" />

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import NotificationsScreen from '@/app/notifications';
import { useAuth } from '@/context/AuthContext';
import { useNotifications } from '@/context/NotificationsContext';
import { listCustomerOrders } from '@/services/ordersApi';
import { formatOrderDate } from '@/utils/orderFormatting';

jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    back: jest.fn(),
  },
}));

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/context/NotificationsContext', () => ({
  useNotifications: jest.fn(),
}));

jest.mock('@/services/ordersApi', () => ({
  listCustomerOrders: jest.fn(),
}));

const mockedUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockedUseNotifications = useNotifications as jest.MockedFunction<
  typeof useNotifications
>;
const mockedListCustomerOrders = listCustomerOrders as jest.MockedFunction<
  typeof listCustomerOrders
>;

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { router } = require('expo-router');

const ORDER_ID = '11111111-1111-4111-8111-111111111111';
const PROFILE_ID = '22222222-2222-4222-8222-222222222222';
const PRODUCT_ID = '33333333-3333-4333-8333-333333333333';
const NOTIFICATION_ID = '44444444-4444-4444-8444-444444444444';
const CREATED_AT = '2026-01-02T10:30:00.000Z';

interface MockAuthState {
  isAuthenticated: boolean;
  user: { id: string; role: 'customer' | 'artisan' } | null;
  accessToken: string | null;
}

let authState: MockAuthState;
let notificationsState: any;

function setCustomerAuth() {
  authState = {
    isAuthenticated: true,
    user: { id: 'customer-1', role: 'customer' },
    accessToken: 'token-customer',
  };
}

function setArtisanAuth() {
  authState = {
    isAuthenticated: true,
    user: { id: 'artisan-1', role: 'artisan' },
    accessToken: 'token-artisan',
  };
}

function makeNotification(overrides: Record<string, unknown> = {}) {
  return {
    id: NOTIFICATION_ID,
    notification_type: 'new_order',
    title: 'New order received',
    body: 'Your handcrafted order is ready for review.',
    related_entity_type: 'order',
    related_entity_id: ORDER_ID,
    metadata: { order_id: ORDER_ID },
    read_at: null,
    created_at: CREATED_AT,
    ...overrides,
  };
}

function makeContext(overrides: Record<string, unknown> = {}) {
  return {
    notifications: [],
    unreadCount: 0,
    pagination: { page: 1, limit: 20, total: 0, total_pages: 0 },
    loading: false,
    refreshing: false,
    loadingMore: false,
    error: null,
    loadMoreError: null,
    unreadCountError: null,
    pendingReadIds: [],
    markingAllRead: false,
    actionError: null,
    refreshNotifications: jest.fn().mockResolvedValue(undefined),
    loadMoreNotifications: jest.fn().mockResolvedValue(undefined),
    refreshUnreadCount: jest.fn().mockResolvedValue(undefined),
    markNotificationRead: jest.fn().mockResolvedValue(undefined),
    markAllNotificationsRead: jest.fn().mockResolvedValue(undefined),
    resetNotifications: jest.fn(),
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  jest.resetAllMocks();
  setCustomerAuth();
  notificationsState = makeContext();
  mockedUseAuth.mockImplementation(
    () => ({ ...authState } as unknown as ReturnType<typeof useAuth>)
  );
  mockedUseNotifications.mockImplementation(
    () => notificationsState as unknown as ReturnType<typeof useNotifications>
  );
  (router.push as jest.Mock).mockClear();
  (router.back as jest.Mock).mockClear();
  mockedListCustomerOrders.mockResolvedValue({
    orders: [],
    pagination: { page: 1, limit: 100, total: 0, total_pages: 0 },
  });
});

describe('NotificationsScreen rendering', () => {
  it('renders a customer notification', async () => {
    notificationsState = makeContext({
      notifications: [makeNotification()],
      unreadCount: 1,
      pagination: { page: 1, limit: 20, total: 1, total_pages: 1 },
    });
    mockedUseNotifications.mockImplementation(
      () => notificationsState as unknown as ReturnType<typeof useNotifications>
    );

    await render(<NotificationsScreen />);

    expect(screen.getByText('New order received')).toBeTruthy();
    expect(
      screen.getByText('Your handcrafted order is ready for review.')
    ).toBeTruthy();
    expect(screen.getByText('Unread')).toBeTruthy();
  });

  it('renders an artisan notification', async () => {
    setArtisanAuth();
    mockedUseAuth.mockImplementation(
      () => ({ ...authState } as unknown as ReturnType<typeof useAuth>)
    );
    notificationsState = makeContext({
      notifications: [
        makeNotification({
          id: NOTIFICATION_ID,
          title: 'New artisan order',
          notification_type: 'new_order',
          related_entity_type: 'order',
        }),
      ],
      unreadCount: 1,
    });
    mockedUseNotifications.mockImplementation(
      () => notificationsState as unknown as ReturnType<typeof useNotifications>
    );

    await render(<NotificationsScreen />);

    expect(screen.getByText('New artisan order')).toBeTruthy();
  });

  it('shows read and unread visual states', async () => {
    notificationsState = makeContext({
      notifications: [
        makeNotification({ id: '55555555-5555-4555-8555-555555555555', read_at: null }),
        makeNotification({
          id: '66666666-6666-4666-8666-666666666666',
          title: 'Read notification',
          read_at: '2026-01-03T10:00:00.000Z',
        }),
      ],
    });
    mockedUseNotifications.mockImplementation(
      () => notificationsState as unknown as ReturnType<typeof useNotifications>
    );

    await render(<NotificationsScreen />);

    expect(screen.getByText('Unread')).toBeTruthy();
    expect(screen.getByText('Read')).toBeTruthy();
    expect(
      screen.getByLabelText(/New order received, unread notification/)
    ).toBeTruthy();
    expect(
      screen.getByLabelText(/Read notification, read notification/)
    ).toBeTruthy();
  });

  it('shows a correctly formatted date', async () => {
    notificationsState = makeContext({
      notifications: [makeNotification()],
    });
    mockedUseNotifications.mockImplementation(
      () => notificationsState as unknown as ReturnType<typeof useNotifications>
    );

    await render(<NotificationsScreen />);

    expect(
      screen.getByText(formatOrderDate(CREATED_AT, true))
    ).toBeTruthy();
  });

  it('shows the empty state', async () => {
    notificationsState = makeContext({ notifications: [] });
    mockedUseNotifications.mockImplementation(
      () => notificationsState as unknown as ReturnType<typeof useNotifications>
    );

    await render(<NotificationsScreen />);

    expect(screen.getByText('No notifications yet')).toBeTruthy();
  });

  it('shows the loading state', async () => {
    notificationsState = makeContext({ loading: true, notifications: [] });
    mockedUseNotifications.mockImplementation(
      () => notificationsState as unknown as ReturnType<typeof useNotifications>
    );

    await render(<NotificationsScreen />);

    expect(screen.getByText('Loading notifications...')).toBeTruthy();
  });

  it('shows the initial error state and retries', async () => {
    const refreshNotifications = jest.fn().mockResolvedValue(undefined);
    notificationsState = makeContext({
      loading: false,
      notifications: [],
      error: 'Could not load notifications.',
      refreshNotifications,
    });
    mockedUseNotifications.mockImplementation(
      () => notificationsState as unknown as ReturnType<typeof useNotifications>
    );

    await render(<NotificationsScreen />);

    expect(screen.getByText('Could Not Load Notifications')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Retry loading notifications'));
    expect(refreshNotifications).toHaveBeenCalled();
  });
});

describe('NotificationsScreen actions', () => {
  it('refreshes through pull-to-refresh state', async () => {
    const refreshNotifications = jest.fn().mockResolvedValue(undefined);
    notificationsState = makeContext({
      notifications: [makeNotification()],
      refreshing: true,
      refreshNotifications,
    });
    mockedUseNotifications.mockImplementation(
      () => notificationsState as unknown as ReturnType<typeof useNotifications>
    );

    await render(<NotificationsScreen />);

    expect(screen.getByText('Refreshing notifications...')).toBeTruthy();
  });

  it('loads more notifications', async () => {
    const loadMoreNotifications = jest.fn().mockResolvedValue(undefined);
    notificationsState = makeContext({
      notifications: [makeNotification()],
      pagination: { page: 1, limit: 20, total: 2, total_pages: 2 },
      loadMoreNotifications,
    });
    mockedUseNotifications.mockImplementation(
      () => notificationsState as unknown as ReturnType<typeof useNotifications>
    );

    await render(<NotificationsScreen />);

    await fireEvent.press(screen.getByLabelText('Load more notifications'));
    expect(loadMoreNotifications).toHaveBeenCalled();
  });

  it('marks one notification as read and navigates', async () => {
    const markNotificationRead = jest.fn().mockResolvedValue(undefined);
    notificationsState = makeContext({
      notifications: [makeNotification()],
      markNotificationRead,
    });
    mockedUseNotifications.mockImplementation(
      () => notificationsState as unknown as ReturnType<typeof useNotifications>
    );

    await render(<NotificationsScreen />);

    await fireEvent.press(screen.getByLabelText(/New order received, unread notification/));

    expect(markNotificationRead).toHaveBeenCalledWith(NOTIFICATION_ID);
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/order/[id]',
      params: { id: ORDER_ID },
    });
  });

  it('marks all notifications as read', async () => {
    const markAllNotificationsRead = jest.fn().mockResolvedValue(undefined);
    notificationsState = makeContext({
      notifications: [makeNotification()],
      unreadCount: 2,
      markAllNotificationsRead,
    });
    mockedUseNotifications.mockImplementation(
      () => notificationsState as unknown as ReturnType<typeof useNotifications>
    );

    await render(<NotificationsScreen />);

    await fireEvent.press(screen.getByLabelText('Mark all as read'));

    expect(markAllNotificationsRead).toHaveBeenCalled();
  });

  it('still navigates when mark-read fails', async () => {
    const markNotificationRead = jest
      .fn()
      .mockRejectedValue(new Error('network'));
    notificationsState = makeContext({
      notifications: [makeNotification()],
      markNotificationRead,
    });
    mockedUseNotifications.mockImplementation(
      () => notificationsState as unknown as ReturnType<typeof useNotifications>
    );

    await render(<NotificationsScreen />);

    await fireEvent.press(screen.getByLabelText(/New order received, unread notification/));

    expect(markNotificationRead).toHaveBeenCalledWith(NOTIFICATION_ID);
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/order/[id]',
      params: { id: ORDER_ID },
    });
  });

  it('stays on screen for an unknown notification', async () => {
    notificationsState = makeContext({
      notifications: [
        makeNotification({
          notification_type: 'mystery_event',
          related_entity_type: 'mystery',
          metadata: {},
        }),
      ],
      markNotificationRead: jest.fn().mockResolvedValue(undefined),
    });
    mockedUseNotifications.mockImplementation(
      () => notificationsState as unknown as ReturnType<typeof useNotifications>
    );

    await render(<NotificationsScreen />);

    await fireEvent.press(screen.getByText('New order received'));

    expect(router.push).not.toHaveBeenCalled();
    expect(screen.getByText('This notification is not available.')).toBeTruthy();
  });
});

describe('NotificationsScreen routing', () => {
  it('routes customer new_order notifications', async () => {
    notificationsState = makeContext({
      notifications: [makeNotification()],
      markNotificationRead: jest.fn().mockResolvedValue(undefined),
    });
    mockedUseNotifications.mockImplementation(
      () => notificationsState as unknown as ReturnType<typeof useNotifications>
    );

    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByText('New order received'));

    expect(router.push).toHaveBeenCalledWith({
      pathname: '/order/[id]',
      params: { id: ORDER_ID },
    });
  });

  it('routes artisan new_order notifications', async () => {
    setArtisanAuth();
    mockedUseAuth.mockImplementation(
      () => ({ ...authState } as unknown as ReturnType<typeof useAuth>)
    );
    notificationsState = makeContext({
      notifications: [
        makeNotification({
          title: 'Artisan order',
          notification_type: 'new_order',
          related_entity_type: 'order',
          metadata: { order_id: ORDER_ID },
        }),
      ],
      markNotificationRead: jest.fn().mockResolvedValue(undefined),
    });
    mockedUseNotifications.mockImplementation(
      () => notificationsState as unknown as ReturnType<typeof useNotifications>
    );

    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByText('Artisan order'));

    expect(router.push).toHaveBeenCalledWith({
      pathname: '/artisan/orders/[id]',
      params: { id: ORDER_ID },
    });
  });

  it('routes payment notifications', async () => {
    notificationsState = makeContext({
      notifications: [
        makeNotification({
          title: 'Payment succeeded',
          notification_type: 'payment_succeeded',
          related_entity_type: 'payment',
          metadata: { order_id: ORDER_ID },
        }),
      ],
      markNotificationRead: jest.fn().mockResolvedValue(undefined),
    });
    mockedUseNotifications.mockImplementation(
      () => notificationsState as unknown as ReturnType<typeof useNotifications>
    );

    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByText('Payment succeeded'));

    expect(router.push).toHaveBeenCalledWith({
      pathname: '/order/[id]',
      params: { id: ORDER_ID },
    });
  });

  it('routes fulfillment notifications', async () => {
    notificationsState = makeContext({
      notifications: [
        makeNotification({
          title: 'Fulfillment accepted',
          notification_type: 'fulfillment_accepted',
          related_entity_type: 'order_item',
          metadata: { order_id: ORDER_ID },
        }),
      ],
      markNotificationRead: jest.fn().mockResolvedValue(undefined),
    });
    mockedUseNotifications.mockImplementation(
      () => notificationsState as unknown as ReturnType<typeof useNotifications>
    );

    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByText('Fulfillment accepted'));

    expect(router.push).toHaveBeenCalledWith({
      pathname: '/order/[id]',
      params: { id: ORDER_ID },
    });
  });

  it('routes artisan verification notifications', async () => {
    setArtisanAuth();
    mockedUseAuth.mockImplementation(
      () => ({ ...authState } as unknown as ReturnType<typeof useAuth>)
    );
    notificationsState = makeContext({
      notifications: [
        makeNotification({
          title: 'Verification approved',
          notification_type: 'artisan_verified',
          related_entity_type: 'artisan_profile',
          metadata: { artisan_profile_id: PROFILE_ID },
        }),
      ],
      markNotificationRead: jest.fn().mockResolvedValue(undefined),
    });
    mockedUseNotifications.mockImplementation(
      () => notificationsState as unknown as ReturnType<typeof useNotifications>
    );

    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByText('Verification approved'));

    expect(router.push).toHaveBeenCalledWith({
      pathname: '/artisan/verification',
    });
  });

  it('routes artisan product notifications', async () => {
    setArtisanAuth();
    mockedUseAuth.mockImplementation(
      () => ({ ...authState } as unknown as ReturnType<typeof useAuth>)
    );
    notificationsState = makeContext({
      notifications: [
        makeNotification({
          title: 'Product approved',
          notification_type: 'product_approved',
          related_entity_type: 'product',
          metadata: { product_id: PRODUCT_ID },
        }),
      ],
      markNotificationRead: jest.fn().mockResolvedValue(undefined),
    });
    mockedUseNotifications.mockImplementation(
      () => notificationsState as unknown as ReturnType<typeof useNotifications>
    );

    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByText('Product approved'));

    expect(router.push).toHaveBeenCalledWith({
      pathname: '/artisan/products/[id]',
      params: { id: PRODUCT_ID },
    });
  });

  it('looks up a delivery order by exact reference', async () => {
    mockedListCustomerOrders.mockResolvedValue({
      orders: [
        {
          id: 'order-uuid',
          order_reference: 'AC-123',
        } as any,
      ],
      pagination: { page: 1, limit: 100, total: 1, total_pages: 1 },
    });
    notificationsState = makeContext({
      notifications: [
        makeNotification({
          title: 'Delivery update',
          notification_type: 'system',
          related_entity_type: 'delivery',
          metadata: { order_reference: 'AC-123' },
          read_at: null,
        }),
      ],
      markNotificationRead: jest.fn().mockResolvedValue(undefined),
    });
    mockedUseNotifications.mockImplementation(
      () => notificationsState as unknown as ReturnType<typeof useNotifications>
    );

    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByText('Delivery update'));

    expect(mockedListCustomerOrders).toHaveBeenCalledWith(
      'token-customer',
      expect.objectContaining({ search: 'AC-123' })
    );
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/order/[id]',
      params: { id: 'order-uuid' },
    });
  });

  it('shows a message when a delivery order is not found', async () => {
    mockedListCustomerOrders.mockResolvedValue({
      orders: [],
      pagination: { page: 1, limit: 100, total: 0, total_pages: 0 },
    });
    notificationsState = makeContext({
      notifications: [
        makeNotification({
          title: 'Delivery update',
          notification_type: 'system',
          related_entity_type: 'delivery',
          metadata: { order_reference: 'AC-999' },
        }),
      ],
      markNotificationRead: jest.fn().mockResolvedValue(undefined),
    });
    mockedUseNotifications.mockImplementation(
      () => notificationsState as unknown as ReturnType<typeof useNotifications>
    );

    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByText('Delivery update'));

    expect(router.push).not.toHaveBeenCalled();
    expect(
      screen.getByText('No matching order was found for this notification.')
    ).toBeTruthy();
  });

  it('handles delivery lookup failure', async () => {
    mockedListCustomerOrders.mockRejectedValue(new Error('network'));
    notificationsState = makeContext({
      notifications: [
        makeNotification({
          title: 'Delivery update',
          notification_type: 'system',
          related_entity_type: 'delivery',
          metadata: { order_reference: 'AC-123' },
        }),
      ],
      markNotificationRead: jest.fn().mockResolvedValue(undefined),
    });
    mockedUseNotifications.mockImplementation(
      () => notificationsState as unknown as ReturnType<typeof useNotifications>
    );

    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByText('Delivery update'));

    expect(router.push).not.toHaveBeenCalled();
    expect(
      screen.getByText('Could not look up the related order. Please try again.')
    ).toBeTruthy();
  });
});

describe('NotificationsScreen accessibility', () => {
  it('exposes accessible labels for key actions', async () => {
    notificationsState = makeContext({
      notifications: [makeNotification()],
      unreadCount: 1,
    });
    mockedUseNotifications.mockImplementation(
      () => notificationsState as unknown as ReturnType<typeof useNotifications>
    );

    await render(<NotificationsScreen />);

    expect(screen.getByLabelText('Go back')).toBeTruthy();
    expect(screen.getByLabelText('Mark all as read')).toBeTruthy();
    expect(
      screen.getByLabelText('New order received, unread notification')
    ).toBeTruthy();
  });
});

describe('NotificationsScreen repeated taps', () => {
  it('prevents repeated processing of the same notification', async () => {
    const pending = deferred<void>();
    const markNotificationRead = jest.fn().mockReturnValue(pending.promise);
    notificationsState = makeContext({
      notifications: [makeNotification()],
      markNotificationRead,
    });
    mockedUseNotifications.mockImplementation(
      () => notificationsState as unknown as ReturnType<typeof useNotifications>
    );

    const { unmount } = await render(<NotificationsScreen />);

    const firstPress = fireEvent.press(
      screen.getByLabelText(/New order received, unread notification/)
    );
    const secondPress = fireEvent.press(
      screen.getByLabelText(/New order received, unread notification/)
    );

    await Promise.all([firstPress, secondPress]);

    expect(markNotificationRead).toHaveBeenCalledTimes(1);

    await act(async () => {
      pending.resolve(undefined);
    });

    await waitFor(() => {
      expect(router.push).toHaveBeenCalled();
    });

    await unmount();
  });
});
