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
import { AppState, AppStateStatus, Platform } from 'react-native';

import { ApiError, ApiNetworkError, fetchAuthMe } from '@/lib/api';
import { cleanupCurrentRegistration } from '@/services/pushRegistration';
import { getArtisanProfile } from '@/services/artisanApi';
import { getMyProfile } from '@/services/usersApi';
import { readOnboardingComplete, writeOnboardingComplete } from '@/lib/authStorage';
import {
  getSupabaseClient,
  isSupabaseConfigured,
  SUPABASE_NOT_CONFIGURED_MESSAGE,
} from '@/lib/supabase';
import {
  AppUser,
  ArtisanProfileSummary,
  AuthActionResult,
  AuthMeResult,
  AuthPhase,
  SignUpInput,
  SignUpResult,
} from '@/types/auth';

const retryableAuthErrorNames = new Set(['AuthRetryableFetchError', 'AuthApiError']);

// Diagnostic logs must never include credentials, tokens, emails, or raw error messages.
function logAuthDiagnostic(
  event: string,
  info: { code?: unknown; status?: unknown } = {}
): void {
  const safe: { code?: string; status?: number } = {};
  if (typeof info.code === 'string' && info.code.length > 0) {
    safe.code = info.code;
  }
  if (typeof info.status === 'number' && Number.isFinite(info.status)) {
    safe.status = info.status;
  }
  console.warn(`[auth] ${event}`, safe);
}

function isRetryableAuthError(error: AuthError | null): boolean {
  if (!error) return false;
  const status = (error as { status?: number }).status;
  if (error.name === 'AuthRetryableFetchError') return true;
  if (status === 0) return true;
  if (status === undefined && retryableAuthErrorNames.has(error.name)) return false;
  return false;
}

function mapAuthError(error: AuthError, mode: 'signIn' | 'signUp' | 'resend'): string {
  const code = error.code ?? '';
  const message = error.message.toLowerCase();

  if (error.name === 'AuthRetryableFetchError' || error.status === 0) {
    return 'Could not reach the authentication service. Check your internet connection and try again.';
  }
  if (code === 'invalid_credentials' || message.includes('invalid login credentials')) {
    return 'Incorrect email or password.';
  }
  if (code === 'email_not_confirmed' || message.includes('email not confirmed')) {
    return 'Confirm your email address before signing in. Check your inbox for the confirmation link.';
  }
  if (
    code === 'user_already_exists' ||
    code === 'email_exists' ||
    message.includes('already registered') ||
    message.includes('already been registered')
  ) {
    return 'An account with this email already exists. Sign in instead.';
  }
  if (code === 'weak_password' || message.includes('password should be')) {
    return 'Choose a stronger password with at least 6 characters.';
  }
  if (
    code === 'over_email_send_rate_limit' ||
    code === 'over_request_rate_limit' ||
    error.status === 429 ||
    message.includes('rate limit') ||
    message.includes('too many')
  ) {
    return 'Too many attempts. Wait a moment and try again.';
  }
  if (code === 'signup_disabled') {
    return 'New sign-ups are currently disabled.';
  }
  if (code === 'email_address_invalid') {
    return 'Enter a valid email address.';
  }
  if (code === 'email_provider_disabled') {
    return 'Email sign-up is currently disabled for this project.';
  }

  if (mode === 'signUp') return 'Could not create your account. Please try again.';
  if (mode === 'resend') {
    return 'Could not resend the confirmation email. Please try again shortly.';
  }
  return 'Could not sign in. Please try again.';
}

