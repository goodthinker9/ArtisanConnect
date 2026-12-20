import React, { useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';

import { ConfigErrorScreen } from '../components/ConfigErrorScreen';
import { TibebStrip } from '../components/TibebStrip';
import { isEnvConfigured } from '../config/env';
import { useAuth } from '../context/AuthContext';

export function LoginPage() {
  const location = useLocation();
  const {
    phase,
    isAuthenticatedAdmin,
    sessionNotice,
    verificationError,
    signIn,
    retryVerification,
    signOut,
    clearSessionNotice,
  } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  if (!isEnvConfigured) {
    return <ConfigErrorScreen />;
  }

  if (phase === 'initializing') {
    return (
      <main className="auth-shell">
        <section className="auth-card" aria-busy="true" aria-live="polite">
          <div>
            <p className="brand-overline">ArtisanConnect Ethiopia</p>
            <h1 className="auth-title">Restoring Admin Session</h1>
          </div>
          <TibebStrip />
          <div className="actions-row">
            <div className="spinner" aria-hidden="true" />
            <p className="auth-subtitle">Checking your existing session...</p>
          </div>
        </section>
      </main>
    );
  }

  if (phase === 'unauthorized') {
    return <Navigate to="/unauthorized" replace />;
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

  if (isAuthenticatedAdmin) {
    const rawFrom = (location.state as { from?: { pathname?: string } } | null)?.from
      ?.pathname;
    const target =
      rawFrom && rawFrom !== '/login' && rawFrom !== '/unauthorized'
        ? rawFrom
        : '/dashboard';
    return <Navigate to={target} replace />;
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setFormError('Enter a valid administrator email address.');
      return;
    }
    if (!password) {
      setFormError('Enter your password.');
      return;
    }

    setSubmitting(true);
    setFormError(null);
    clearSessionNotice();

    try {
      const result = await signIn(trimmedEmail, password);
      if (!result.ok && result.error) {
        setFormError(result.error);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="auth-shell">
      <section className="auth-card" aria-labelledby="login-title">
        <div>
          <p className="brand-overline">ArtisanConnect Ethiopia</p>
          <h1 id="login-title" className="auth-title">
            Admin Sign In
          </h1>
          <p className="auth-subtitle" style={{ marginTop: 6 }}>
            Sign in with your ArtisanConnect administrator account. Role and status are
            verified by the backend.
          </p>
        </div>

        <TibebStrip />

        {sessionNotice ? (
          <div className="banner banner--warning" role="status">
            {sessionNotice}
          </div>
        ) : null}

        {formError ? (
          <div className="banner banner--error" role="alert">
            {formError}
          </div>
        ) : null}

        <form className="form-stack" onSubmit={(e) => void handleSubmit(e)} noValidate>
          <div className="field-group">
            <label htmlFor="admin-email" className="field-label">
              Email Address
            </label>
            <input
              id="admin-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (formError) setFormError(null);
              }}
              placeholder="admin@artisanconnect.et"
              disabled={submitting}
              className="text-input"
              required
            />
          </div>

          <div className="field-group">
            <label htmlFor="admin-password" className="field-label">
              Password
            </label>
            <div className="input-wrapper">
              <input
                id="admin-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (formError) setFormError(null);
                }}
                placeholder="Enter your password"
                disabled={submitting}
                className="text-input text-input--with-toggle"
                required
              />
              <button
                type="button"
                className="password-toggle"
                onClick={() => setShowPassword((prev) => !prev)}
                disabled={submitting}
                aria-label={showPassword ? 'Hide password' : 'Show password'}>
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="btn btn--primary btn--full">
            {submitting ? (
              <>
                <span className="spinner spinner--inline" aria-hidden="true" />
                Signing In...
              </>
            ) : (
              'Sign In to Admin Dashboard'
            )}
          </button>
        </form>
      </section>
    </main>
  );
}
