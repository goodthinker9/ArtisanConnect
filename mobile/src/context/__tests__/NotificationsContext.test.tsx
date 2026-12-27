/// <reference types="jest" />

import { act, renderHook, waitFor } from '@testing-library/react-native';
import React from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/context/AuthContext';
import {
  NotificationsProvider,
  useNotifications,
} from '@/context/NotificationsContext';
import { ApiError, ApiNetworkError } from '@/lib/api';
import {
  getNotificationUnreadCount,
  listNotifications,
  markNotificationRead,
  markNotificationsReadAll,
} from '@/services/notificationsApi';
import {
  NotificationPagination,
  NotificationRecord,
  NotificationsListData,
} from '@/types/notification';

jest.mock('@/context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/services/notificationsApi', () => {
  const actual = jest.requireActual('@/services/notificationsApi');
  return {
    ...actual,
    listNotifications: jest.fn(),
    getNotificationUnreadCount: jest.fn(),
    markNotificationRead: jest.fn(),
    markNotificationsReadAll: jest.fn(),
  };
});

const mockedUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockedList = listNotifications as jest.MockedFunction<typeof listNotifications>;
const mockedCount = getNotificationUnreadCount as jest.MockedFunction<
  typeof getNotificationUnreadCount
>;
const mockedMarkRead = markNotificationRead as jest.MockedFunction<
  typeof markNotificationRead
>;
const mockedMarkAll = markNotificationsReadAll as jest.MockedFunction<
  typeof markNotificationsReadAll
>;

const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const TOKEN_A = 'token-a';
const TOKEN_B = 'token-b';

function uuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function makeNotification(
  n: number,
  overrides: Partial<NotificationRecord> = {}
): NotificationRecord {
  return {
    id: uuid(n),
    notification_type: 'order_status_changed',
    title: `Notification ${n}`,
    body: `Body ${n}`,
    related_entity_type: 'order',
    related_entity_id: uuid(900),
    metadata: { order_id: uuid(900), order_reference: `AC-${n}` },
    read_at: null,
    created_at: '2026-01-01T10:00:00.000Z',
    ...overrides,
  };
}

function makePagination(
  overrides: Partial<NotificationPagination> = {}
): NotificationPagination {
  return { page: 1, limit: 20, total: 1, total_pages: 1, ...overrides };
}

function makeListResult(
  notifications: NotificationRecord[],
  pagination: Partial<NotificationPagination> = {}
): NotificationsListData {
  return { notifications, pagination: makePagination(pagination) };
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface MockAuthState {
  isAuthenticated: boolean;
  user: { id: string; role: 'customer' | 'artisan' } | null;
  accessToken: string | null;
}

let authState: MockAuthState;
let appStateHandler: ((nextState: string) => void) | null;
let addEventListenerSpy: jest.SpyInstance;

function setAuthCustomerA(token = TOKEN_A) {
  authState = {
    isAuthenticated: true,
    user: { id: USER_A, role: 'customer' },
    accessToken: token,
  };
}

function setAuthUserB() {
  authState = {
    isAuthenticated: true,
    user: { id: USER_B, role: 'artisan' },
    accessToken: TOKEN_B,
  };
}

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <NotificationsProvider>{children}</NotificationsProvider>
);

function renderNotifications() {
  return renderHook(() => useNotifications(), { wrapper });
}

beforeEach(() => {
  jest.resetAllMocks();
  setAuthCustomerA();
  mockedUseAuth.mockImplementation(
    () => ({ ...authState } as unknown as ReturnType<typeof useAuth>)
  );

  appStateHandler = null;
  addEventListenerSpy = jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation(((eventType: string, handler: (state: string) => void) => {
      if (eventType === 'change') {
        appStateHandler = handler;
      }
      return { remove: jest.fn() };
    }) as unknown as typeof AppState.addEventListener);

  mockedList.mockResolvedValue(makeListResult([makeNotification(1)]));
  mockedCount.mockResolvedValue({ unread_count: 1 });
  mockedMarkRead.mockImplementation(async (_token, id) => ({
    notification: makeNotification(1, {
      id,
      read_at: '2026-01-02T10:00:00.000Z',
    }),
  }));
  mockedMarkAll.mockResolvedValue({ updated_count: 1 });
});