interface AuthContextValue {
  isConfigured: boolean;
  isBootstrapping: boolean;
  phase: AuthPhase;
  isAuthenticated: boolean;
  hasCompletedOnboarding: boolean;
  user: AppUser | null;
  artisanProfile: ArtisanProfileSummary | null;
  accessToken: string | null;
  completeOnboarding: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<AuthActionResult>;
  signUp: (input: SignUpInput) => Promise<SignUpResult>;
  resendConfirmationEmail: (email: string) => Promise<AuthActionResult>;
  signOut: () => Promise<void>;
  retryIdentityVerification: () => Promise<void>;
  refreshArtisanProfile: () => Promise<void>;
  updateUserProfile: (updatedUser: AppUser) => void;
  refreshUserProfile: () => Promise<AppUser | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [phase, setPhase] = useState<AuthPhase>('initializing');
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<AppUser | null>(null);
  const [artisanProfile, setArtisanProfile] = useState<ArtisanProfileSummary | null>(null);
  const [onboardingComplete, setOnboardingComplete] = useState<boolean | null>(null);
  const [bootstrapped, setBootstrapped] = useState(false);

  const phaseRef = useRef<AuthPhase>('initializing');
  const bootstrappedRef = useRef(false);
  const verificationSeqRef = useRef(0);
  const verifiedTokenRef = useRef<string | null>(null);
  const inFlightTokenRef = useRef<string | null>(null);
  const activeVerificationRef = useRef<{ seq: number; promise: Promise<AuthPhase> } | null>(null);
  const signInInFlightRef = useRef<Promise<AuthActionResult> | null>(null);

  const setPhaseSafe = useCallback((nextPhase: AuthPhase) => {
    phaseRef.current = nextPhase;
    setPhase(nextPhase);
  }, []);

  const markBootstrapped = useCallback(() => {
    if (!bootstrappedRef.current) {
      bootstrappedRef.current = true;
      setBootstrapped(true);
    }
  }, []);

