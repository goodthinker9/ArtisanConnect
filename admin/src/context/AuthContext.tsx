import { AuthError, Session } from '@supabase/supabase-js';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { isEnvConfigured } from '../config/env';
import { ApiError, ApiNetworkError, fetchAuthMe } from '../lib/api';
import { getSupabaseClient } from '../lib/supabase';
import { AdminUser, AuthPhase, SignInResult } from '../types/auth';

interface AuthContextValue {
  phase: AuthPhase;
  user: AdminUser | null;
  isAuthenticatedAdmin: boolean;
  sessionNotice: string | null;
  unauthorizedReason: string | null;
  verificationError: string | null;
  signIn: (email: string, password: string) => Promise<SignInResult>;
  signOut: () => Promise<void>;
  retryVerification: () => Promise<void>;
  returnToSignIn: () => Promise<void>;
  clearSessionNotice: () => void;
  updateAuthenticatedUser: (nextUser: AdminUser) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function mapSupabaseSignInError(error: AuthError): string {
  const code = error.code ?? '';
  const msg = error.message.toLowerCase();

  if (error.name === 'AuthRetryableFetchError' || error.status === 0) {
    return 'Could not reach Supabase Auth. Check your internet connection and try again.';
  }
  if (code === 'invalid_credentials' || msg.includes('invalid login credentials')) {
    return 'Incorrect email or password.';
  }
  if (code === 'email_not_confirmed' || msg.includes('email not confirmed')) {
    return 'This email address has not been confirmed yet.';
  }
  if (
    code === 'over_email_send_rate_limit' ||
    code === 'over_request_rate_limit' ||
    error.status === 429 ||
    msg.includes('rate limit') ||
    msg.includes('too many')
  ) {
    return 'Too many sign-in attempts. Wait a moment and try again.';
  }
  return 'Unable to sign in. Check your credentials and try again.';
}

export function isEligibleAdminUser(user: AdminUser | null): user is AdminUser {
  return Boolean(user && user.role === 'admin' && user.account_status === 'active');
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [phase, setPhase] = useState<AuthPhase>(
    isEnvConfigured ? 'initializing' : 'unauthenticated'
  );
  const [user, setUser] = useState<AdminUser | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [unauthorizedReason, setUnauthorizedReason] = useState<string | null>(null);
  const [verificationError, setVerificationError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const verificationSeqRef = useRef(0);
  const verifiedTokenRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ token: string; promise: Promise<void> } | null>(null);
  const signInInFlightRef = useRef<Promise<SignInResult> | null>(null);
  const suppressSignedOutRef = useRef(false);

  const clearLocalSession = useCallback(
    async (options: { preserveUnauthorized?: boolean; notice?: string } = {}) => {
      const client = getSupabaseClient();
      verifiedTokenRef.current = null;

      if (client) {
        if (options.preserveUnauthorized) {
          suppressSignedOutRef.current = true;
        }
        try {
          await client.auth.signOut({ scope: 'local' });
        } catch {
          // Local auth state is still cleared below.
        } finally {
          suppressSignedOutRef.current = false;
        }
      }

      if (!mountedRef.current) return;

      setUser(null);
      if (!options.preserveUnauthorized) {
        setUnauthorizedReason(null);
        setVerificationError(null);
        setSessionNotice(options.notice ?? null);
        setPhase('unauthenticated');
      }
    },
    []
  );

  const verifyWithBackend = useCallback(
    async (session: Session): Promise<void> => {
      const client = getSupabaseClient();
      if (!client || !isEnvConfigured) {
        if (mountedRef.current) {
          setUser(null);
          setPhase('unauthenticated');
        }
        return;
      }

      const seq = ++verificationSeqRef.current;
      const isCurrent = () => mountedRef.current && seq === verificationSeqRef.current;

      const evaluate = async (
        token: string,
        alreadyRetried: boolean
      ): Promise<void> => {
        try {
          const authMe = await fetchAuthMe(token);
          if (!isCurrent()) return;

          const candidate = authMe.user;
          if (candidate.account_status !== 'active') {
            setUnauthorizedReason(
              `This account is ${candidate.account_status} and cannot access the admin dashboard.`
            );
            setVerificationError(null);
            setSessionNotice(null);
            setPhase('unauthorized');
            await clearLocalSession({ preserveUnauthorized: true });
            return;
          }

          if (candidate.role !== 'admin') {
            setUnauthorizedReason(
              `Administrator access is required. Accounts with role "${candidate.role}" cannot access the admin dashboard.`
            );
            setVerificationError(null);
            setSessionNotice(null);
            setPhase('unauthorized');
            await clearLocalSession({ preserveUnauthorized: true });
            return;
          }

          verifiedTokenRef.current = token;
          setUser(candidate);
          setUnauthorizedReason(null);
          setVerificationError(null);
          setSessionNotice(null);
          setPhase('authenticated');
        } catch (err) {
          if (!isCurrent()) return;

          if (err instanceof ApiError) {
            if (err.status === 401) {
              if (!alreadyRetried && err.code !== 'USER_NOT_FOUND') {
                const { data, error: refreshError } = await client.auth.refreshSession();
                if (!isCurrent()) return;

                const refreshedToken = data.session?.access_token;
                if (!refreshError && refreshedToken && refreshedToken !== token) {
                  await evaluate(refreshedToken, true);
                  return;
                }
              }

              await clearLocalSession({
                notice: 'Your session is invalid or expired. Please sign in again.',
              });
              return;
            }

            if (err.status === 403) {
              setUnauthorizedReason(
                err.message ||
                  'Your account is not authorized to access the admin dashboard.'
              );
              setVerificationError(null);
              setSessionNotice(null);
              setPhase('unauthorized');
              await clearLocalSession({ preserveUnauthorized: true });
              return;
            }

            setVerificationError(
              err.message || 'Unable to verify your administrator session with the backend.'
            );
            setPhase('verification_error');
            return;
          }

          if (err instanceof ApiNetworkError) {
            setVerificationError(err.message);
            setPhase('verification_error');
            return;
          }

          setVerificationError(
            'An unexpected error occurred while verifying your administrator session.'
          );
          setPhase('verification_error');
        }
      };

      await evaluate(session.access_token, false);
    },
    [clearLocalSession]
  );

  const scheduleVerification = useCallback(
    async (session: Session): Promise<void> => {
      const token = session.access_token;
      if (verifiedTokenRef.current === token) {
        return;
      }

      if (inFlightRef.current && inFlightRef.current.token === token) {
        await inFlightRef.current.promise;
        return;
      }

      const promise = verifyWithBackend(session).finally(() => {
        if (inFlightRef.current?.promise === promise) {
          inFlightRef.current = null;
        }
      });

      inFlightRef.current = { token, promise };
      await promise;
    },
    [verifyWithBackend]
  );

  useEffect(() => {
    mountedRef.current = true;
    const client = getSupabaseClient();

    if (!client || !isEnvConfigured) {
      setPhase('unauthenticated');
      return () => {
        mountedRef.current = false;
      };
    }

    let subscription: { unsubscribe: () => void } | null = null;

    const bootstrap = async () => {
      try {
        const { data, error } = await client.auth.getSession();
        if (!mountedRef.current) return;

        if (error || !data.session) {
          verifiedTokenRef.current = null;
          setUser(null);
          setPhase('unauthenticated');
          return;
        }

        await scheduleVerification(data.session);
      } catch {
        if (!mountedRef.current) return;
        verifiedTokenRef.current = null;
        setUser(null);
        setPhase('unauthenticated');
      }
    };

    const { data: listenerData } = client.auth.onAuthStateChange((event, session) => {
      if (!mountedRef.current) return;

      if (event === 'SIGNED_OUT' || !session) {
        if (suppressSignedOutRef.current) {
          return;
        }
        verificationSeqRef.current += 1;
        verifiedTokenRef.current = null;
        inFlightRef.current = null;
        setUser(null);
        setVerificationError(null);
        setUnauthorizedReason(null);
        setPhase('unauthenticated');
        return;
      }

      if (
        event === 'SIGNED_IN' ||
        event === 'TOKEN_REFRESHED' ||
        event === 'USER_UPDATED'
      ) {
        void scheduleVerification(session);
      }
    });

    subscription = listenerData.subscription;
    void bootstrap();

    return () => {
      mountedRef.current = false;
      subscription?.unsubscribe();
    };
  }, [scheduleVerification]);

  const signIn = useCallback(
    async (email: string, password: string): Promise<SignInResult> => {
      if (signInInFlightRef.current) {
        return signInInFlightRef.current;
      }

      const client = getSupabaseClient();
      if (!client || !isEnvConfigured) {
        return {
          ok: false,
          error: 'Environment configuration is missing. Configure admin/.env first.',
        };
      }

      const task = (async (): Promise<SignInResult> => {
        setSessionNotice(null);
        setUnauthorizedReason(null);
        setVerificationError(null);

        const { data, error } = await client.auth.signInWithPassword({
          email: email.trim(),
          password,
        });

        if (error) {
          return { ok: false, error: mapSupabaseSignInError(error) };
        }

        if (!data.session) {
          return {
            ok: false,
            error: 'Authentication did not return an active session.',
          };
        }

        await scheduleVerification(data.session);
        return { ok: true };
      })().finally(() => {
        signInInFlightRef.current = null;
      });

      signInInFlightRef.current = task;
      return task;
    },
    [scheduleVerification]
  );

  const signOut = useCallback(async () => {
    verificationSeqRef.current += 1;
    verifiedTokenRef.current = null;
    inFlightRef.current = null;

    const client = getSupabaseClient();
    if (client) {
      try {
        await client.auth.signOut();
      } catch {
        try {
          await client.auth.signOut({ scope: 'local' });
        } catch {
          // Local state is cleared below.
        }
      }
    }

    if (!mountedRef.current) return;
    setUser(null);
    setUnauthorizedReason(null);
    setVerificationError(null);
    setSessionNotice(null);
    setPhase('unauthenticated');
  }, []);

  const retryVerification = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client) {
      setPhase('unauthenticated');
      return;
    }

