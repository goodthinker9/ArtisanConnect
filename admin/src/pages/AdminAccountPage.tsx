import { FormEvent, useCallback, useEffect, useId, useRef, useState } from 'react';

import { AdminShell } from '../components/AdminShell';
import { TibebStrip } from '../components/TibebStrip';
import { useAuth } from '../context/AuthContext';
import { fetchMyAccount, formatAccountError, updateMyAccount } from '../lib/api';
import { AdminUser, UpdateMyAccountInput } from '../types/auth';

const FULL_NAME_MIN_LENGTH = 2;
const FULL_NAME_MAX_LENGTH = 120;
const PHONE_REGEX = /^\+?[0-9\s()-]{9,20}$/;

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown';
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function normalizePhoneInput(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function AdminAccountPage() {
  const { user, updateAuthenticatedUser } = useAuth();

  const fullNameInputId = useId();
  const phoneNumberInputId = useId();
  const emailReadOnlyId = useId();

  const [account, setAccount] = useState<AdminUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [isEditing, setIsEditing] = useState(false);
  const [fullNameInput, setFullNameInput] = useState('');
  const [phoneNumberInput, setPhoneNumberInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const fetchSeqRef = useRef(0);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const saveAbortRef = useRef<AbortController | null>(null);
  const savingRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      fetchAbortRef.current?.abort();
      saveAbortRef.current?.abort();
    };
  }, []);

  const loadAccount = useCallback(async () => {
    fetchAbortRef.current?.abort();
    const controller = new AbortController();
    fetchAbortRef.current = controller;
    const seq = ++fetchSeqRef.current;

    setLoading(true);
    setLoadError(null);

    try {
      const fetched = await fetchMyAccount(controller.signal);
      if (!mountedRef.current || seq !== fetchSeqRef.current) {
        return;
      }
      setAccount(fetched);
      updateAuthenticatedUser(fetched);
    } catch (err) {
      if (
        controller.signal.aborted ||
        !mountedRef.current ||
        seq !== fetchSeqRef.current
      ) {
        return;
      }
      setLoadError(formatAccountError(err));
    } finally {
      if (mountedRef.current && seq === fetchSeqRef.current) {
        setLoading(false);
      }
    }
  }, [updateAuthenticatedUser]);

  useEffect(() => {
    void loadAccount();
  }, [loadAccount]);

  const displayedAccount = account ?? user;

  if (!displayedAccount && !loading && !loadError) {
    return null;
  }

  const handleStartEdit = () => {
    if (!account || savingRef.current) {
      return;
    }
    setFullNameInput(account.full_name);
    setPhoneNumberInput(account.phone_number ?? '');
    setFormError(null);
    setSuccessMessage(null);
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    if (savingRef.current) {
      return;
    }
    setIsEditing(false);
    setFormError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!account || savingRef.current) {
      return;
    }

    const trimmedFullName = fullNameInput.trim();
    if (trimmedFullName.length < FULL_NAME_MIN_LENGTH) {
      setFormError(
        `Full name must be at least ${FULL_NAME_MIN_LENGTH} characters.`
      );
      return;
    }
    if (trimmedFullName.length > FULL_NAME_MAX_LENGTH) {
      setFormError(
        `Full name cannot exceed ${FULL_NAME_MAX_LENGTH} characters.`
      );
      return;
    }

    const normalizedPhone = normalizePhoneInput(phoneNumberInput);
    if (normalizedPhone !== null && !PHONE_REGEX.test(normalizedPhone)) {
      setFormError(
        'Phone number must contain 9–20 digits or valid phone characters.'
      );
      return;
    }

    const payload: UpdateMyAccountInput = {};
    if (trimmedFullName !== account.full_name) {
      payload.full_name = trimmedFullName;
    }
    if (normalizedPhone !== (account.phone_number ?? null)) {
      payload.phone_number = normalizedPhone;
    }

    if (Object.keys(payload).length === 0) {
      setFormError('No changes to save.');
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setFormError(null);
    setSuccessMessage(null);

    saveAbortRef.current?.abort();
    const controller = new AbortController();
    saveAbortRef.current = controller;

    try {
      const updated = await updateMyAccount(payload, controller.signal);
      if (!mountedRef.current) {
        return;
      }
      setAccount(updated);
      updateAuthenticatedUser(updated);
      setIsEditing(false);
      setSuccessMessage('Your administrator account details have been updated.');
    } catch (err) {
      if (controller.signal.aborted || !mountedRef.current) {
        return;
      }
      setFormError(formatAccountError(err));
    } finally {
      savingRef.current = false;
      if (mountedRef.current) {
        setSaving(false);
      }
    }
  };

  return (
    <AdminShell title="Admin Account">
      <section className="dashboard-hero" aria-labelledby="account-hero-title">
        <div className="dashboard-hero-top">
          <div>
            <p className="brand-overline">Verified Identity</p>
            <h2 id="account-hero-title" className="dashboard-title">
              {displayedAccount ? displayedAccount.full_name : 'Administrator Account'}
            </h2>
          </div>
          {displayedAccount ? (
            <span className="pill pill--forest">{displayedAccount.role}</span>
          ) : null}
        </div>

        <TibebStrip />

        <p className="section-subtitle">
          View your administrator profile loaded from <code>GET /api/v1/users/me</code>{' '}
          and update your name or phone number via <code>PATCH /api/v1/users/me</code>.
          Email, role, and account status are enforced by backend policy.
        </p>
      </section>

      {successMessage ? (
        <div className="banner banner--success banner--dismissible" role="status">
          <span>{successMessage}</span>
          <button
            type="button"
            className="banner-dismiss-btn"
            onClick={() => setSuccessMessage(null)}
            aria-label="Dismiss message">
            Dismiss
          </button>
        </div>
      ) : null}

      {loading && !account ? (
        <section className="state-panel" aria-busy="true" aria-live="polite">
          <div className="spinner spinner--dark" aria-hidden="true" />
          <h2 className="panel-title">Loading Administrator Account</h2>
          <p className="section-subtitle">
            Fetching your latest profile details from the ArtisanConnect backend...
          </p>
        </section>
      ) : loadError && !account ? (
        <section className="state-panel" role="alert">
          <h2 className="panel-title">Unable to Load Account Details</h2>
          <p className="section-subtitle">{loadError}</p>
          <div className="actions-row" style={{ marginTop: 8 }}>
            <button
              type="button"
              className="btn btn--primary btn--sm"
              onClick={() => void loadAccount()}>
              Retry
            </button>
          </div>
        </section>
      ) : account ? (
        <>
          {loadError ? (
            <div className="banner banner--error banner--dismissible" role="alert">
              <span>Could not refresh account details: {loadError}</span>
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                onClick={() => void loadAccount()}
                disabled={loading || saving}>
                Retry
              </button>
            </div>
          ) : null}

          <section className="panel" aria-labelledby="account-details-heading">
            <div className="section-header-row" style={{ marginBottom: 16 }}>
              <div>
                <h2 id="account-details-heading" className="panel-title">
                  Administrator Profile Details
                </h2>
                <p className="section-subtitle">
                  {isEditing
                    ? 'Update your full name or phone number below.'
                    : 'Your verified administrator account details.'}
                </p>
              </div>

              {!isEditing ? (
                <div className="actions-row">
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    onClick={() => void loadAccount()}
                    disabled={loading}>
                    {loading ? 'Refreshing...' : 'Refresh'}
                  </button>
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    onClick={handleStartEdit}
                    disabled={loading}>
                    Edit Account
                  </button>
                </div>
              ) : null}
            </div>

            {isEditing ? (
              <form className="account-edit-form" onSubmit={handleSubmit} noValidate>
                <div className="account-form-grid">
                  <div className="field-group">
                    <div className="field-label-row">
                      <label className="field-label" htmlFor={fullNameInputId}>
                        Full Name (required)
                      </label>
                      <span
                        className={`char-counter ${
                          fullNameInput.trim().length > FULL_NAME_MAX_LENGTH
                            ? 'char-counter--error'
                            : ''
                        }`}>
                        {fullNameInput.trim().length} / {FULL_NAME_MAX_LENGTH}
                      </span>
                    </div>
                    <input
                      id={fullNameInputId}
                      type="text"
                      className="text-input"
                      value={fullNameInput}
                      onChange={(event) => {
                        setFullNameInput(event.target.value);
                        if (formError) setFormError(null);
                      }}
                      placeholder="Enter your full name"
                      disabled={saving}
                      autoComplete="name"
                      required
                    />
                    <span className="field-hint">
                      Between {FULL_NAME_MIN_LENGTH} and {FULL_NAME_MAX_LENGTH}{' '}
                      characters.
                    </span>
                  </div>

                  <div className="field-group">
                    <label className="field-label" htmlFor={phoneNumberInputId}>
                      Phone Number (optional)
                    </label>
                    <input
                      id={phoneNumberInputId}
                      type="tel"
                      className="text-input"
                      value={phoneNumberInput}
                      onChange={(event) => {
                        setPhoneNumberInput(event.target.value);
                        if (formError) setFormError(null);
                      }}
                      placeholder="e.g. +251 91 234 5678"
                      disabled={saving}
                      autoComplete="tel"
                    />
                    <span className="field-hint">
                      9–20 characters using digits, spaces, +, (), or -. Leave blank to
                      clear.
                    </span>
                  </div>
                </div>

                <div className="account-readonly-box">
                  <p className="account-readonly-title">
                    Read-only account attributes
                  </p>
                  <div className="account-readonly-grid">
                    <div className="field-group">
                      <label className="field-label" htmlFor={emailReadOnlyId}>
                        Email Address
                      </label>
                      <input
                        id={emailReadOnlyId}
                        type="email"
                        className="text-input text-input--readonly"
                        value={account.email}
                        readOnly
                        disabled
                      />
                    </div>

                    <div className="account-readonly-badges">
                      <div className="detail-row">
                        <span className="detail-label">Role</span>
                        <span className="detail-value">
                          <span className="pill pill--forest">{account.role}</span>
                        </span>
                      </div>
                      <div className="detail-row">
                        <span className="detail-label">Account Status</span>
                        <span className="detail-value">
                          <span className="pill pill--gold">
                            {account.account_status}
                          </span>
                        </span>
                      </div>
                    </div>
                  </div>
                  <p className="field-hint">
                    Email address, role, and account status cannot be changed here.
                  </p>
                </div>

                {formError ? (
                  <p className="field-error" role="alert">
                    {formError}
                  </p>
                ) : null}

                <div className="actions-row account-form-actions">
                  <button
                    type="button"
                    className="btn btn--secondary"
                    onClick={handleCancelEdit}
                    disabled={saving}>
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn btn--primary"
                    disabled={saving}>
                    {saving ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="detail-list">
                <div className="detail-row">
                  <span className="detail-label">Full Name</span>
                  <span className="detail-value">{account.full_name}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Email Address</span>
                  <span className="detail-value">{account.email}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Phone Number</span>
                  <span className="detail-value">
                    {account.phone_number ? (
                      account.phone_number
                    ) : (
                      <span className="cell-meta">Not provided</span>
                    )}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Role</span>
                  <span className="detail-value">
                    <span className="pill pill--forest">{account.role}</span>
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Account Status</span>
                  <span className="detail-value">
                    <span className="pill pill--gold">{account.account_status}</span>
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Created</span>
                  <span className="detail-value">{formatDate(account.created_at)}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Last Updated</span>
                  <span className="detail-value">{formatDate(account.updated_at)}</span>
                </div>
              </div>
            )}
          </section>
        </>
      ) : null}
    </AdminShell>
  );
}
