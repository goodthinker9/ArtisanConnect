import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, AppStateStatus } from 'react-native';

import { useAuth } from '@/context/AuthContext';
import { ApiError } from '@/lib/api';
import {
  formatNotificationError,
  getNotificationUnreadCount,
  listNotifications,
  markNotificationRead as markNotificationReadRequest,
  markNotificationsReadAll,
} from '@/services/notificationsApi';
import {
  NotificationPagination,
  NotificationRecord,
} from '@/types/notification';

const PAGE_LIMIT = 20;

const INITIAL_PAGINATION: NotificationPagination = {
  page: 1,
  limit: PAGE_LIMIT,
  total: 0,
  total_pages: 0,
};

export interface NotificationsContextValue {
  notifications: NotificationRecord[];
  unreadCount: number;
  pagination: NotificationPagination;
  loading: boolean;
  refreshing: boolean;
  loadingMore: boolean;
  error: string | null;
  loadMoreError: string | null;
  unreadCountError: string | null;
  pendingReadIds: string[];
  markingAllRead: boolean;
  actionError: string | null;
  refreshNotifications: () => Promise<void>;
  loadMoreNotifications: () => Promise<void>;
  refreshUnreadCount: () => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  resetNotifications: () => void;
}

const NotificationsContext = createContext<NotificationsContextValue | null>(null);

function isAuthFailure(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.status === 401 ||
      error.code === 'UNAUTHORIZED' ||
      error.code === 'INVALID_TOKEN' ||
      error.code === 'ACCOUNT_INACTIVE')
  );
}

function isNotFoundFailure(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.status === 404 || error.code === 'NOTIFICATION_NOT_FOUND')
  );
}