  /**
   * Verifies the session with GET /api/v1/auth/me.
   * - INVALID_TOKEN / UNAUTHORIZED: one refresh attempt, then one retry.
   * - USER_NOT_FOUND: no refresh; clear the local session.
   * - ACCOUNT_INACTIVE: keep the session and show the suspended state.
   * - Network failure: keep the stored session and show identity_unavailable.
   */
  const verifySession = useCallback(
    async (activeSession: Session): Promise<AuthPhase> => {
      if (!isSupabaseConfigured) {
        setPhaseSafe('unauthenticated');
        return 'unauthenticated';
      }

      const client = getSupabaseClient();
      const token = activeSession.access_token;
      const seq = ++verificationSeqRef.current;
      inFlightTokenRef.current = token;

      const isCurrent = () => seq === verificationSeqRef.current;

      // A stale verification must not report failure for a session that a newer
      // verification still owns. Wait for the active check when one exists.
      const resolveStaleOutcome = async (): Promise<AuthPhase> => {
        const active = activeVerificationRef.current;
        if (active && active.seq !== seq) {
          try {
            return await active.promise;
          } catch {
            return phaseRef.current;
          }
        }
        return phaseRef.current;
      };

      const clearLocalSession = async (): Promise<AuthPhase> => {
        if (!isCurrent()) {
          return resolveStaleOutcome();
        }
        verifiedTokenRef.current = null;
        try {
          await client.auth.signOut({ scope: 'local' });
        } catch {
          // The local state must still be cleared.
        }
        if (isCurrent()) {
          setSession(null);
          setUser(null);
          setArtisanProfile(null);
          setPhaseSafe('unauthenticated');
        }
        return 'unauthenticated';
      };

      const applySuccess = async (
        result: AuthMeResult,
        verifiedToken: string
      ): Promise<AuthPhase> => {
        if (!isCurrent()) {
          if (phaseRef.current === 'authenticated' || phaseRef.current === 'suspended') {
            return phaseRef.current;
          }
          return resolveStaleOutcome();
        }
        verifiedTokenRef.current = verifiedToken;
        if (result.user.account_status !== 'active') {
          setUser(result.user);
          setArtisanProfile(result.artisan_profile);
          setPhaseSafe('suspended');
          return 'suspended';
        }
        setUser(result.user);
        setArtisanProfile(result.artisan_profile);
        setPhaseSafe('authenticated');
        return 'authenticated';
      };

      const classifyError = async (
        error: unknown,
        alreadyRetried: boolean
      ): Promise<AuthPhase> => {
        if (!isCurrent()) {
          return resolveStaleOutcome();
        }

        if (error instanceof ApiNetworkError) {
          logAuthDiagnostic('verify.network_error', { code: 'NETWORK_ERROR' });
          if (isCurrent()) setPhaseSafe('identity_unavailable');
          return 'identity_unavailable';
        }

        if (error instanceof ApiError) {
          logAuthDiagnostic('verify.api_error', { code: error.code, status: error.status });

          if (error.code === 'ACCOUNT_INACTIVE') {
            if (isCurrent()) {
              setUser(null);
              setArtisanProfile(null);
              setPhaseSafe('suspended');
            }
            return 'suspended';
          }

          if (error.code === 'USER_NOT_FOUND') {
            return clearLocalSession();
          }

          if (error.code === 'INVALID_TOKEN' || error.code === 'UNAUTHORIZED') {
            if (alreadyRetried) {
              return clearLocalSession();
            }

            let refreshed: Session | null = null;
            let refreshError: AuthError | null = null;
            try {
              const result = await client.auth.refreshSession();
              refreshed = result.data.session ?? null;
              refreshError = result.error ?? null;
            } catch {
              logAuthDiagnostic('verify.refresh_error', { code: 'UNEXPECTED_ERROR' });
              if (isCurrent()) setPhaseSafe('identity_unavailable');
              return 'identity_unavailable';
            }

            if (refreshError || !refreshed) {
              logAuthDiagnostic('verify.refresh_error', {
                code: refreshError ? (refreshError.code ?? refreshError.name) : 'NO_REFRESH_SESSION',
                status: refreshError?.status,
              });
              if (isRetryableAuthError(refreshError)) {
                if (isCurrent()) setPhaseSafe('identity_unavailable');
                return 'identity_unavailable';
              }
              return clearLocalSession();
            }

            const refreshedSession = refreshed;
            if (!isCurrent()) return resolveStaleOutcome();

            setSession(refreshedSession);
            inFlightTokenRef.current = refreshedSession.access_token;
            try {
              const result = await fetchAuthMe(refreshedSession.access_token);
              return await applySuccess(result, refreshedSession.access_token);
            } catch (retryError) {
              return classifyError(retryError, true);
            }
          }
        }

        // Other server or client failures are treated as temporary so the
        // stored session is never dropped because of a bad response.
        logAuthDiagnostic('verify.unknown_error', {
          code: error instanceof Error ? error.name : 'UNKNOWN_ERROR',
        });
        if (isCurrent()) setPhaseSafe('identity_unavailable');
        return 'identity_unavailable';
      };

      try {
        const result = await fetchAuthMe(token);
        return await applySuccess(result, token);
      } catch (error) {
        return classifyError(error, false);
      } finally {
        if (inFlightTokenRef.current === token && verificationSeqRef.current === seq) {
          inFlightTokenRef.current = null;
        }
      }
    },
    [setPhaseSafe]
  );

  const startVerification = useCallback(
    (activeSession: Session): Promise<AuthPhase> => {
      const promise = verifySession(activeSession);
      const entry = { seq: verificationSeqRef.current, promise };
      activeVerificationRef.current = entry;
      const clearEntry = () => {
        if (activeVerificationRef.current === entry) {
          activeVerificationRef.current = null;
        }
      };
      promise.then(clearEntry, clearEntry);
      return promise;
    },
    [verifySession]
  );