afterEach(() => {
  addEventListenerSpy.mockRestore();
});

describe('NotificationsContext initial loading', () => {
  it('loads the first notification page and unread count', async () => {
    const notification = makeNotification(1);
    mockedList.mockResolvedValue(makeListResult([notification]));
    mockedCount.mockResolvedValue({ unread_count: 3 });

    const { result } = await renderNotifications();

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.notifications).toEqual([notification]);
    expect(result.current.unreadCount).toBe(3);
    expect(result.current.pagination).toEqual(
      makePagination({ total: 1, total_pages: 1 })
    );
    expect(result.current.error).toBeNull();
    expect(result.current.unreadCountError).toBeNull();
    expect(mockedList).toHaveBeenCalledWith(
      TOKEN_A,
      { page: 1, limit: 20 },
      expect.any(AbortSignal)
    );
    expect(mockedCount).toHaveBeenCalledWith(TOKEN_A, expect.any(AbortSignal));
  });

  it('handles an empty notification list', async () => {
    mockedList.mockResolvedValue(
      makeListResult([], { total: 0, total_pages: 0 })
    );
    mockedCount.mockResolvedValue({ unread_count: 0 });

    const { result } = await renderNotifications();
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.notifications).toEqual([]);
    expect(result.current.unreadCount).toBe(0);
    expect(result.current.pagination.page).toBe(1);
    expect(result.current.error).toBeNull();
  });

  it('exposes a list loading failure without losing the count', async () => {
    mockedList.mockRejectedValue(
      new ApiError(500, 'INTERNAL_SERVER_ERROR', 'Database exploded')
    );
    mockedCount.mockResolvedValue({ unread_count: 2 });

    const { result } = await renderNotifications();
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toMatch(/server/i);
    expect(result.current.error).not.toContain('Database exploded');
    expect(result.current.notifications).toEqual([]);
    expect(result.current.unreadCount).toBe(2);
  });

  it('exposes an unread-count failure without losing the list', async () => {
    const notification = makeNotification(1);
    mockedList.mockResolvedValue(makeListResult([notification]));
    mockedCount.mockRejectedValue(
      new ApiNetworkError('Could not reach the ArtisanConnect server.')
    );

    const { result } = await renderNotifications();
    await waitFor(() => expect(result.current.loading).toBe(false));
    await waitFor(() =>
      expect(result.current.unreadCountError).toBe(
        'Could not reach the ArtisanConnect server.'
      )
    );

    expect(result.current.notifications).toEqual([notification]);
    expect(result.current.unreadCount).toBe(0);
    expect(result.current.error).toBeNull();
  });
});

describe('NotificationsContext refresh', () => {
  it('refresh updates the list and unread count', async () => {
    const first = makeNotification(1);
    const second = makeNotification(2);
    mockedList.mockResolvedValue(makeListResult([first]));
    mockedCount.mockResolvedValue({ unread_count: 1 });

    const { result } = await renderNotifications();
    await waitFor(() => expect(result.current.loading).toBe(false));

    mockedList.mockResolvedValue(makeListResult([second]));
    mockedCount.mockResolvedValue({ unread_count: 4 });

    await act(async () => {
      await result.current.refreshNotifications();
    });

    expect(result.current.notifications).toEqual([second]);
    expect(result.current.unreadCount).toBe(4);
    expect(result.current.refreshing).toBe(false);
    expect(mockedList).toHaveBeenCalledTimes(2);
    expect(mockedCount).toHaveBeenCalledTimes(2);
  });

  it('refresh failure preserves existing valid list and count', async () => {
    const first = makeNotification(1);
    mockedList.mockResolvedValue(makeListResult([first]));
    mockedCount.mockResolvedValue({ unread_count: 2 });

    const { result } = await renderNotifications();
    await waitFor(() => expect(result.current.loading).toBe(false));

    mockedList.mockRejectedValue(
      new ApiNetworkError('Could not reach the ArtisanConnect server.')
    );

    await act(async () => {
      await result.current.refreshNotifications();
    });

    expect(result.current.notifications).toEqual([first]);
    expect(result.current.unreadCount).toBe(2);
    expect(result.current.error).toBe('Could not reach the ArtisanConnect server.');
    expect(result.current.refreshing).toBe(false);
  });
});

