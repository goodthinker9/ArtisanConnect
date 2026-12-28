import React, { useEffect, useRef } from 'react';

import { useAuth } from '@/context/AuthContext';
import {
  addPushTokenListener,
  handleExpoPushTokenChange,
  isPushSupported,
  readPendingCleanup,
  registerPushTokenForAccount,
  retryPendingCleanup,
} from '@/services/pushRegistration';

export function PushNotificationProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { isAuthenticated, user, accessToken } = useAuth();

  const userIdRef = useRef<string | null>(null);
  const accessTokenRef = useRef<string | null>(null);

  useEffect(() => {
    userIdRef.current = isAuthenticated && user ? user.id : null;
    accessTokenRef.current = accessToken;
  }, [accessToken, isAuthenticated, user]);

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

  return <>{children}</>;
}
