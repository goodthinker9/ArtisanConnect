import * as Notifications from 'expo-notifications';
import { router, useRootNavigationState } from 'expo-router';
import React, { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';

import { useAuth } from '@/context/AuthContext';
import { useNotifications } from '@/context/NotificationsContext';
import {
  addPushTokenListener,
  handleExpoPushTokenChange,
  isPushSupported,
  readPendingCleanup,
  registerPushTokenForAccount,
  retryPendingCleanup,
} from '@/services/pushRegistration';
import { NotificationMetadata, NotificationRecord } from '@/types/notification';
import { resolveNotificationDestination } from '@/utils/notificationRouting';

const MAX_TRACKED_IDS = 50;
const FOREGROUND_REFRESH_THROTTLE_MS = 1000;

const SAFE_METADATA_KEYS = [
  'order_id',
  'order_reference',
  'status',
  'payment_id',
  'tx_ref',
  'product_id',
  'product_name',
  'delivery_id',
  'milestone',
  'fulfillment_id',
  'order_item_id',
  'artisan_profile_id',
  'review_id',
  'submission_round',
  'decision',
  'event',
] as const;

let foregroundHandlerConfigured = false;

export function configureForegroundNotificationHandler(): void {
  if (foregroundHandlerConfigured || Platform.OS === 'web') {
    return;
  }
  if (typeof Notifications.setNotificationHandler !== 'function') {
    return;
  }
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: true,
      }),
    });
    foregroundHandlerConfigured = true;
  } catch {
    // Notification handler setup must never crash app startup.
  }
}

export function resetForegroundNotificationHandlerForTests(): void {
  foregroundHandlerConfigured = false;
}

/**
 * Safely converts an Expo push notification `data` payload into a normalized
 * NotificationRecord for `resolveNotificationDestination()`.
 * Never reads arbitrary URLs, route names, or deep-link strings.
 */
export function buildNotificationRecordFromPushPayload(
  rawData: unknown,
  identifier?: string
): NotificationRecord | null {
  if (!rawData || typeof rawData !== 'object' || Array.isArray(rawData)) {
    return null;
  }

  const data = rawData as Record<string, unknown>;
  const rawType = data.notification_type;
  if (typeof rawType !== 'string' || rawType.trim().length === 0) {
    return null;
  }

  const notificationId =
    typeof data.notification_id === 'string' && data.notification_id.trim().length > 0
      ? data.notification_id.trim()
      : typeof identifier === 'string' && identifier.trim().length > 0
        ? identifier.trim()
        : '';

  if (!notificationId) {
    return null;
  }

  const metadata: NotificationMetadata = {};
  for (const key of SAFE_METADATA_KEYS) {
    const value = data[key];
    if (
      value === null ||
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      metadata[key] = value as never;
    }
  }

  const relatedEntityType =
    typeof data.related_entity_type === 'string' && data.related_entity_type.trim().length > 0
      ? data.related_entity_type.trim()
      : null;

  const relatedEntityId =
    typeof data.related_entity_id === 'string' && data.related_entity_id.trim().length > 0
      ? data.related_entity_id.trim()
      : null;

  return {
    id: notificationId,
    notification_type: rawType.trim(),
    title: '',
    body: '',
    related_entity_type: relatedEntityType,
    related_entity_id: relatedEntityId,
    metadata,
    read_at: null,
    created_at: new Date().toISOString(),
  };
}

function getResponseDedupeKey(response: Notifications.NotificationResponse | null | undefined): string | null {
  if (!response || typeof response !== 'object') {
    return null;
  }
  const requestId = response.notification?.request?.identifier;
  if (typeof requestId !== 'string' || requestId.trim().length === 0) {
    return null;
  }
  const actionId =
    typeof response.actionIdentifier === 'string' && response.actionIdentifier.trim().length > 0
      ? response.actionIdentifier.trim()
      : 'default';
  return `${requestId.trim()}:${actionId}`;
}

function addBoundedId(set: Set<string>, id: string): void {
  if (set.size >= MAX_TRACKED_IDS) {
    const oldest = set.values().next().value;
    if (oldest !== undefined) {
      set.delete(oldest);
    }
  }
  set.add(id);
}