  // Initial load: onboarding flag, stored session, and auth-state subscription.
  useEffect(() => {
    let cancelled = false;

    async function init() {
      try {
        const done = await readOnboardingComplete();
        if (!cancelled) setOnboardingComplete(done);
      } catch {
        if (!cancelled) setOnboardingComplete(false);
      }

      if (!isSupabaseConfigured) {
        if (!cancelled) {
          setPhaseSafe('unauthenticated');
          markBootstrapped();
        }
        return;
      }

      const client = getSupabaseClient();
      try {
        const { data } = await client.auth.getSession();
        if (cancelled) return;
        const restored = data.session ?? null;
        if (!restored) {
          setSession(null);
          setPhaseSafe('unauthenticated');
          markBootstrapped();
          return;
        }
        setSession(restored);
      } catch {
        if (!cancelled) {
          setPhaseSafe('unauthenticated');
          markBootstrapped();
        }
      }
    }

    void init();

    const subscription = isSupabaseConfigured
      ? getSupabaseClient().auth.onAuthStateChange((_event, nextSession) => {
          // Keep this callback synchronous. Verification runs in an effect.
          if (!nextSession) {
            verificationSeqRef.current += 1;
            inFlightTokenRef.current = null;
            verifiedTokenRef.current = null;
            activeVerificationRef.current = null;
          }
          setSession(nextSession);
        })
      : null;

    return () => {
      cancelled = true;
      subscription?.data.subscription.unsubscribe();
    };
  }, [markBootstrapped, setPhaseSafe]);

  const sessionToken = session?.access_token ?? null;