describe('NotificationsContext pagination', () => {
  it('load more appends records', async () => {
    const first = makeNotification(1);
    const second = makeNotification(2);
    mockedList.mockResolvedValue(
      makeListResult([first], { page: 1, total: 2, total_pages: 2 })
    );

    const { result } = await renderNotifications();
    await waitFor(() => expect(result.current.loading).toBe(false));

    mockedList.mockResolvedValue(
      makeListResult([second], { page: 2, total: 2, total_pages: 2 })
    );

    await act(async () => {
      await result.current.loadMoreNotifications();
    });

    expect(result.current.notifications).toEqual([first, second]);
    expect(result.current.pagination.page).toBe(2);
    expect(result.current.loadingMore).toBe(false);
    expect(mockedList).toHaveBeenLastCalledWith(
      TOKEN_A,
      { page: 2, limit: 20 },
      expect.any(AbortSignal)
    );
  });

  it('does not duplicate notification IDs across pages', async () => {
    const first = makeNotification(1);
    const second = makeNotification(2);
    mockedList.mockResolvedValue(
      makeListResult([first], { page: 1, total: 3, total_pages: 2 })
    );

    const { result } = await renderNotifications();
    await waitFor(() => expect(result.current.loading).toBe(false));

    mockedList.mockResolvedValue(
      makeListResult([first, second], { page: 2, total: 3, total_pages: 2 })
    );

    await act(async () => {
      await result.current.loadMoreNotifications();
    });

    expect(result.current.notifications.map((n) => n.id)).toEqual([
      first.id,
      second.id,
    ]);
  });

  it('does not load past the last page', async () => {
    mockedList.mockResolvedValue(
      makeListResult([makeNotification(1)], { page: 1, total: 1, total_pages: 1 })
    );

    const { result } = await renderNotifications();
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.loadMoreNotifications();
    });

    expect(mockedList).toHaveBeenCalledTimes(1);
    expect(result.current.loadingMore).toBe(false);
  });

  it('prevents concurrent duplicate load-more calls', async () => {
    const first = makeNotification(1);
    const second = makeNotification(2);
    mockedList.mockResolvedValue(
      makeListResult([first], { page: 1, total: 2, total_pages: 2 })
    );

    const { result } = await renderNotifications();
    await waitFor(() => expect(result.current.loading).toBe(false));

    const nextPage = deferred<NotificationsListData>();
    mockedList.mockReturnValue(nextPage.promise);

    let firstCall!: Promise<void>;
    let secondCall!: Promise<void>;
    await act(async () => {
      firstCall = result.current.loadMoreNotifications();
      secondCall = result.current.loadMoreNotifications();
      expect(mockedList).toHaveBeenCalledTimes(2);
      nextPage.resolve(
        makeListResult([second], { page: 2, total: 2, total_pages: 2 })
      );
      await Promise.all([firstCall, secondCall]);
    });

    expect(mockedList).toHaveBeenCalledTimes(2);
    expect(result.current.notifications).toEqual([first, second]);
    expect(result.current.loadingMore).toBe(false);
  });

  it('keeps loaded notifications when load more fails', async () => {
    const first = makeNotification(1);
    mockedList.mockResolvedValue(
      makeListResult([first], { page: 1, total: 2, total_pages: 2 })
    );

    const { result } = await renderNotifications();
    await waitFor(() => expect(result.current.loading).toBe(false));

    mockedList.mockRejectedValue(
      new ApiNetworkError('Could not reach the ArtisanConnect server.')
    );

    await act(async () => {
      await result.current.loadMoreNotifications();
    });

    expect(result.current.notifications).toEqual([first]);
    expect(result.current.loadMoreError).toBe(
      'Could not reach the ArtisanConnect server.'
    );
    expect(result.current.loadingMore).toBe(false);
  });
});

