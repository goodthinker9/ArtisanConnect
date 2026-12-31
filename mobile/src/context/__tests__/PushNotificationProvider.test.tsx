/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { act, cleanup, render, waitFor } from '@testing-library/react-native';
import React from 'react';
import { Platform } from 'react-native';

import {
  buildNotificationRecordFromPushPayload,
  PushNotificationProvider,
  resetForegroundNotificationHandlerForTests,
} from '@/context/PushNotificationProvider';

const mockPush = jest.fn();
const mockUseRootNavigationState = jest.fn();
const mockUseAuth = jest.fn();
const mockRefreshUnreadCount = jest.fn().mockResolvedValue(undefined);
const mockRefreshNotifications = jest.fn().mockResolvedValue(undefined);

const mockSetNotificationHandler = jest.fn();
const mockGetLastNotificationResponseAsync = jest.fn();
let receivedListener: ((notification: any) => void) | null = null;
let responseListener: ((response: any) => void) | null = null;
const mockReceivedRemove = jest.fn();
const mockResponseRemove = jest.fn();
const mockTokenRemove = jest.fn();

jest.mock('expo-router', () => ({
  router: { push: (...args: any[]) => mockPush(...args) },
  useRootNavigationState: () => mockUseRootNavigationState(),
}));

jest.mock('expo-notifications', () => ({
  setNotificationHandler: (...args: any[]) => mockSetNotificationHandler(...args),
  getLastNotificationResponseAsync: () => mockGetLastNotificationResponseAsync(),
  addNotificationReceivedListener: (cb: (notification: any) => void) => {
    receivedListener = cb;
    return { remove: mockReceivedRemove };
  },
  addNotificationResponseReceivedListener: (cb: (response: any) => void) => {
    responseListener = cb;
    return { remove: mockResponseRemove };
  },
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

jest.mock('@/context/NotificationsContext', () => ({
  useNotifications: () => ({
    refreshUnreadCount: mockRefreshUnreadCount,
    refreshNotifications: mockRefreshNotifications,
  }),
}));

jest.mock('@/services/pushRegistration', () => ({
  addPushTokenListener: () => ({ remove: mockTokenRemove }),
  handleExpoPushTokenChange: jest.fn().mockResolvedValue(null),
  isPushSupported: () => true,
  readPendingCleanup: jest.fn().mockResolvedValue(null),
  registerPushTokenForAccount: jest.fn().mockResolvedValue(null),
  retryPendingCleanup: jest.fn().mockResolvedValue(true),
}));

const ORDER_ID = '11111111-1111-4111-8111-111111111111';

function makeAuth(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    isAuthenticated: true,
    isBootstrapping: false,
    hasCompletedOnboarding: true,
    phase: 'authenticated',
    user: { id: 'user-1', role: 'customer' },
    accessToken: 'token-1',
    ...overrides,
  };
}

function makeResponse(identifier: string, data: Record<string, unknown>, actionIdentifier = 'default') {
  return {
    actionIdentifier,
    notification: {
      request: {
        identifier,
        content: { data },
      },
    },
  };
}

describe('buildNotificationRecordFromPushPayload', () => {
  it('returns null for missing, non-object, array, or missing-type payloads', () => {
    expect(buildNotificationRecordFromPushPayload(null, 'id-1')).toBeNull();
    expect(buildNotificationRecordFromPushPayload('bad', 'id-1')).toBeNull();
    expect(buildNotificationRecordFromPushPayload([], 'id-1')).toBeNull();
    expect(buildNotificationRecordFromPushPayload({ url: 'https://evil.test' }, 'id-1')).toBeNull();
  });

  it('strips untrusted route/url keys and preserves allowlisted metadata', () => {
    const record = buildNotificationRecordFromPushPayload(
      {
        notification_id: 'n-1',
        notification_type: 'order_status_changed',
        related_entity_type: 'order',
        order_id: ORDER_ID,
        url: 'https://evil.example/phish',
        route: '/admin/secret',
        deep_link: 'artisanconnect://admin',
      },
      'req-1'
    );

    expect(record?.id).toBe('n-1');
    expect(record?.metadata).toEqual({ order_id: ORDER_ID });
    expect((record?.metadata as any).url).toBeUndefined();
    expect((record?.metadata as any).route).toBeUndefined();
    expect((record?.metadata as any).deep_link).toBeUndefined();
  });
});

describe('PushNotificationProvider', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetForegroundNotificationHandlerForTests();
    Platform.OS = 'android';
    receivedListener = null;
    responseListener = null;
    mockUseRootNavigationState.mockReturnValue({ key: 'root-nav-ready' });
    mockUseAuth.mockReturnValue(makeAuth());
    mockGetLastNotificationResponseAsync.mockResolvedValue(null);
  });

  afterEach(() => {
    cleanup();
  });

  it('configures foreground notification presentation handler with SDK 58 behavior', async () => {
    await render(
      <PushNotificationProvider>
        <React.Fragment />
      </PushNotificationProvider>
    );

    expect(mockSetNotificationHandler).toHaveBeenCalledTimes(1);
    const handlerConfig = mockSetNotificationHandler.mock.calls[0][0];
    await expect(handlerConfig.handleNotification()).resolves.toEqual({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    });
  });

  it('refreshes unread count and list on foreground push and deduplicates repeated IDs', async () => {
    await render(
      <PushNotificationProvider>
        <React.Fragment />
      </PushNotificationProvider>
    );

    expect(receivedListener).not.toBeNull();

    await act(async () => {
      receivedListener?.({ request: { identifier: 'fg-1', content: { data: {} } } });
      receivedListener?.({ request: { identifier: 'fg-1', content: { data: {} } } });
    });

    expect(mockRefreshUnreadCount).toHaveBeenCalledTimes(1);
    expect(mockRefreshNotifications).toHaveBeenCalledTimes(1);
  });

  it('routes customer order tap via resolveNotificationDestination and deduplicates repeats', async () => {
    await render(
      <PushNotificationProvider>
        <React.Fragment />
      </PushNotificationProvider>
    );

    const tap = makeResponse('resp-1', {
      notification_id: 'n-1',
      notification_type: 'order_status_changed',
      related_entity_type: 'order',
      order_id: ORDER_ID,
      url: 'https://evil.example',
    });

    await act(async () => {
      responseListener?.(tap);
      responseListener?.(tap);
    });

    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/order/[id]',
      params: { id: ORDER_ID },
    });
  });

  it('routes artisan new_order tap to /artisan/orders/[id]', async () => {
    mockUseAuth.mockReturnValue(
      makeAuth({ user: { id: 'artisan-1', role: 'artisan' } })
    );

    await render(
      <PushNotificationProvider>
        <React.Fragment />
      </PushNotificationProvider>
    );

    await act(async () => {
      responseListener?.(
        makeResponse('resp-art-1', {
          notification_id: 'n-art-1',
          notification_type: 'new_order',
          related_entity_type: 'order',
          order_id: ORDER_ID,
        })
      );
    });

    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/artisan/orders/[id]',
      params: { id: ORDER_ID },
    });
  });

  it('safely ignores malformed or unsupported notification payloads', async () => {
    await render(
      <PushNotificationProvider>
        <React.Fragment />
      </PushNotificationProvider>
    );

    await act(async () => {
      responseListener?.(
        makeResponse('resp-bad-1', {
          route: '/secret',
          url: 'https://evil.example',
        })
      );
      responseListener?.(
        makeResponse('resp-bad-2', {
          notification_id: 'n-2',
          notification_type: 'order_status_changed',
          related_entity_type: 'order',
          order_id: 'not-a-uuid',
        })
      );
    });

    expect(mockPush).not.toHaveBeenCalled();
  });

  it('waits until auth, onboarding, and navigation are ready before routing cold-start tap', async () => {
    mockUseAuth.mockReturnValue(
      makeAuth({ isBootstrapping: true, isAuthenticated: false, user: null, accessToken: null })
    );
    mockUseRootNavigationState.mockReturnValue({ key: undefined });
    mockGetLastNotificationResponseAsync.mockResolvedValue(
      makeResponse('cold-1', {
        notification_id: 'n-cold',
        notification_type: 'payment_succeeded',
        related_entity_type: 'payment',
        order_id: ORDER_ID,
      })
    );

    const view = await render(
      <PushNotificationProvider>
        <React.Fragment />
      </PushNotificationProvider>
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(mockPush).not.toHaveBeenCalled();

    // Still waiting while suspended or onboarding incomplete.
    mockUseAuth.mockReturnValue(
      makeAuth({ hasCompletedOnboarding: false })
    );
    mockUseRootNavigationState.mockReturnValue({ key: 'root-nav-ready' });
    await view.rerender(
      <PushNotificationProvider>
        <React.Fragment />
      </PushNotificationProvider>
    );
    expect(mockPush).not.toHaveBeenCalled();

    // Now fully ready — routes exactly once.
    mockUseAuth.mockReturnValue(makeAuth());
    await view.rerender(
      <PushNotificationProvider>
        <React.Fragment />
      </PushNotificationProvider>
    );

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledTimes(1);
    });
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/order/[id]',
      params: { id: ORDER_ID },
    });
  });

  it('does not route queued cold-start tap when account is suspended or identity unavailable', async () => {
    mockUseAuth.mockReturnValue(makeAuth({ phase: 'suspended' }));
    mockGetLastNotificationResponseAsync.mockResolvedValue(
      makeResponse('cold-susp', {
        notification_id: 'n-susp',
        notification_type: 'order_status_changed',
        related_entity_type: 'order',
        order_id: ORDER_ID,
      })
    );

    const view = await render(
      <PushNotificationProvider>
        <React.Fragment />
      </PushNotificationProvider>
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockPush).not.toHaveBeenCalled();

    mockUseAuth.mockReturnValue(makeAuth({ phase: 'identity_unavailable' }));
    await view.rerender(
      <PushNotificationProvider>
        <React.Fragment />
      </PushNotificationProvider>
    );
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('handles getLastNotificationResponseAsync rejection gracefully and cleans up listeners', async () => {
    mockGetLastNotificationResponseAsync.mockRejectedValue(new Error('native error'));

    const view = await render(
      <PushNotificationProvider>
        <React.Fragment />
      </PushNotificationProvider>
    );

    await act(async () => {
      await Promise.resolve();
    });

    await view.unmount();

    expect(mockTokenRemove).toHaveBeenCalledTimes(1);
    expect(mockReceivedRemove).toHaveBeenCalledTimes(1);
    expect(mockResponseRemove).toHaveBeenCalledTimes(1);
  });
});