  // Verify the session with the backend whenever the access token changes.
  useEffect(() => {
    if (!isSupabaseConfigured) return;

    if (!sessionToken) {
      if (phaseRef.current === 'initializing' && !bootstrappedRef.current) {
        return;
      }
      verifiedTokenRef.current = null;
      inFlightTokenRef.current = null;
      setUser(null);
      setArtisanProfile(null);
      setPhaseSafe('unauthenticated');
      return;
    }

    if (
      verifiedTokenRef.current === sessionToken ||
      inFlightTokenRef.current === sessionToken
    ) {
      markBootstrapped();
      return;
    }

    const activeSession = session;
    if (!activeSession) return;
    // Run verification outside the synchronous effect body so the effect only
    // schedules the check and never triggers a cascading render.
    const timer = setTimeout(() => {
      void startVerification(activeSession).then(() => {
        markBootstrapped();
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [markBootstrapped, session, sessionToken, setPhaseSafe, startVerification]);

  // Keep Supabase token refresh running only while the app is in the foreground.
  useEffect(() => {
    if (!isSupabaseConfigured || Platform.OS === 'web') return;
    const client = getSupabaseClient();

    const handleAppStateChange = (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        client.auth.startAutoRefresh();
      } else {
        client.auth.stopAutoRefresh();
      }
    };

    handleAppStateChange(AppState.currentState === 'active' ? 'active' : 'background');
    const subscription = AppState.addEventListener('change', handleAppStateChange);

    return () => {
      subscription.remove();
      client.auth.stopAutoRefresh();
    };
  }, []);

  const completeOnboarding = useCallback(async () => {
    setOnboardingComplete(true);
    try {
      await writeOnboardingComplete();
    } catch {
      // Completion still applies for this launch if storage is unavailable.
    }
  }, []);

  const signIn = useCallback(
    (emailInput: string, password: string): Promise<AuthActionResult> => {
      // Serialize sign-in: return the active operation instead of starting a second one.
      if (signInInFlightRef.current) {
        return signInInFlightRef.current;
      }

      const run = (async (): Promise<AuthActionResult> => {
        if (!isSupabaseConfigured) {
          return { ok: false, message: SUPABASE_NOT_CONFIGURED_MESSAGE };
        }
        const email = emailInput.trim();
        try {
          const client = getSupabaseClient();
          const { data, error } = await client.auth.signInWithPassword({ email, password });
          if (error) {
            logAuthDiagnostic('signIn.auth_error', {
              code: error.code ?? error.name,
              status: error.status,
            });
            return { ok: false, message: mapAuthError(error, 'signIn') };
          }
          if (!data.session) {
            logAuthDiagnostic('signIn.no_session', { code: 'NO_SESSION' });
            return {
              ok: false,
              message:
                'Sign in did not return a session. Confirm your email address and try again.',
            };
          }

          verifiedTokenRef.current = null;
          inFlightTokenRef.current = null;
          setUser(null);
          setArtisanProfile(null);
          setSession(data.session);

          const outcome = await startVerification(data.session);
          if (outcome === 'authenticated') return { ok: true };
          if (outcome === 'suspended') {
            return { ok: false, message: 'Your account is not active. Contact support for help.' };
          }
          if (outcome === 'identity_unavailable') {
            return {
              ok: false,
              message:
                'Signed in, but the account service could not be reached. Check your connection and try again.',
            };
          }
          logAuthDiagnostic('signIn.unverified_session', {
            code: outcome === 'unauthenticated' ? 'UNVERIFIED_SESSION' : 'UNEXPECTED_OUTCOME',
          });
          return { ok: false, message: 'Sign in failed. Please try again.' };
        } catch {
          logAuthDiagnostic('signIn.unexpected_error', { code: 'UNEXPECTED_ERROR' });
          return {
            ok: false,
            message:
              'Could not reach the authentication service. Check your internet connection and try again.',
          };
        }
      })();

      signInInFlightRef.current = run;
      const clearInFlight = () => {
        if (signInInFlightRef.current === run) {
          signInInFlightRef.current = null;
        }
      };
      run.then(clearInFlight, clearInFlight);
      return run;
    },
    [startVerification]
  );

  const signUp = useCallback(
    async ({ fullName, email: emailInput, password }: SignUpInput): Promise<SignUpResult> => {
      if (!isSupabaseConfigured) {
        return { ok: false, message: SUPABASE_NOT_CONFIGURED_MESSAGE };
      }
      try {
        const client = getSupabaseClient();
        // New accounts always become customers. The backend trigger ignores role metadata.
        const { data, error } = await client.auth.signUp({
          email: emailInput.trim(),
          password,
          options: { data: { full_name: fullName.trim() } },
        });
        if (error) {
          logAuthDiagnostic('signUp.auth_error', {
            code: error.code ?? error.name,
            status: error.status,
          });
          return { ok: false, message: mapAuthError(error, 'signUp') };
        }

        if (!data.session) {
          return { ok: true, needsEmailConfirmation: true };
        }

        verifiedTokenRef.current = null;
        inFlightTokenRef.current = null;
        setUser(null);
        setArtisanProfile(null);
        setSession(data.session);

        const outcome = await startVerification(data.session);
        if (outcome === 'authenticated') return { ok: true };
        if (outcome === 'suspended') {
          return { ok: false, message: 'Your account is not active. Contact support for help.' };
        }
        if (outcome === 'identity_unavailable') {
          return {
            ok: false,
            message:
              'Your account was created, but the account service could not be reached. Try signing in again.',
          };
        }
        logAuthDiagnostic('signUp.unverified_session', {
          code: outcome === 'unauthenticated' ? 'UNVERIFIED_SESSION' : 'UNEXPECTED_OUTCOME',
        });
        return {
          ok: false,
          message: 'Your account was created, but sign in failed. Try signing in again.',
        };
      } catch {
        logAuthDiagnostic('signUp.unexpected_error', { code: 'UNEXPECTED_ERROR' });
        return {
          ok: false,
          message:
            'Could not reach the authentication service. Check your internet connection and try again.',
        };
      }
    },
    [startVerification]
  );

  const resendConfirmationEmail = useCallback(
    async (emailInput: string): Promise<AuthActionResult> => {
      if (!isSupabaseConfigured) {
        return { ok: false, message: SUPABASE_NOT_CONFIGURED_MESSAGE };
      }
      try {
        const { error } = await getSupabaseClient().auth.resend({
          type: 'signup',
          email: emailInput.trim(),
        });
        if (error) {
          logAuthDiagnostic('resend.auth_error', {
            code: error.code ?? error.name,
            status: error.status,
          });
          return { ok: false, message: mapAuthError(error, 'resend') };
        }
        return {
          ok: true,
          message: 'If this email is registered, a new confirmation link has been sent.',
        };
      } catch {
        return {
          ok: false,
          message:
            'Could not reach the authentication service. Check your internet connection and try again.',
        };
      }
    },
    []
  );

  const signOut = useCallback(async () => {
    verificationSeqRef.current += 1;
    inFlightTokenRef.current = null;
    verifiedTokenRef.current = null;
    activeVerificationRef.current = null;

    const signingOutUserId = user?.id ?? null;
    const signingOutAccessToken = session?.access_token ?? null;
    if (signingOutUserId && signingOutAccessToken) {
      await cleanupCurrentRegistration(
        signingOutUserId,
        signingOutAccessToken
      ).catch(() => {});
    }

    if (isSupabaseConfigured) {
      const client = getSupabaseClient();
      try {
        const { error } = await client.auth.signOut();
        if (error) {
          try {
            await client.auth.signOut({ scope: 'local' });
          } catch {
            // Local state is still cleared below.
          }
        }
      } catch {
        try {
          await client.auth.signOut({ scope: 'local' });
        } catch {
          // Local state is still cleared below.
        }
      }
    }

    setSession(null);
    setUser(null);
    setArtisanProfile(null);
    setPhaseSafe('unauthenticated');
    markBootstrapped();
  }, [markBootstrapped, setPhaseSafe, session, user]);

  const retryIdentityVerification = useCallback(async () => {
    if (!session || !isSupabaseConfigured) {
      if (phaseRef.current === 'identity_unavailable') {
        setSession(null);
        setUser(null);
        setArtisanProfile(null);
        setPhaseSafe('unauthenticated');
      }
      return;
    }
    await startVerification(session);
  }, [session, setPhaseSafe, startVerification]);

  const accessToken = session?.access_token ?? null;

  const refreshArtisanProfile = useCallback(async () => {
    if (!accessToken) return;
    try {
      const profile = await getArtisanProfile(accessToken);
      setArtisanProfile({
        id: profile.id,
        business_name: profile.business_name,
        slug: profile.slug,
        craft_specialty: profile.craft_specialty,
        verification_status: profile.verification_status,
        is_accepting_orders: profile.is_accepting_orders,
      });
    } catch (error) {
      if (
        error instanceof ApiError &&
        (error.code === 'ARTISAN_PROFILE_NOT_FOUND' || error.status === 404)
      ) {
        setArtisanProfile(null);
      }
    }
  }, [accessToken]);

  const updateUserProfile = useCallback((updatedUser: AppUser) => {
    if (phaseRef.current !== 'authenticated') return;
    setUser((prev) => {
      if (!prev || prev.id !== updatedUser.id) return prev;
      return updatedUser;
    });
  }, []);

  const refreshUserProfile = useCallback(async (): Promise<AppUser | null> => {
    if (!accessToken || phaseRef.current !== 'authenticated' || !user?.id) {
      return null;
    }
    const capturedSeq = verificationSeqRef.current;
    const expectedUserId = user.id;
    try {
      const freshUser = await getMyProfile(accessToken);
      if (
        phaseRef.current !== 'authenticated' ||
        verificationSeqRef.current !== capturedSeq
      ) {
        return null;
      }
      setUser((prev) => {
        if (!prev || prev.id !== expectedUserId || prev.id !== freshUser.id) {
          return prev;
        }
        return freshUser;
      });
      return freshUser;
    } catch {
      return null;
    }
  }, [accessToken, user?.id]);

  const isAuthenticated = phase === 'authenticated' && user !== null;
  const isBootstrapping = !bootstrapped || onboardingComplete === null;

  const value = useMemo<AuthContextValue>(
    () => ({
      isConfigured: isSupabaseConfigured,
      isBootstrapping,
      phase,
      isAuthenticated,
      hasCompletedOnboarding: onboardingComplete === true,
      user,
      artisanProfile,
      accessToken,
      completeOnboarding,
      signIn,
      signUp,
      resendConfirmationEmail,
      signOut,
      retryIdentityVerification,
      refreshArtisanProfile,
      updateUserProfile,
      refreshUserProfile,
    }),
    [
      accessToken,
      artisanProfile,
      completeOnboarding,
      isAuthenticated,
      isBootstrapping,
      onboardingComplete,
      phase,
      resendConfirmationEmail,
      retryIdentityVerification,
      refreshArtisanProfile,
      refreshUserProfile,
      signIn,
      signOut,
      signUp,
      updateUserProfile,
      user,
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