describe('NotificationsContext mark one read', () => {
  it('decrements unread count once for an unread notification', async () => {
    const notification = makeNotification(1);
    const readNotification = {
      ...notification,
      read_at: '2026-01-02T10:00:00.000Z',
    };
    mockedList.mockResolvedValue(makeListResult([notification]));
    mockedCount.mockResolvedValue({ unread_count: 2 });
    mockedMarkRead.mockResolvedValue({ notification: readNotification });

    const { result } = await renderNotifications();
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.markNotificationRead(notification.id);
    });

    expect(result.current.notifications[0].read_at).toBe(readNotification.read_at);
    expect(result.current.unreadCount).toBe(1);
    expect(result.current.pendingReadIds).toEqual([]);
    expect(mockedMarkRead).toHaveBeenCalledWith(
      TOKEN_A,
      notification.id,
      expect.any(AbortSignal)
    );
  });

  it('does not decrement unread count for an already-read notification', async () => {
    const readNotification = makeNotification(1, {
      read_at: '2026-01-02T10:00:00.000Z',
    });
    mockedList.mockResolvedValue(makeListResult([readNotification]));
    mockedCount.mockResolvedValue({ unread_count: 1 });
    mockedMarkRead.mockResolvedValue({ notification: readNotification });

    const { result } = await renderNotifications();
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.markNotificationRead(readNotification.id);
    });

    expect(result.current.unreadCount).toBe(1);
  });

  it('ignores repeated calls while the same notification is pending', async () => {
    const notification = makeNotification(1);
    const pendingMark = deferred<{ notification: NotificationRecord }>();
    mockedList.mockResolvedValue(makeListResult([notification]));
    mockedCount.mockResolvedValue({ unread_count: 2 });
    mockedMarkRead.mockReturnValue(pendingMark.promise);

    const { result } = await renderNotifications();
    await waitFor(() => expect(result.current.loading).toBe(false));

    let firstCall!: Promise<void>;
    let secondCall!: Promise<void>;
    await act(async () => {
      firstCall = result.current.markNotificationRead(notification.id);
      secondCall = result.current.markNotificationRead(notification.id);
      expect(mockedMarkRead).toHaveBeenCalledTimes(1);
      pendingMark.resolve({
        notification: {
          ...notification,
          read_at: '2026-01-02T10:00:00.000Z',
        },
      });
      await Promise.all([firstCall, secondCall]);
    });

    expect(result.current.unreadCount).toBe(1);
    expect(result.current.pendingReadIds).toEqual([]);
  });

  it('refreshes data when mark read returns 404', async () => {
    const notification = makeNotification(1);
    mockedList.mockResolvedValue(makeListResult([notification]));
    mockedCount.mockResolvedValue({ unread_count: 1 });
    mockedMarkRead.mockRejectedValue(
      new ApiError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.')
    );

    const { result } = await renderNotifications();
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.markNotificationRead(notification.id);
    });

    expect(result.current.actionError).toMatch(/could not be found/i);
    expect(mockedList).toHaveBeenCalledTimes(2);
    expect(mockedCount).toHaveBeenCalledTimes(2);
    expect(result.current.pendingReadIds).toEqual([]);
  });

  it('keeps truthful state when mark read fails', async () => {
    const notification = makeNotification(1);
    mockedList.mockResolvedValue(makeListResult([notification]));
    mockedCount.mockResolvedValue({ unread_count: 1 });
    mockedMarkRead.mockRejectedValue(
      new ApiError(500, 'INTERNAL_SERVER_ERROR', 'Internal details')
    );

    const { result } = await renderNotifications();
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.markNotificationRead(notification.id);
    });

    expect(result.current.notifications[0].read_at).toBeNull();
    expect(result.current.unreadCount).toBe(1);
    expect(result.current.actionError).toMatch(/server/i);
    expect(result.current.actionError).not.toContain('Internal details');
    expect(result.current.pendingReadIds).toEqual([]);
  });
});