    setPhase('initializing');
    setVerificationError(null);
    verifiedTokenRef.current = null;

    const { data } = await client.auth.getSession();
    if (!mountedRef.current) return;

    if (!data.session) {
      setUser(null);
      setPhase('unauthenticated');
      return;
    }

    await scheduleVerification(data.session);
  }, [scheduleVerification]);

  const returnToSignIn = useCallback(async () => {
    await clearLocalSession();
  }, [clearLocalSession]);

  const clearSessionNotice = useCallback(() => {
    setSessionNotice(null);
  }, []);

  const updateAuthenticatedUser = useCallback((nextUser: AdminUser) => {
    if (!mountedRef.current) return;
    setUser((prev) => {
      if (!prev || prev.id !== nextUser.id) return prev;
      if (!isEligibleAdminUser(nextUser)) return prev;
      return nextUser;
    });
  }, []);

  const isAuthenticatedAdmin = phase === 'authenticated' && isEligibleAdminUser(user);

  const value = useMemo<AuthContextValue>(
    () => ({
      phase,
      user,
      isAuthenticatedAdmin,
      sessionNotice,
      unauthorizedReason,
      verificationError,
      signIn,
      signOut,
      retryVerification,
      returnToSignIn,
      clearSessionNotice,
      updateAuthenticatedUser,
    }),
    [
      clearSessionNotice,
      isAuthenticatedAdmin,
      phase,
      retryVerification,
      returnToSignIn,
      sessionNotice,
      signIn,
      signOut,
      unauthorizedReason,
      updateAuthenticatedUser,
      user,
      verificationError,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return ctx;
}
