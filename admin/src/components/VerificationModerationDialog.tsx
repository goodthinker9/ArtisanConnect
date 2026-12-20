import React, { useEffect, useId, useRef, useState } from 'react';

import { ModerationActionType, VerificationStatus } from '../types/verification';

const MAX_REVIEW_NOTES_LENGTH = 2000;
const MAX_REJECTION_REASONS = 20;
const MAX_REASON_LENGTH = 256;

interface VerificationModerationDialogProps {
  action: ModerationActionType | null;
  businessName: string;
  applicantName: string;
  currentStatus: VerificationStatus;
  submitting: boolean;
  apiError: string | null;
  onCancel: () => void;
  onConfirm: (payload: { review_notes: string; rejection_reasons: string[] }) => void;
}

interface ActionMeta {
  title: string;
  badgeLabel: string;
  badgeClass: string;
  consequence: string;
  notesLabel: string;
  notesPlaceholder: string;
  confirmLabel: string;
  submittingLabel: string;
  confirmBtnClass: string;
}

function getActionMeta(
  action: ModerationActionType,
  businessName: string,
  applicantName: string,
  currentStatus: VerificationStatus
): ActionMeta {
  switch (action) {
    case 'approve':
      return {
        title: 'Approve Artisan Application',
        badgeLabel: 'Approve -> Approved',
        badgeClass: 'pill--forest',
        consequence: `Approving "${businessName}" (${applicantName}) marks the application as Approved and grants the owner the artisan role so they are eligible to manage an artisan shop and submit products.`,
        notesLabel: 'Approval Review Notes',
        notesPlaceholder:
          'Summarize verification checks completed (for example: documents verified and craft details confirmed)...',
        confirmLabel: 'Confirm Approval',
        submittingLabel: 'Approving...',
        confirmBtnClass: 'btn--primary',
      };
    case 'reject':
      return {
        title: 'Reject Artisan Application',
        badgeLabel: 'Reject -> Rejected',
        badgeClass: 'pill--error',
        consequence: `Rejecting "${businessName}" (${applicantName}) changes the application status to Rejected and records your review notes and any rejection reasons in the moderation history.`,
        notesLabel: 'Rejection Review Notes',
        notesPlaceholder:
          'Explain why the application is being rejected and what the artisan needs to address before resubmitting...',
        confirmLabel: 'Confirm Rejection',
        submittingLabel: 'Rejecting...',
        confirmBtnClass: 'btn--danger',
      };
    case 'suspend':
      return {
        title: 'Suspend Approved Artisan',
        badgeLabel: 'Suspend -> Suspended',
        badgeClass: 'pill--gold',
        consequence: `Suspending "${businessName}" (${applicantName}) changes the verification status from Approved to Suspended, halting active verified artisan eligibility until an administrator reopens the application.`,
        notesLabel: 'Suspension Reason & Notes',
        notesPlaceholder:
          'Document the policy or verification issue requiring suspension...',
        confirmLabel: 'Confirm Suspension',
        submittingLabel: 'Suspending...',
        confirmBtnClass: 'btn--gold',
      };
    case 'reopen':
      return {
        title: 'Reopen Artisan Application',
        badgeLabel: 'Reopen -> Pending',
        badgeClass: 'pill--terracotta',
        consequence: `Reopening "${businessName}" (${applicantName}) returns the application from ${currentStatus} to Pending review so it can be re-evaluated by administrators.`,
        notesLabel: 'Reopen Review Notes',
        notesPlaceholder:
          'Explain why this application is being reopened for pending review...',
        confirmLabel: 'Confirm Reopen',
        submittingLabel: 'Reopening...',
        confirmBtnClass: 'btn--terracotta',
      };
  }
}