describe('NotificationsContext mark all read', () => {
  it('marks loaded records read and sets count to zero', async () => {
    const first = makeNotification(1);
    const second = makeNotification(2, {
      read_at: '2026-01-02T10:00:00.000Z',
    });
    mockedList.mockResolvedValue(makeListResult([first, second]));
    mockedCount.mockResolvedValue({ unread_count: 2 });
    mockedMarkAll.mockResolvedValue({ updated_count: 1 });

    const { result } = await renderNotifications();
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.markAllNotificationsRead();
    });

    expect(result.current.notifications.every((n) => n.read_at !== null)).toBe(true);
    expect(result.current.notifications[1].read_at).toBe(second.read_at);
    expect(result.current.unreadCount).toBe(0);
    expect(result.current.markingAllRead).toBe(false);
    expect(result.current.actionError).toBeNull();
    expect(mockedMarkAll).toHaveBeenCalledWith(TOKEN_A, expect.any(AbortSignal));
  });

  it('preserves truthful state when mark all fails', async () => {
    const first = makeNotification(1);
    const second = makeNotification(2);
    mockedList.mockResolvedValue(makeListResult([first, second]));
    mockedCount.mockResolvedValue({ unread_count: 2 });
    mockedMarkAll.mockRejectedValue(
      new ApiError(500, 'INTERNAL_SERVER_ERROR', 'Internal details')
    );

    const { result } = await renderNotifications();
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.markAllNotificationsRead();
    });

    expect(result.current.notifications.every((n) => n.read_at === null)).toBe(true);
    expect(result.current.unreadCount).toBe(2);
    expect(result.current.actionError).toMatch(/server/i);
    expect(result.current.actionError).not.toContain('Internal details');
    expect(result.current.markingAllRead).toBe(false);
  });
});

