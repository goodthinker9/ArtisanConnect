import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';

import { AdminShell } from '../components/AdminShell';
import { TibebStrip } from '../components/TibebStrip';
import { VerificationModerationDialog } from '../components/VerificationModerationDialog';
import { VerificationStatusBadge } from '../components/VerificationStatusBadge';
import { ApiError } from '../lib/api';
import {
  approveArtisanVerification,
  formatVerificationError,
  getVerificationDetail,
  rejectArtisanVerification,
  reopenArtisanVerification,
  suspendArtisanVerification,
} from '../services/verificationsApi';
import {
  ModerationActionType,
  VerificationDetailResponse,
  VerificationDocumentItem,
  VerificationStatus,
} from '../types/verification';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return date.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return 'Unknown size';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function documentTypeLabel(type: string): string {
  switch (type) {
    case 'national_id':
      return 'National ID';
    case 'business_license':
      return 'Business License';
    case 'craft_certificate':
      return 'Craft Certificate';
    case 'workshop_photo':
      return 'Workshop Photo';
    case 'other':
      return 'Other Document';
    default:
      return type;
  }
}

function decisionBadge(decision: string): { label: string; className: string } {
  switch (decision) {
    case 'approved':
      return { label: 'Approved', className: 'pill--forest' };
    case 'rejected':
      return { label: 'Rejected', className: 'pill--error' };
    case 'suspended':
      return { label: 'Suspended', className: 'pill--gold' };
    case 'reopened_pending':
      return { label: 'Reopened (Pending)', className: 'pill--terracotta' };
    default:
      return { label: decision, className: 'pill--neutral' };
  }
}

function statusLabel(status: string): string {
  switch (status) {
    case 'not_submitted':
      return 'Not Submitted';
    case 'pending':
      return 'Pending';
    case 'approved':
      return 'Approved';
    case 'rejected':
      return 'Rejected';
    case 'suspended':
      return 'Suspended';
    default:
      return status;
  }
}

function isPreviewableMime(mime: string): boolean {
  return (
    mime === 'image/jpeg' ||
    mime === 'image/png' ||
    mime === 'image/webp' ||
    mime === 'application/pdf'
  );
}

function isImageMime(mime: string): boolean {
  return mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp';
}

function parseRejectionReasons(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim());
}

function getAvailableModerationActions(
  status: VerificationStatus
): ModerationActionType[] {
  switch (status) {
    case 'pending':
      return ['approve', 'reject'];
    case 'approved':
      return ['suspend'];
    case 'rejected':
    case 'suspended':
      return ['reopen'];
    case 'not_submitted':
    default:
      return [];
  }
}

function getActionSuccessMessage(
  action: ModerationActionType,
  businessName: string
): string {
  switch (action) {
    case 'approve':
      return `"${businessName}" was approved and the owner account was updated to artisan. Profile details and moderation history have been refreshed.`;
    case 'reject':
      return `"${businessName}" was rejected. Profile details and moderation history have been refreshed.`;
    case 'suspend':
      return `"${businessName}" was suspended. Profile details and moderation history have been refreshed.`;
    case 'reopen':
      return `"${businessName}" was reopened for pending review. Profile details and moderation history have been refreshed.`;
  }
}