export function PushNotificationProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const {
    isAuthenticated,
    isBootstrapping,
    hasCompletedOnboarding,
    phase,
    user,
    accessToken,
  } = useAuth();
  const { refreshUnreadCount, refreshNotifications } = useNotifications();
  const rootNavigationState = useRootNavigationState();
  const isNavigationReady = Boolean(rootNavigationState?.key);

  const userIdRef = useRef<string | null>(null);
  const accessTokenRef = useRef<string | null>(null);
  const seenForegroundIdsRef = useRef<Set<string>>(new Set());
  const handledResponseKeysRef = useRef<Set<string>>(new Set());
  const lastForegroundRefreshAtRef = useRef<number>(0);
  const pendingResponseRef = useRef<Notifications.NotificationResponse | null>(null);

  const canRouteNotification =
    isAuthenticated &&
    !isBootstrapping &&
    Boolean(user) &&
    hasCompletedOnboarding &&
    phase !== 'suspended' &&
    phase !== 'identity_unavailable' &&
    isNavigationReady;

  const canRouteRef = useRef(canRouteNotification);
  const userRoleRef = useRef(user?.role ?? null);

  useEffect(() => {
    userIdRef.current = isAuthenticated && user ? user.id : null;
    accessTokenRef.current = accessToken;
    canRouteRef.current = canRouteNotification;
    userRoleRef.current = user?.role ?? null;
  }, [accessToken, canRouteNotification, isAuthenticated, user]);

  // Clear queued tap response on sign-out to prevent cross-account navigation.
  useEffect(() => {
    if (!isAuthenticated) {
      pendingResponseRef.current = null;
      seenForegroundIdsRef.current.clear();
    }
  }, [isAuthenticated]);

  // Configure foreground presentation behavior once on native platforms.
  useEffect(() => {
    configureForegroundNotificationHandler();
  }, []);

  const routeFromResponse = useCallback(
    (response: Notifications.NotificationResponse | null | undefined) => {
      const dedupeKey = getResponseDedupeKey(response);
      if (!dedupeKey || handledResponseKeysRef.current.has(dedupeKey)) {
        return;
      }

      const role = userRoleRef.current;
      if (!canRouteRef.current || !role || !response) {
        pendingResponseRef.current = response ?? null;
        return;
      }

      addBoundedId(handledResponseKeysRef.current, dedupeKey);
      pendingResponseRef.current = null;

      try {
        const record = buildNotificationRecordFromPushPayload(
          response.notification?.request?.content?.data,
          response.notification?.request?.identifier
        );
        if (!record) {
          return;
        }

        const destination = resolveNotificationDestination(record, role);
        if (destination.type === 'route') {
          if ('params' in destination && destination.params) {
            router.push({
              pathname: destination.pathname,
              params: destination.params,
            });
          } else {
            router.push(destination.pathname);
          }
          return;
        }

        if (destination.type === 'delivery_order_lookup') {
          router.push('/notifications');
        }
      } catch {
        // Malformed payloads or navigation errors must never crash the app.
      }
    },
    []
  );

  // Flush any queued cold-start or pre-auth notification tap once auth & navigation are ready.
  useEffect(() => {
    if (canRouteNotification && pendingResponseRef.current) {
      routeFromResponse(pendingResponseRef.current);
    }
  }, [canRouteNotification, routeFromResponse]);

  // Register device push token after authentication.
  useEffect(() => {
    if (!isAuthenticated || !user || !accessToken) return;

    let cancelled = false;
    const run = async () => {
      const pending = await readPendingCleanup();
      if (pending && pending.accountId !== user.id) {
        return;
      }

      const resolved = await retryPendingCleanup(user.id, accessToken);
      if (cancelled || !resolved) return;

      const stillPending = await readPendingCleanup();
      if (stillPending && stillPending.accountId !== user.id) return;

      try {
        await registerPushTokenForAccount(user.id, accessToken);
      } catch {
        // A 409 or network failure must not crash auth or in-app notifications.
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [accessToken, isAuthenticated, user]);

  // Handle Expo push token rotation.
  useEffect(() => {
    if (!isPushSupported()) return;

    const subscription = addPushTokenListener((expoToken) => {
      const accountId = userIdRef.current;
      const token = accessTokenRef.current;
      if (!accountId || !token) return;
      void handleExpoPushTokenChange(expoToken, accountId, token).catch(() => {});
    });

    return () => {
      subscription.remove();
    };
  }, []);

  // Refresh in-app notification state when a push arrives while foregrounded.
  useEffect(() => {
    if (Platform.OS === 'web' || !isAuthenticated || !user || !accessToken) {
      return;
    }
    if (typeof Notifications.addNotificationReceivedListener !== 'function') {
      return;
    }

    const subscription = Notifications.addNotificationReceivedListener((notification) => {
      try {
        const id = notification?.request?.identifier;
        if (typeof id === 'string' && id.length > 0) {
          if (seenForegroundIdsRef.current.has(id)) {
            return;
          }
          addBoundedId(seenForegroundIdsRef.current, id);
        }

        const now = Date.now();
        if (now - lastForegroundRefreshAtRef.current < FOREGROUND_REFRESH_THROTTLE_MS) {
          return;
        }
        lastForegroundRefreshAtRef.current = now;

        void refreshUnreadCount().catch(() => {});
        void refreshNotifications().catch(() => {});
      } catch {
        // Listener errors must never crash the app.
      }
    });

    return () => {
      subscription.remove();
    };
  }, [accessToken, isAuthenticated, refreshNotifications, refreshUnreadCount, user]);

  // Handle warm notification taps and cold-start launches from a notification tap.
  useEffect(() => {
    if (Platform.OS === 'web') {
      return;
    }

    let cancelled = false;

    if (typeof Notifications.getLastNotificationResponseAsync === 'function') {
      Notifications.getLastNotificationResponseAsync()
        .then((response) => {
          if (cancelled || !response) return;
          routeFromResponse(response);
        })
        .catch(() => {
          // Missing or unavailable launch response must never block startup.
        });
    }

    if (typeof Notifications.addNotificationResponseReceivedListener !== 'function') {
      return () => {
        cancelled = true;
      };
    }

    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      try {
        routeFromResponse(response);
      } catch {
        // Never crash on malformed notification responses.
      }
    });

    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, [routeFromResponse]);

  return <>{children}</>;
}