describe('NotificationsContext account isolation', () => {
  it('clears notification data immediately on logout', async () => {
    const notification = makeNotification(1);
    mockedList.mockResolvedValue(makeListResult([notification]));
    mockedCount.mockResolvedValue({ unread_count: 2 });

    const { result, rerender } = await renderNotifications();
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.notifications).toHaveLength(1);
    expect(result.current.unreadCount).toBe(2);

    authState = { isAuthenticated: false, user: null, accessToken: null };
    await rerender({});

    expect(result.current.notifications).toEqual([]);
    expect(result.current.unreadCount).toBe(0);
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
    expect(result.current.pendingReadIds).toEqual([]);
  });

  it('clears old list and count immediately when switching user A to user B', async () => {
    const notificationA = makeNotification(1, { title: 'For A' });
    const notificationB = makeNotification(2, { title: 'For B' });
    mockedList.mockResolvedValue(makeListResult([notificationA]));
    mockedCount.mockResolvedValue({ unread_count: 5 });

    const { result, rerender } = await renderNotifications();
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.notifications).toEqual([notificationA]);
    expect(result.current.unreadCount).toBe(5);

    const listB = deferred<NotificationsListData>();
    const countB = deferred<{ unread_count: number }>();
    mockedList.mockReturnValue(listB.promise);
    mockedCount.mockReturnValue(countB.promise);

    setAuthUserB();
    await rerender({});

    expect(result.current.notifications).toEqual([]);
    expect(result.current.unreadCount).toBe(0);
    expect(result.current.loading).toBe(true);

    await act(async () => {
      listB.resolve(makeListResult([notificationB]));
      countB.resolve({ unread_count: 2 });
    });

    await waitFor(() =>
      expect(result.current.notifications).toEqual([notificationB])
    );
    expect(result.current.unreadCount).toBe(2);
  });

  it('ignores a stale user A response after switching to user B and aborts it', async () => {
    const notificationA = makeNotification(1, { title: 'For A' });
    const notificationB = makeNotification(2, { title: 'For B' });
    const listA = deferred<NotificationsListData>();
    const countA = deferred<{ unread_count: number }>();
    mockedList.mockReturnValue(listA.promise);
    mockedCount.mockReturnValue(countA.promise);

    const { result, rerender } = await renderNotifications();
    expect(result.current.loading).toBe(true);
    const signalA = mockedList.mock.calls[0][2] as AbortSignal;

    const listB = deferred<NotificationsListData>();
    const countB = deferred<{ unread_count: number }>();
    mockedList.mockReturnValue(listB.promise);
    mockedCount.mockReturnValue(countB.promise);

    setAuthUserB();
    await rerender({});

    expect(signalA.aborted).toBe(true);
    expect(result.current.notifications).toEqual([]);
    expect(result.current.unreadCount).toBe(0);

    await act(async () => {
      listA.resolve(makeListResult([notificationA]));
      countA.resolve({ unread_count: 9 });
    });

    expect(result.current.notifications).toEqual([]);
    expect(result.current.unreadCount).toBe(0);

    await act(async () => {
      listB.resolve(makeListResult([notificationB]));
      countB.resolve({ unread_count: 2 });
    });

    await waitFor(() =>
      expect(result.current.notifications).toEqual([notificationB])
    );
    expect(result.current.unreadCount).toBe(2);
  });

  it('handles cancelled requests without unhandled errors or state leaks', async () => {
    const listA = deferred<NotificationsListData>();
    const countA = deferred<{ unread_count: number }>();
    mockedList.mockReturnValue(listA.promise);
    mockedCount.mockReturnValue(countA.promise);

    const { result, rerender } = await renderNotifications();

    const notificationB = makeNotification(2, { title: 'For B' });
    const listB = deferred<NotificationsListData>();
    const countB = deferred<{ unread_count: number }>();
    mockedList.mockReturnValue(listB.promise);
    mockedCount.mockReturnValue(countB.promise);

    setAuthUserB();
    await rerender({});

    await act(async () => {
      listA.reject(new ApiNetworkError('Request was cancelled.'));
      countA.reject(new ApiNetworkError('Request was cancelled.'));
    });

    expect(result.current.notifications).toEqual([]);
    expect(result.current.unreadCount).toBe(0);
    expect(result.current.error).toBeNull();
    expect(result.current.unreadCountError).toBeNull();

    await act(async () => {
      listB.resolve(makeListResult([notificationB]));
      countB.resolve({ unread_count: 1 });
    });
    await waitFor(() =>
      expect(result.current.notifications).toEqual([notificationB])
    );
    expect(result.current.unreadCount).toBe(1);
  });

  it('does not clear state on same-user token refresh', async () => {
    const notification = makeNotification(1);
    mockedList.mockResolvedValue(makeListResult([notification]));
    mockedCount.mockResolvedValue({ unread_count: 2 });

    const { result, rerender } = await renderNotifications();
    await waitFor(() => expect(result.current.loading).toBe(false));

    setAuthCustomerA('token-a-rotated');
    await rerender({});

    expect(result.current.notifications).toEqual([notification]);
    expect(result.current.unreadCount).toBe(2);
    expect(mockedList).toHaveBeenCalledTimes(1);
    expect(mockedCount).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.refreshUnreadCount();
    });
    expect(mockedCount).toHaveBeenLastCalledWith(
      'token-a-rotated',
      expect.any(AbortSignal)
    );
  });

  it('clears data on 401 and does not retain previous-account notifications', async () => {
    const notification = makeNotification(1);
    mockedList.mockResolvedValue(makeListResult([notification]));
    mockedCount.mockResolvedValue({ unread_count: 2 });

    const { result } = await renderNotifications();
    await waitFor(() => expect(result.current.loading).toBe(false));

    mockedList.mockRejectedValue(
      new ApiError(401, 'UNAUTHORIZED', 'Missing token')
    );
    mockedCount.mockRejectedValue(
      new ApiError(401, 'UNAUTHORIZED', 'Missing token')
    );

    await act(async () => {
      await result.current.refreshNotifications();
    });

    expect(result.current.notifications).toEqual([]);
    expect(result.current.unreadCount).toBe(0);
    expect(result.current.error).toMatch(/session has expired/i);
    expect(result.current.refreshing).toBe(false);
  });

  it('clears data on 403 ACCOUNT_INACTIVE', async () => {
    const notification = makeNotification(1);
    mockedList.mockResolvedValue(makeListResult([notification]));
    mockedCount.mockResolvedValue({ unread_count: 2 });

    const { result } = await renderNotifications();
    await waitFor(() => expect(result.current.loading).toBe(false));

    mockedCount.mockRejectedValue(
      new ApiError(403, 'ACCOUNT_INACTIVE', 'Account is suspended')
    );

    await act(async () => {
      await result.current.refreshUnreadCount();
    });

    expect(result.current.notifications).toEqual([]);
    expect(result.current.unreadCount).toBe(0);
    expect(result.current.unreadCountError).toMatch(/account is not active/i);
  });

  it('resetNotifications clears local data without calling the API', async () => {
    const notification = makeNotification(1);
    mockedList.mockResolvedValue(makeListResult([notification]));
    mockedCount.mockResolvedValue({ unread_count: 1 });

    const { result } = await renderNotifications();
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(() => {
      result.current.resetNotifications();
    });

    expect(result.current.notifications).toEqual([]);
    expect(result.current.unreadCount).toBe(0);
    expect(mockedList).toHaveBeenCalledTimes(1);
    expect(mockedCount).toHaveBeenCalledTimes(1);
  });
});