export function VerificationModerationDialog({
  action,
  businessName,
  applicantName,
  currentStatus,
  submitting,
  apiError,
  onCancel,
  onConfirm,
}: VerificationModerationDialogProps) {
  const titleId = useId();
  const descId = useId();
  const notesId = useId();
  const reasonInputId = useId();

  const [reviewNotes, setReviewNotes] = useState('');
  const [rejectionReasons, setRejectionReasons] = useState<string[]>([]);
  const [reasonDraft, setReasonDraft] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [reasonError, setReasonError] = useState<string | null>(null);

  const notesInputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!action) return;
    setReviewNotes('');
    setRejectionReasons([]);
    setReasonDraft('');
    setValidationError(null);
    setReasonError(null);

    const focusTimer = window.setTimeout(() => {
      notesInputRef.current?.focus();
    }, 0);
    return () => window.clearTimeout(focusTimer);
  }, [action]);

  useEffect(() => {
    if (!action) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [action, onCancel, submitting]);

  if (!action) {
    return null;
  }

  const meta = getActionMeta(action, businessName, applicantName, currentStatus);
  const trimmedNotesLength = reviewNotes.trim().length;

  const handleAddReason = () => {
    if (submitting) return;
    const trimmed = reasonDraft.trim();
    if (!trimmed) {
      setReasonError('Enter a rejection reason before adding.');
      return;
    }
    if (trimmed.length > MAX_REASON_LENGTH) {
      setReasonError(`Each rejection reason must be at most ${MAX_REASON_LENGTH} characters.`);
      return;
    }
    if (rejectionReasons.includes(trimmed)) {
      setReasonError('This rejection reason has already been added.');
      return;
    }
    if (rejectionReasons.length >= MAX_REJECTION_REASONS) {
      setReasonError(`You can add at most ${MAX_REJECTION_REASONS} rejection reasons.`);
      return;
    }

    setRejectionReasons((prev) => [...prev, trimmed]);
    setReasonDraft('');
    setReasonError(null);
  };

  const handleRemoveReason = (index: number) => {
    if (submitting) return;
    setRejectionReasons((prev) => prev.filter((_, idx) => idx !== index));
    setReasonError(null);
  };

  const handleReasonKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      handleAddReason();
    }
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    const trimmedNotes = reviewNotes.trim();
    if (trimmedNotes.length === 0) {
      setValidationError('Review notes are required.');
      notesInputRef.current?.focus();
      return;
    }
    if (trimmedNotes.length > MAX_REVIEW_NOTES_LENGTH) {
      setValidationError(
        `Review notes must be at most ${MAX_REVIEW_NOTES_LENGTH} characters.`
      );
      notesInputRef.current?.focus();
      return;
    }

    let finalReasons = rejectionReasons;
    if (action === 'reject') {
      const pendingDraft = reasonDraft.trim();
      if (pendingDraft.length > 0) {
        if (pendingDraft.length > MAX_REASON_LENGTH) {
          setReasonError(
            `Each rejection reason must be at most ${MAX_REASON_LENGTH} characters.`
          );
          return;
        }
        if (!finalReasons.includes(pendingDraft)) {
          if (finalReasons.length >= MAX_REJECTION_REASONS) {
            setReasonError(`You can include at most ${MAX_REJECTION_REASONS} rejection reasons.`);
            return;
          }
          finalReasons = [...finalReasons, pendingDraft];
          setRejectionReasons(finalReasons);
          setReasonDraft('');
        } else {
          setReasonDraft('');
        }
      }
    }

    setValidationError(null);
    setReasonError(null);
    onConfirm({
      review_notes: trimmedNotes,
      rejection_reasons: action === 'reject' ? finalReasons : [],
    });
  };

  return (
    <div
      className="preview-modal-backdrop"
      onClick={() => {
        if (!submitting) {
          onCancel();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descId}>
      <div className="moderation-modal" onClick={(e) => e.stopPropagation()}>
        <div className="preview-modal-header">
          <div>
            <span className={`pill ${meta.badgeClass}`} style={{ marginBottom: 8 }}>
              {meta.badgeLabel}
            </span>
            <h3 id={titleId} className="panel-title">
              {meta.title}
            </h3>
          </div>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={onCancel}
            disabled={submitting}>
            Cancel
          </button>
        </div>

        <form className="moderation-modal-body" onSubmit={handleSubmit} noValidate>
          <p id={descId} className="moderation-consequence">
            {meta.consequence}
          </p>

          {apiError ? (
            <div className="banner banner--error" role="alert">
              {apiError}
            </div>
          ) : null}

          <div className="field-group">
            <div className="field-label-row">
              <label htmlFor={notesId} className="field-label">
                {meta.notesLabel} <span aria-hidden="true">*</span>
              </label>
              <span
                className={`char-counter ${
                  trimmedNotesLength > MAX_REVIEW_NOTES_LENGTH ? 'char-counter--error' : ''
                }`}>
                {trimmedNotesLength}/{MAX_REVIEW_NOTES_LENGTH}
              </span>
            </div>

            <textarea
              ref={notesInputRef}
              id={notesId}
              className="text-input text-area"
              rows={4}
              value={reviewNotes}
              onChange={(e) => {
                setReviewNotes(e.target.value);
                if (validationError) setValidationError(null);
              }}
              placeholder={meta.notesPlaceholder}
              disabled={submitting}
              required
              aria-required="true"
              aria-invalid={Boolean(validationError)}
            />

            {validationError ? (
              <p className="field-error" role="alert">
                {validationError}
              </p>
            ) : (
              <p className="field-hint">
                Required. Saved permanently to the application&apos;s moderation audit history.
              </p>
            )}
          </div>

          {action === 'reject' ? (
            <div className="field-group">
              <div className="field-label-row">
                <label htmlFor={reasonInputId} className="field-label">
                  Rejection Reasons (Optional)
                </label>
                <span className="char-counter">
                  {rejectionReasons.length}/{MAX_REJECTION_REASONS}
                </span>
              </div>

              <div className="reason-add-row">
                <input
                  id={reasonInputId}
                  type="text"
                  className="text-input"
                  value={reasonDraft}
                  onChange={(e) => {
                    setReasonDraft(e.target.value);
                    if (reasonError) setReasonError(null);
                  }}
                  onKeyDown={handleReasonKeyDown}
                  maxLength={MAX_REASON_LENGTH}
                  placeholder="Enter a specific reason (e.g., ID photo blurry)..."
                  disabled={submitting || rejectionReasons.length >= MAX_REJECTION_REASONS}
                />
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={handleAddReason}
                  disabled={submitting || rejectionReasons.length >= MAX_REJECTION_REASONS}>
                  Add Reason
                </button>
              </div>

              {reasonError ? (
                <p className="field-error" role="alert">
                  {reasonError}
                </p>
              ) : (
                <p className="field-hint">
                  Enter free-form reasons (1–{MAX_REASON_LENGTH} characters each, up to{' '}
                  {MAX_REJECTION_REASONS}). Press Enter or click Add Reason.
                </p>
              )}

              {rejectionReasons.length > 0 ? (
                <div className="reasons-list" aria-label="Selected rejection reasons">
                  {rejectionReasons.map((reason, index) => (
                    <span key={`${reason}-${index}`} className="reason-chip">
                      <span>{reason}</span>
                      <button
                        type="button"
                        className="reason-chip-remove"
                        onClick={() => handleRemoveReason(index)}
                        disabled={submitting}
                        aria-label={`Remove reason: ${reason}`}>
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="moderation-modal-footer">
            <button
              type="button"
              className="btn btn--secondary"
              onClick={onCancel}
              disabled={submitting}>
              Cancel
            </button>
            <button
              type="submit"
              className={`btn ${meta.confirmBtnClass}`}
              disabled={submitting}>
              {submitting ? (
                <>
                  <span className="spinner spinner--inline" aria-hidden="true" />
                  <span>{meta.submittingLabel}</span>
                </>
              ) : (
                meta.confirmLabel
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