function mergeUniqueNotifications(
  existing: NotificationRecord[],
  incoming: NotificationRecord[]
): NotificationRecord[] {
  const seen = new Set(existing.map((item) => item.id));
  const merged = [...existing];
  for (const item of incoming) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

type AuthFailureTarget = 'list' | 'unread' | 'action';

export function NotificationsProvider({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, user, accessToken } = useAuth();

  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [pagination, setPagination] = useState<NotificationPagination>(INITIAL_PAGINATION);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [unreadCountError, setUnreadCountError] = useState<string | null>(null);
  const [pendingReadIds, setPendingReadIds] = useState<string[]>([]);
  const [markingAllRead, setMarkingAllRead] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const activeUserIdRef = useRef<string | null>(null);
  const accessTokenRef = useRef<string | null>(accessToken);
  const accountEpochRef = useRef(0);
  const listEpochRef = useRef(0);
  const unreadSeqRef = useRef(0);

  const listAbortRef = useRef<AbortController | null>(null);
  const loadMoreAbortRef = useRef<AbortController | null>(null);
  const unreadAbortRef = useRef<AbortController | null>(null);
  const markAllAbortRef = useRef<AbortController | null>(null);
  const pendingReadControllersRef = useRef<Map<string, AbortController>>(new Map());

  const loadingRef = useRef(false);
  const refreshingRef = useRef(false);
  const loadingMoreRef = useRef(false);
  const unreadInFlightRef = useRef(false);
  const markingAllReadRef = useRef(false);

  const notificationsRef = useRef<NotificationRecord[]>([]);
  const paginationRef = useRef<NotificationPagination>(INITIAL_PAGINATION);
  const pendingReadIdsRef = useRef<Set<string>>(new Set());

  const appStateRef = useRef<string>(AppState.currentState ?? 'active');

  // The token can rotate for the same user without changing notification state.
  accessTokenRef.current = accessToken;

  const abortAllRequests = useCallback(() => {
    listAbortRef.current?.abort();
    listAbortRef.current = null;
    loadMoreAbortRef.current?.abort();
    loadMoreAbortRef.current = null;
    unreadAbortRef.current?.abort();
    unreadAbortRef.current = null;
    markAllAbortRef.current?.abort();
    markAllAbortRef.current = null;
    for (const controller of pendingReadControllersRef.current.values()) {
      controller.abort();
    }
    pendingReadControllersRef.current.clear();
  }, []);

  const clearNotificationState = useCallback(() => {
    notificationsRef.current = [];
    paginationRef.current = INITIAL_PAGINATION;
    pendingReadIdsRef.current = new Set();
    loadingRef.current = false;
    refreshingRef.current = false;
    loadingMoreRef.current = false;
    unreadInFlightRef.current = false;
    markingAllReadRef.current = false;

    if (!mountedRef.current) return;

    setNotifications([]);
    setUnreadCount(0);
    setPagination(INITIAL_PAGINATION);
    setLoading(false);
    setRefreshing(false);
    setLoadingMore(false);
    setError(null);
    setLoadMoreError(null);
    setUnreadCountError(null);
    setPendingReadIds([]);
    setMarkingAllRead(false);
    setActionError(null);
  }, []);

  const invalidateAndClear = useCallback(() => {
    accountEpochRef.current += 1;
    listEpochRef.current += 1;
    unreadSeqRef.current += 1;
    abortAllRequests();
    clearNotificationState();
  }, [abortAllRequests, clearNotificationState]);

  const handleAuthFailure = useCallback(
    (
      expectedUserId: string,
      epoch: number,
      err: unknown,
      target: AuthFailureTarget
    ) => {
      if (
        !mountedRef.current ||
        accountEpochRef.current !== epoch ||
        activeUserIdRef.current !== expectedUserId
      ) {
        return;
      }
      const message = formatNotificationError(err);
      invalidateAndClear();
      if (target === 'unread') {
        setUnreadCountError(message);
      } else if (target === 'action') {
        setActionError(message);
      } else {
        setError(message);
      }
    },
    [invalidateAndClear]
  );

  const loadUnreadInternal = useCallback(
    async (expectedUserId: string, token: string, epoch: number) => {
      if (unreadInFlightRef.current) return;
      unreadInFlightRef.current = true;
      const seq = ++unreadSeqRef.current;
      unreadAbortRef.current?.abort();
      const controller = new AbortController();
      unreadAbortRef.current = controller;

      const isCurrent = () =>
        mountedRef.current &&
        !controller.signal.aborted &&
        seq === unreadSeqRef.current &&
        accountEpochRef.current === epoch &&
        activeUserIdRef.current === expectedUserId;

      try {
        const result = await getNotificationUnreadCount(token, controller.signal);
        if (!isCurrent()) return;
        setUnreadCount(result.unread_count);
        setUnreadCountError(null);
      } catch (err) {
        if (!isCurrent()) return;
        if (isAuthFailure(err)) {
          handleAuthFailure(expectedUserId, epoch, err, 'unread');
          return;
        }
        setUnreadCountError(formatNotificationError(err));
      } finally {
        if (unreadAbortRef.current === controller) {
          unreadAbortRef.current = null;
        }
        if (seq === unreadSeqRef.current) {
          unreadInFlightRef.current = false;
        }
      }
    },
    [handleAuthFailure]
  );

  const loadFirstPageInternal = useCallback(
    async (
      mode: 'initial' | 'refresh',
      expectedUserId: string,
      token: string,
      epoch: number
    ) => {
      if (mode === 'refresh') {
        if (loadingRef.current || refreshingRef.current) return;
        refreshingRef.current = true;
        if (mountedRef.current) setRefreshing(true);
      } else {
        if (loadingRef.current) return;
        loadingRef.current = true;
        if (mountedRef.current) setLoading(true);
      }

      listEpochRef.current += 1;
      const requestEpoch = listEpochRef.current;
      loadMoreAbortRef.current?.abort();
      loadMoreAbortRef.current = null;
      loadingMoreRef.current = false;
      if (mountedRef.current) setLoadingMore(false);

      listAbortRef.current?.abort();
      const controller = new AbortController();
      listAbortRef.current = controller;
      if (mountedRef.current) setError(null);

      const isCurrent = () =>
        mountedRef.current &&
        !controller.signal.aborted &&
        requestEpoch === listEpochRef.current &&
        accountEpochRef.current === epoch &&
        activeUserIdRef.current === expectedUserId;

      try {
        const result = await listNotifications(
          token,
          { page: 1, limit: PAGE_LIMIT },
          controller.signal
        );
        if (!isCurrent()) return;
        notificationsRef.current = result.notifications;
        paginationRef.current = result.pagination;
        setNotifications(result.notifications);
        setPagination(result.pagination);
        setError(null);
      } catch (err) {
        if (!isCurrent()) return;
        if (isAuthFailure(err)) {
          handleAuthFailure(expectedUserId, epoch, err, 'list');
          return;
        }
        setError(formatNotificationError(err));
      } finally {
        if (listAbortRef.current === controller) {
          listAbortRef.current = null;
        }
        if (
          accountEpochRef.current === epoch &&
          activeUserIdRef.current === expectedUserId
        ) {
          if (mode === 'refresh') {
            refreshingRef.current = false;
            if (mountedRef.current) setRefreshing(false);
          } else {
            loadingRef.current = false;
            if (mountedRef.current) setLoading(false);
          }
        }
      }
    },
    [handleAuthFailure]
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      accountEpochRef.current += 1;
      listEpochRef.current += 1;
      unreadSeqRef.current += 1;
      abortAllRequests();
    };
  }, [abortAllRequests]);

  // Account scope: reset immediately on logout or user ID change, then load for
  // the new user. Token rotation for the same user ID does nothing here.
  useEffect(() => {
    const nextUserId = isAuthenticated && user ? user.id : null;
    const previousUserId = activeUserIdRef.current;
    if (previousUserId === nextUserId) return;

    activeUserIdRef.current = nextUserId;
    invalidateAndClear();

    if (!nextUserId) return;

    const token = accessTokenRef.current;
    if (!token) return;

    const epoch = accountEpochRef.current;
    void loadFirstPageInternal('initial', nextUserId, token, epoch);
    void loadUnreadInternal(nextUserId, token, epoch);
  }, [
    accessToken,
    isAuthenticated,
    user,
    invalidateAndClear,
    loadFirstPageInternal,
    loadUnreadInternal,
  ]);

  // Refresh the unread count when the app returns to the foreground. No polling.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      const previousState = appStateRef.current;
      appStateRef.current = nextState;
      if (previousState !== 'active' && nextState === 'active') {
        const userId = activeUserIdRef.current;
        const token = accessTokenRef.current;
        if (!userId || !token) return;
        void loadUnreadInternal(userId, token, accountEpochRef.current);
      }
    });

    return () => {
      subscription.remove();
    };
  }, [loadUnreadInternal]);

  const refreshNotifications = useCallback(async () => {
    const userId = activeUserIdRef.current;
    const token = accessTokenRef.current;
    if (!userId || !token) return;
    if (loadingRef.current || refreshingRef.current) return;
    const epoch = accountEpochRef.current;
    await Promise.all([
      loadFirstPageInternal('refresh', userId, token, epoch),
      loadUnreadInternal(userId, token, epoch),
    ]);
  }, [loadFirstPageInternal, loadUnreadInternal]);

  const refreshUnreadCount = useCallback(async () => {
    const userId = activeUserIdRef.current;
    const token = accessTokenRef.current;
    if (!userId || !token) return;
    await loadUnreadInternal(userId, token, accountEpochRef.current);
  }, [loadUnreadInternal]);

  const loadMoreNotifications = useCallback(async () => {
    const userId = activeUserIdRef.current;
    const token = accessTokenRef.current;
    if (!userId || !token) return;
    if (loadingRef.current || refreshingRef.current || loadingMoreRef.current) return;

    const currentPagination = paginationRef.current;
    if (currentPagination.page >= currentPagination.total_pages) return;

    loadingMoreRef.current = true;
    if (mountedRef.current) {
      setLoadingMore(true);
      setLoadMoreError(null);
    }

    const epoch = accountEpochRef.current;
    const listEpoch = listEpochRef.current;
    const nextPage = currentPagination.page + 1;
    const controller = new AbortController();
    loadMoreAbortRef.current = controller;

    const isCurrent = () =>
      mountedRef.current &&
      !controller.signal.aborted &&
      epoch === accountEpochRef.current &&
      activeUserIdRef.current === userId &&
      listEpoch === listEpochRef.current;

    try {
      const result = await listNotifications(
        token,
        { page: nextPage, limit: PAGE_LIMIT },
        controller.signal
      );
      if (!isCurrent()) return;
      const merged = mergeUniqueNotifications(
        notificationsRef.current,
        result.notifications
      );
      notificationsRef.current = merged;
      paginationRef.current = result.pagination;
      setNotifications(merged);
      setPagination(result.pagination);
    } catch (err) {
      if (!isCurrent()) return;
      if (isAuthFailure(err)) {
        handleAuthFailure(userId, epoch, err, 'list');
        return;
      }
      setLoadMoreError(formatNotificationError(err));
    } finally {
      if (loadMoreAbortRef.current === controller) {
        loadMoreAbortRef.current = null;
      }
      if (
        epoch === accountEpochRef.current &&
        activeUserIdRef.current === userId
      ) {
        loadingMoreRef.current = false;
        if (mountedRef.current) setLoadingMore(false);
      }
    }
  }, [handleAuthFailure]);

  const markNotificationRead = useCallback(
    async (id: string) => {
      const userId = activeUserIdRef.current;
      const token = accessTokenRef.current;
      if (!userId || !token) return;
      if (pendingReadIdsRef.current.has(id)) return;

      const epoch = accountEpochRef.current;
      pendingReadIdsRef.current.add(id);
      if (mountedRef.current) {
        setPendingReadIds(Array.from(pendingReadIdsRef.current));
        setActionError(null);
      }

      const controller = new AbortController();
      pendingReadControllersRef.current.set(id, controller);
      let shouldRefreshAfterNotFound = false;

      const isCurrent = () =>
        mountedRef.current &&
        !controller.signal.aborted &&
        epoch === accountEpochRef.current &&
        activeUserIdRef.current === userId;

      try {
        const existing = notificationsRef.current.find((item) => item.id === id);
        const wasUnread = existing ? existing.read_at === null : false;
        const result = await markNotificationReadRequest(
          token,
          id,
          controller.signal
        );
        if (!isCurrent()) return;

        const updated = result.notification;
        const next = notificationsRef.current.map((item) =>
          item.id === id ? updated : item
        );
        notificationsRef.current = next;
        setNotifications(next);
        if (wasUnread) {
          setUnreadCount((previous) => Math.max(0, previous - 1));
        }
      } catch (err) {
        if (!isCurrent()) return;
        if (isAuthFailure(err)) {
          handleAuthFailure(userId, epoch, err, 'action');
          return;
        }
        setActionError(formatNotificationError(err));
        if (isNotFoundFailure(err)) {
          shouldRefreshAfterNotFound = true;
        }
      } finally {
        if (pendingReadControllersRef.current.get(id) === controller) {
          pendingReadControllersRef.current.delete(id);
        }
        if (
          epoch === accountEpochRef.current &&
          activeUserIdRef.current === userId
        ) {
          pendingReadIdsRef.current.delete(id);
          if (mountedRef.current) {
            setPendingReadIds(Array.from(pendingReadIdsRef.current));
          }
        }
      }

      if (
        shouldRefreshAfterNotFound &&
        epoch === accountEpochRef.current &&
        activeUserIdRef.current === userId &&
        !loadingRef.current &&
        !refreshingRef.current
      ) {
        await Promise.all([
          loadFirstPageInternal('refresh', userId, token, epoch),
          loadUnreadInternal(userId, token, epoch),
        ]);
      }
    },
    [handleAuthFailure, loadFirstPageInternal, loadUnreadInternal]
  );

  const markAllNotificationsRead = useCallback(async () => {
    const userId = activeUserIdRef.current;
    const token = accessTokenRef.current;
    if (!userId || !token) return;
    if (markingAllReadRef.current) return;

    markingAllReadRef.current = true;
    if (mountedRef.current) {
      setMarkingAllRead(true);
      setActionError(null);
    }

    const epoch = accountEpochRef.current;
    const controller = new AbortController();
    markAllAbortRef.current = controller;

    const isCurrent = () =>
      mountedRef.current &&
      !controller.signal.aborted &&
      epoch === accountEpochRef.current &&
      activeUserIdRef.current === userId;

    try {
      await markNotificationsReadAll(token, controller.signal);
      if (!isCurrent()) return;

      const readAt = new Date().toISOString();
      const next = notificationsRef.current.map((item) =>
        item.read_at === null ? { ...item, read_at: readAt } : item
      );
      notificationsRef.current = next;
      setNotifications(next);
      setUnreadCount(0);
      setUnreadCountError(null);
      setActionError(null);
    } catch (err) {
      if (!isCurrent()) return;
      if (isAuthFailure(err)) {
        handleAuthFailure(userId, epoch, err, 'action');
        return;
      }
      setActionError(formatNotificationError(err));
    } finally {
      if (markAllAbortRef.current === controller) {
        markAllAbortRef.current = null;
      }
      if (
        epoch === accountEpochRef.current &&
        activeUserIdRef.current === userId
      ) {
        markingAllReadRef.current = false;
        if (mountedRef.current) setMarkingAllRead(false);
      }
    }
  }, [handleAuthFailure]);

  const resetNotifications = useCallback(() => {
    invalidateAndClear();
  }, [invalidateAndClear]);

  const value = useMemo<NotificationsContextValue>(
    () => ({
      notifications,
      unreadCount,
      pagination,
      loading,
      refreshing,
      loadingMore,
      error,
      loadMoreError,
      unreadCountError,
      pendingReadIds,
      markingAllRead,
      actionError,
      refreshNotifications,
      loadMoreNotifications,
      refreshUnreadCount,
      markNotificationRead,
      markAllNotificationsRead,
      resetNotifications,
    }),
    [
      notifications,
      unreadCount,
      pagination,
      loading,
      refreshing,
      loadingMore,
      error,
      loadMoreError,
      unreadCountError,
      pendingReadIds,
      markingAllRead,
      actionError,
      refreshNotifications,
      loadMoreNotifications,
      refreshUnreadCount,
      markNotificationRead,
      markAllNotificationsRead,
      resetNotifications,
    ]
  );

  return (
    <NotificationsContext.Provider value={value}>
      {children}
    </NotificationsContext.Provider>
  );
}

export function useNotifications(): NotificationsContextValue {
  const ctx = useContext(NotificationsContext);
  if (!ctx) {
    throw new Error('useNotifications must be used inside a NotificationsProvider');
  }
  return ctx;
}