describe('NotificationsContext foreground refresh', () => {
  it('refreshes the unread count on background to active transition', async () => {
    mockedCount.mockResolvedValue({ unread_count: 1 });

    const { result } = await renderNotifications();
    await waitFor(() => expect(result.current.unreadCount).toBe(1));
    await waitFor(() => expect(result.current.loading).toBe(false));

    mockedCount.mockResolvedValue({ unread_count: 5 });

    await act(async () => {
      appStateHandler?.('background');
      appStateHandler?.('active');
    });

    await waitFor(() => expect(result.current.unreadCount).toBe(5));
    expect(mockedCount).toHaveBeenCalledTimes(2);
  });

  it('does not duplicate foreground unread-count requests', async () => {
    mockedCount.mockResolvedValue({ unread_count: 1 });

    const { result } = await renderNotifications();
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(mockedCount).toHaveBeenCalledTimes(1);

    const foregroundCount = deferred<{ unread_count: number }>();
    mockedCount.mockReturnValue(foregroundCount.promise);

    await act(async () => {
      appStateHandler?.('background');
      appStateHandler?.('active');
      appStateHandler?.('background');
      appStateHandler?.('active');
    });

    expect(mockedCount).toHaveBeenCalledTimes(2);

    await act(async () => {
      foregroundCount.resolve({ unread_count: 4 });
    });

    await waitFor(() => expect(result.current.unreadCount).toBe(4));
    expect(mockedCount).toHaveBeenCalledTimes(2);
  });
});