export function VerificationDetailPage() {
  const { profileId } = useParams<{ profileId: string }>();
  const location = useLocation();

  const normalizedProfileId = (profileId ?? '').trim();
  const isValidProfileId = UUID_REGEX.test(normalizedProfileId);

  const rawReturnSearch = (location.state as { returnSearch?: unknown } | null)
    ?.returnSearch;
  const safeReturnSearch =
    typeof rawReturnSearch === 'string' && rawReturnSearch.startsWith('?')
      ? rawReturnSearch
      : '';
  const backToQueuePath = `/verifications${safeReturnSearch}`;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [detail, setDetail] = useState<VerificationDetailResponse | null>(null);
  const [fetchedAtMs, setFetchedAtMs] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const [previewDocId, setPreviewDocId] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [activeAction, setActiveAction] = useState<ModerationActionType | null>(null);
  const [submittingAction, setSubmittingAction] = useState(false);
  const [actionApiError, setActionApiError] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<{
    type: 'success' | 'warning';
    message: string;
  } | null>(null);

  const mountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const moderationAbortRef = useRef<AbortController | null>(null);
  const actionInFlightRef = useRef(false);

  const loadDetail = useCallback(async () => {
    if (!isValidProfileId) {
      if (mountedRef.current) {
        setDetail(null);
        setFetchedAtMs(null);
        setNotFound(true);
        setError('Invalid artisan application identifier.');
        setLoading(false);
      }
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++requestSeqRef.current;

    setLoading(true);
    setError(null);
    setNotFound(false);
    setPreviewError(null);

    try {
      const result = await getVerificationDetail(normalizedProfileId, controller.signal);
      if (!mountedRef.current || seq !== requestSeqRef.current) {
        return;
      }
      const timestamp = Date.now();
      setDetail(result);
      setFetchedAtMs(timestamp);
      setNowMs(timestamp);
    } catch (err) {
      if (!mountedRef.current || seq !== requestSeqRef.current) {
        return;
      }
      setDetail(null);
      setFetchedAtMs(null);
      if (err instanceof ApiError && err.status === 404) {
        setNotFound(true);
        setError('This artisan verification application was not found.');
      } else {
        setError(formatVerificationError(err));
      }
    } finally {
      if (mountedRef.current && seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [isValidProfileId, normalizedProfileId]);

  useEffect(() => {
    mountedRef.current = true;
    setPreviewDocId(null);
    setPreviewError(null);
    setActiveAction(null);
    setActionApiError(null);
    setActionBanner(null);
    void loadDetail();

    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      moderationAbortRef.current?.abort();
      actionInFlightRef.current = false;
    };
  }, [loadDetail, reloadTick]);

  // Live countdown ticker while signed URLs are active.
  useEffect(() => {
    if (!detail || detail.documents.length === 0 || fetchedAtMs === null) {
      return undefined;
    }

    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);

    return () => window.clearInterval(timer);
  }, [detail, fetchedAtMs]);

  useEffect(() => {
    if (!previewDocId) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPreviewDocId(null);
        setPreviewError(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewDocId]);

  const getUrlValidity = useCallback(
    (doc: VerificationDocumentItem) => {
      const hasUrl =
        typeof doc.signed_url === 'string' && doc.signed_url.trim().length > 0;
      if (!hasUrl || fetchedAtMs === null) {
        return { hasUrl, expired: true, secondsRemaining: 0 };
      }
      const ttlSeconds =
        typeof doc.expires_in === 'number' && doc.expires_in > 0 ? doc.expires_in : 60;
      const expiresAtMs = fetchedAtMs + ttlSeconds * 1000;
      const secondsRemaining = Math.max(0, Math.ceil((expiresAtMs - nowMs) / 1000));
      return {
        hasUrl,
        expired: secondsRemaining <= 0,
        secondsRemaining,
      };
    },
    [fetchedAtMs, nowMs]
  );

  const previewDoc = useMemo(() => {
    if (!previewDocId || !detail) return null;
    return detail.documents.find((doc) => doc.id === previewDocId) ?? null;
  }, [detail, previewDocId]);

  const previewValidity = previewDoc ? getUrlValidity(previewDoc) : null;

  const handleRefresh = () => {
    if (submittingAction) return;
    setPreviewError(null);
    setActionBanner(null);
    setReloadTick((prev) => prev + 1);
  };

  const handleOpenModeration = (action: ModerationActionType) => {
    if (!detail || submittingAction) return;
    const allowed = getAvailableModerationActions(detail.profile.verification_status);
    if (!allowed.includes(action)) return;
    setPreviewDocId(null);
    setPreviewError(null);
    setActionApiError(null);
    setActiveAction(action);
  };

  const handleCancelModeration = () => {
    if (submittingAction) return;
    setActiveAction(null);
    setActionApiError(null);
  };

  const handleConfirmModeration = async (payload: {
    review_notes: string;
    rejection_reasons: string[];
  }) => {
    if (!detail || !activeAction || actionInFlightRef.current) {
      return;
    }

    const currentStatus = detail.profile.verification_status;
    const allowed = getAvailableModerationActions(currentStatus);
    if (!allowed.includes(activeAction)) {
      setActionApiError(
        `Action "${activeAction}" is not valid while application status is "${currentStatus}". Refresh the application and try again.`
      );
      return;
    }

    const targetProfileId = detail.profile.id;
    const targetAction = activeAction;

    actionInFlightRef.current = true;
    setSubmittingAction(true);
    setActionApiError(null);

    moderationAbortRef.current?.abort();
    const moderationController = new AbortController();
    moderationAbortRef.current = moderationController;

    let mutationResult;
    try {
      switch (targetAction) {
        case 'approve':
          mutationResult = await approveArtisanVerification(
            targetProfileId,
            { review_notes: payload.review_notes },
            moderationController.signal
          );
          break;
        case 'reject':
          mutationResult = await rejectArtisanVerification(
            targetProfileId,
            {
              review_notes: payload.review_notes,
              rejection_reasons: payload.rejection_reasons,
            },
            moderationController.signal
          );
          break;
        case 'suspend':
          mutationResult = await suspendArtisanVerification(
            targetProfileId,
            { review_notes: payload.review_notes },
            moderationController.signal
          );
          break;
        case 'reopen':
          mutationResult = await reopenArtisanVerification(
            targetProfileId,
            { review_notes: payload.review_notes },
            moderationController.signal
          );
          break;
      }
    } catch (err) {
      if (mountedRef.current) {
        setActionApiError(formatVerificationError(err));
        setSubmittingAction(false);
      }
      actionInFlightRef.current = false;
      return;
    }

    // Cancel any earlier detail GET so a stale response cannot overwrite post-mutation data.
    abortRef.current?.abort();
    const refreshController = new AbortController();
    abortRef.current = refreshController;
    const seq = ++requestSeqRef.current;

    try {
      const refreshed = await getVerificationDetail(
        targetProfileId,
        refreshController.signal
      );
      if (!mountedRef.current || seq !== requestSeqRef.current) {
        return;
      }
      const timestamp = Date.now();
      setDetail(refreshed);
      setFetchedAtMs(timestamp);
      setNowMs(timestamp);
      setActiveAction(null);
      setActionApiError(null);
      setActionBanner({
        type: 'success',
        message: getActionSuccessMessage(targetAction, refreshed.profile.business_name),
      });
    } catch (refreshErr) {
      if (!mountedRef.current || seq !== requestSeqRef.current) {
        return;
      }
      // Update profile status from the server-confirmed mutation response so UI actions remain valid.
      const confirmedProfile = mutationResult.profile;
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              profile: {
                ...prev.profile,
                verification_status: confirmedProfile.verification_status,
                verified_at: confirmedProfile.verified_at,
                verified_by: confirmedProfile.verified_by,
                updated_at: confirmedProfile.updated_at,
              },
            }
          : prev
      );
      setActiveAction(null);
      setActionApiError(null);
      setActionBanner({
        type: 'warning',
        message: `Moderation action succeeded (status is now ${confirmedProfile.verification_status}), but refreshing full details and history failed: ${formatVerificationError(
          refreshErr
        )} Click Refresh Document Links to reload.`,
      });
    } finally {
      if (mountedRef.current) {
        setSubmittingAction(false);
      }
      actionInFlightRef.current = false;
    }
  };

  const availableActions = detail
    ? getAvailableModerationActions(detail.profile.verification_status)
    : [];

  return (
    <AdminShell title="Application Details">
      <div className="detail-top-nav">
        <nav className="breadcrumb-row" aria-label="Breadcrumb">
          <Link to={backToQueuePath} className="breadcrumb-link">
            Artisan Verification
          </Link>
          <span aria-hidden="true">/</span>
          <span>Application Details</span>
        </nav>

        <div className="actions-row">
          <Link to={backToQueuePath} className="btn btn--secondary btn--sm">
            ← Back to Applications
          </Link>
          <button
            type="button"
            className="btn btn--primary btn--sm"
            onClick={handleRefresh}
            disabled={loading || submittingAction || !isValidProfileId}>
            {loading ? 'Refreshing...' : 'Refresh Document Links'}
          </button>
        </div>
      </div>

      {loading ? (
        <section className="state-panel" aria-busy="true" aria-live="polite">
          <div className="spinner" aria-hidden="true" />
          <h2 className="panel-title">Loading Application Details</h2>
          <p className="section-subtitle">
            Fetching profile information, verification documents, and moderation history...
          </p>
        </section>
      ) : error || !detail ? (
        <section className="state-panel" role="alert">
          <h2 className="panel-title">
            {notFound ? 'Application Not Found' : 'Could Not Load Application'}
          </h2>
          <div className="banner banner--error">
            {error ?? 'Application details are unavailable.'}
          </div>
          <div className="actions-row">
            {!notFound && isValidProfileId ? (
              <button
                type="button"
                className="btn btn--primary"
                onClick={handleRefresh}>
                Retry
              </button>
            ) : null}
            <Link to={backToQueuePath} className="btn btn--secondary">
              Back to Applications
            </Link>
          </div>
        </section>
      ) : (
        <>
          {/* Hero Summary */}
          <section className="dashboard-hero" aria-labelledby="detail-hero-title">
            <div className="dashboard-hero-top">
              <div>
                <p className="brand-overline">Artisan Application</p>
                <h2 id="detail-hero-title" className="dashboard-title">
                  {detail.profile.business_name}
                </h2>
                <p className="section-subtitle" style={{ marginTop: 4 }}>
                  {detail.profile.owner.full_name} · {detail.profile.owner.email}
                </p>
              </div>
              <VerificationStatusBadge status={detail.profile.verification_status} />
            </div>

            <TibebStrip />

            {actionBanner ? (
              <div
                className={`banner ${
                  actionBanner.type === 'success' ? 'banner--success' : 'banner--warning'
                } banner--dismissible`}
                role="status">
                <span>{actionBanner.message}</span>
                <button
                  type="button"
                  className="banner-dismiss-btn"
                  onClick={() => setActionBanner(null)}
                  aria-label="Dismiss notification">
                  ×
                </button>
              </div>
            ) : null}

            <div className="moderation-actions-bar" aria-label="Moderation actions">
              <div className="moderation-actions-copy">
                <strong>Moderation Actions</strong>
                <span className="section-subtitle">
                  {availableActions.length > 0
                    ? `Available decisions for ${statusLabel(
                        detail.profile.verification_status
                      ).toLowerCase()} applications:`
                    : 'No moderation actions are available until the artisan submits verification documents.'}
                </span>
              </div>

              {availableActions.length > 0 ? (
                <div className="actions-row">
                  {availableActions.includes('approve') ? (
                    <button
                      type="button"
                      className="btn btn--primary btn--sm"
                      onClick={() => handleOpenModeration('approve')}
                      disabled={submittingAction || loading}>
                      Approve Application
                    </button>
                  ) : null}
                  {availableActions.includes('reject') ? (
                    <button
                      type="button"
                      className="btn btn--danger btn--sm"
                      onClick={() => handleOpenModeration('reject')}
                      disabled={submittingAction || loading}>
                      Reject Application
                    </button>
                  ) : null}
                  {availableActions.includes('suspend') ? (
                    <button
                      type="button"
                      className="btn btn--gold btn--sm"
                      onClick={() => handleOpenModeration('suspend')}
                      disabled={submittingAction || loading}>
                      Suspend Artisan
                    </button>
                  ) : null}
                  {availableActions.includes('reopen') ? (
                    <button
                      type="button"
                      className="btn btn--terracotta btn--sm"
                      onClick={() => handleOpenModeration('reopen')}
                      disabled={submittingAction || loading}>
                      Reopen Application
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </section>

          {/* Artisan Personal & Business Information */}
          <div className="dashboard-grid">
            <section className="panel" aria-labelledby="personal-info-heading">
              <h2 id="personal-info-heading" className="panel-title">
                Artisan Personal Information
              </h2>

              <div className="detail-list">
                <div className="detail-row">
                  <span className="detail-label">Full Name</span>
                  <span className="detail-value">{detail.profile.owner.full_name}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Email</span>
                  <span className="detail-value">{detail.profile.owner.email}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">User Role</span>
                  <span className="detail-value">{detail.profile.owner.role}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Account Status</span>
                  <span className="detail-value">
                    {detail.profile.owner.account_status}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Account Created</span>
                  <span className="detail-value">
                    {formatDateTime(detail.profile.owner.created_at)}
                  </span>
                </div>
              </div>
            </section>

            <section className="panel" aria-labelledby="business-info-heading">
              <h2 id="business-info-heading" className="panel-title">
                Business &amp; Application Information
              </h2>

              <div className="detail-list">
                <div className="detail-row">
                  <span className="detail-label">Business Name</span>
                  <span className="detail-value">{detail.profile.business_name}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Profile Slug</span>
                  <span className="detail-value">{detail.profile.slug}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Craft Specialty</span>
                  <span className="detail-value">{detail.profile.craft_specialty}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Location</span>
                  <span className="detail-value">
                    {detail.profile.city}, {detail.profile.region}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Verification Status</span>
                  <span className="detail-value">
                    <VerificationStatusBadge
                      status={detail.profile.verification_status}
                    />
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Accepting Orders</span>
                  <span className="detail-value">
                    {detail.profile.is_accepting_orders ? 'Yes' : 'No'}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Submission Round</span>
                  <span className="detail-value">
                    {detail.profile.latest_submission_round > 0
                      ? `Round ${detail.profile.latest_submission_round}`
                      : 'No documents submitted'}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Documents Submitted</span>
                  <span className="detail-value">{detail.profile.document_count}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Profile Created</span>
                  <span className="detail-value">
                    {formatDateTime(detail.profile.created_at)}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Last Updated</span>
                  <span className="detail-value">
                    {formatDateTime(detail.profile.updated_at)}
                  </span>
                </div>
                {detail.profile.verified_at ? (
                  <div className="detail-row">
                    <span className="detail-label">Verified At</span>
                    <span className="detail-value">
                      {formatDateTime(detail.profile.verified_at)}
                    </span>
                  </div>
                ) : null}
                {detail.profile.verified_by ? (
                  <div className="detail-row">
                    <span className="detail-label">Verified By (ID)</span>
                    <span className="detail-value">{detail.profile.verified_by}</span>
                  </div>
                ) : null}
              </div>

              {detail.profile.bio?.trim() ? (
                <div className="field-group">
                  <span className="detail-label">Workshop Bio</span>
                  <div className="bio-box">{detail.profile.bio}</div>
                </div>
              ) : null}
            </section>
          </div>

          {/* Verification Documents */}
          <section className="panel" aria-labelledby="documents-heading">
            <div className="section-header-row">
              <div>
                <h2 id="documents-heading" className="panel-title">
                  Verification Documents ({detail.documents.length})
                </h2>
                <p className="section-subtitle">
                  Private document links expire 60 seconds after retrieval. Opening a
                  document confirms file readability only and does not verify document
                  authenticity.
                </p>
              </div>
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                onClick={handleRefresh}
                disabled={loading || submittingAction}>
                Refresh Document Links
              </button>
            </div>

            {detail.documents.length === 0 ? (
              <div className="banner banner--warning">
                No verification documents have been uploaded for this application yet.
              </div>
            ) : (
              <div className="documents-grid">
                {detail.documents.map((doc) => {
                  const validity = getUrlValidity(doc);
                  const canPreview = isPreviewableMime(doc.mime_type);

                  return (
                    <article key={doc.id} className="document-card">
                      <div className="document-card-header">
                        <div>
                          <div className="document-title">
                            {documentTypeLabel(doc.document_type)}
                          </div>
                          <div className="cell-secondary">{doc.file_name}</div>
                        </div>
                        <span className="pill pill--neutral">{doc.document_status}</span>
                      </div>

                      <div className="document-meta-grid">
                        <span>Submission Round: Round {doc.submission_round}</span>
                        <span>
                          File: {doc.mime_type} · {formatBytes(doc.file_size_bytes)}
                        </span>
                        <span>Uploaded: {formatDateTime(doc.created_at)}</span>
                        <span>
                          Signed URL:{' '}
                          {!validity.hasUrl ? (
                            <strong style={{ color: 'var(--error)' }}>Unavailable</strong>
                          ) : validity.expired ? (
                            <strong style={{ color: 'var(--error)' }}>
                              Expired — refresh required
                            </strong>
                          ) : (
                            <strong style={{ color: 'var(--forest)' }}>
                              Active ({validity.secondsRemaining}s remaining)
                            </strong>
                          )}
                        </span>
                      </div>

                      {doc.notes?.trim() ? (
                        <div className="document-notes">
                          <strong>Artisan notes:</strong> {doc.notes}
                        </div>
                      ) : null}

                      {!validity.hasUrl ? (
                        <div className="banner banner--error">
                          Document link unavailable. Click Refresh Document Links to retry.
                        </div>
                      ) : validity.expired ? (
                        <div className="banner banner--warning">
                          Signed document URL expired after {doc.expires_in}s. Refresh
                          details to generate a new link.
                        </div>
                      ) : null}

                      <div className="actions-row">
                        {validity.hasUrl && !validity.expired ? (
                          <>
                            <a
                              href={doc.signed_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn--primary btn--sm">
                              Open Document
                            </a>
                            {canPreview ? (
                              <button
                                type="button"
                                className="btn btn--secondary btn--sm"
                                onClick={() => {
                                  setPreviewError(null);
                                  setPreviewDocId(doc.id);
                                }}>
                                Preview
                              </button>
                            ) : null}
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn btn--secondary btn--sm"
                            onClick={handleRefresh}>
                            Refresh Document Links
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Moderation History */}
          <section className="panel" aria-labelledby="reviews-heading">
            <div>
              <h2 id="reviews-heading" className="panel-title">
                Moderation History ({detail.reviews.length})
              </h2>
              <p className="section-subtitle">
                Immutable audit log of verification decisions recorded by administrators.
              </p>
            </div>

            {detail.reviews.length === 0 ? (
              <div className="banner banner--info">
                No moderation history exists yet for this artisan application.
              </div>
            ) : (
              <div className="reviews-list">
                {detail.reviews.map((review) => {
                  const badge = decisionBadge(review.decision);
                  const reasons = parseRejectionReasons(review.rejection_reasons);

                  return (
                    <article key={review.id} className="review-item">
                      <div className="review-item-header">
                        <div className="actions-row">
                          <span className={`pill ${badge.className}`}>{badge.label}</span>
                          <span className="review-meta-line">
                            From {statusLabel(review.previous_status)} · Round{' '}
                            {review.submission_round}
                          </span>
                        </div>
                        <span className="review-meta-line">
                          {formatDateTime(review.created_at)}
                        </span>
                      </div>

                      <div className="review-meta-line">
                        Reviewer ID: <code>{review.reviewer_id}</code>
                      </div>

                      <p className="review-notes-text">{review.review_notes}</p>

                      {reasons.length > 0 ? (
                        <div className="reasons-list" aria-label="Rejection reasons">
                          {reasons.map((reason, idx) => (
                            <span key={`${review.id}-${idx}`} className="pill pill--error">
                              {reason}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {/* Document Preview Modal */}
      {previewDoc && previewValidity ? (
        <div
          className="preview-modal-backdrop"
          onClick={() => {
            setPreviewDocId(null);
            setPreviewError(null);
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="preview-modal-title">
          <div className="preview-modal" onClick={(e) => e.stopPropagation()}>
            <div className="preview-modal-header">
              <div>
                <h3 id="preview-modal-title" className="panel-title">
                  {documentTypeLabel(previewDoc.document_type)} — {previewDoc.file_name}
                </h3>
                <p className="section-subtitle">
                  {previewValidity.expired
                    ? 'Signed URL expired'
                    : `Signed link expires in ${previewValidity.secondsRemaining}s`}
                </p>
              </div>
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                onClick={() => {
                  setPreviewDocId(null);
                  setPreviewError(null);
                }}>
                Close
              </button>
            </div>

            <div className="preview-modal-body">
              {!previewValidity.hasUrl || previewValidity.expired ? (
                <>
                  <div className="banner banner--warning">
                    This signed document URL expired after 60 seconds. Refresh details to
                    request a fresh URL.
                  </div>
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={handleRefresh}>
                    Refresh Document Links
                  </button>
                </>
              ) : previewError ? (
                <>
                  <div className="banner banner--error">{previewError}</div>
                  <div className="actions-row">
                    <a
                      href={previewDoc.signed_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn--primary">
                      Open Document in New Tab
                    </a>
                    <button
                      type="button"
                      className="btn btn--secondary"
                      onClick={handleRefresh}>
                      Refresh Document Links
                    </button>
                  </div>
                </>
              ) : isImageMime(previewDoc.mime_type) ? (
                <>
                  <img
                    src={previewDoc.signed_url}
                    alt={previewDoc.file_name}
                    className="preview-image"
                    onError={() =>
                      setPreviewError(
                        'Could not display image preview. The signed URL may have expired or been blocked.'
                      )
                    }
                  />
                  <a
                    href={previewDoc.signed_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn--secondary btn--sm">
                    Open Full Image in New Tab
                  </a>
                </>
              ) : previewDoc.mime_type === 'application/pdf' ? (
                <>
                  <iframe
                    src={previewDoc.signed_url}
                    title={previewDoc.file_name}
                    className="preview-pdf-frame"
                    onError={() =>
                      setPreviewError(
                        'Inline PDF preview failed. Open the document in a new tab or refresh the signed link.'
                      )
                    }
                  />
                  <a
                    href={previewDoc.signed_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn--secondary btn--sm">
                    Open PDF in New Tab
                  </a>
                </>
              ) : (
                <a
                  href={previewDoc.signed_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn--primary">
                  Open Document in New Tab
                </a>
              )}
            </div>
          </div>
        </div>
      ) : null}

      <VerificationModerationDialog
        action={activeAction}
        businessName={detail?.profile.business_name ?? ''}
        applicantName={detail?.profile.owner.full_name ?? ''}
        currentStatus={detail?.profile.verification_status ?? 'not_submitted'}
        submitting={submittingAction}
        apiError={actionApiError}
        onCancel={handleCancelModeration}
        onConfirm={(payload) => void handleConfirmModeration(payload)}
      />
    </AdminShell>
  );
}
