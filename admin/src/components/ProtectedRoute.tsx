import { Navigate, Outlet, useLocation } from 'react-router-dom';

import { isEnvConfigured } from '../config/env';
import { useAuth } from '../context/AuthContext';
import { UnauthorizedPage } from '../pages/UnauthorizedPage';
import { ConfigErrorScreen } from './ConfigErrorScreen';
import { TibebStrip } from './TibebStrip';

export function ProtectedRoute() {
  const location = useLocation();
  const {
    phase,
    isAuthenticatedAdmin,
    verificationError,
    retryVerification,
    signOut,
  } = useAuth();

  if (!isEnvConfigured) {
    return <ConfigErrorScreen />;
  }

  if (phase === 'initializing') {
    return (
      <main className="auth-shell">
        <section className="auth-card" aria-busy="true" aria-live="polite">
          <div>
            <p className="brand-overline">ArtisanConnect Admin</p>
            <h1 className="auth-title">Verifying Session</h1>
          </div>
          <TibebStrip />
          <div className="actions-row">
            <div className="spinner" aria-hidden="true" />
            <p className="auth-subtitle">
              Confirming your administrator role and account status with the backend...
            </p>
          </div>
        </section>
      </main>
    );
  }

  if (phase === 'unauthorized') {
    return <UnauthorizedPage />;
  }

  if (phase === 'verification_error') {
    return (
      <main className="auth-shell">
        <section className="auth-card auth-card--wide" role="alert">
          <div>
            <p className="brand-overline">ArtisanConnect Admin</p>
            <h1 className="auth-title">Unable to Verify Admin Access</h1>
          </div>
          <TibebStrip />
          <div className="banner banner--error">
            {verificationError ??
              'Could not verify your administrator privileges with the backend.'}
          </div>
          <p className="auth-subtitle">
            Dashboard access requires live verification from <code>GET /api/v1/auth/me</code>.
          </p>
          <div className="actions-row">
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => void retryVerification()}>
              Retry Verification
            </button>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => void signOut()}>
              Sign Out
            </button>
          </div>
        </section>
      </main>
    );
  }

  if (!isAuthenticatedAdmin) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return <Outlet />;
}
