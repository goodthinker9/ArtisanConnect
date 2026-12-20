import React, { useEffect, useId, useRef, useState } from 'react';

import { ProductModerationActionType } from '../types/product';

const MAX_TEXT_LENGTH = 2000;

interface ProductModerationDialogProps {
  action: ProductModerationActionType | null;
  productName: string;
  artisanName: string;
  imageCount: number;
  submitting: boolean;
  apiError: string | null;
  onCancel: () => void;
  onConfirm: (payload: { rejection_reason?: string; review_notes?: string }) => void;
}

export function ProductModerationDialog({
  action,
  productName,
  artisanName,
  imageCount,
  submitting,
  apiError,
  onCancel,
  onConfirm,
}: ProductModerationDialogProps) {
  const titleId = useId();
  const descId = useId();
  const reasonId = useId();
  const notesId = useId();

  const [rejectionReason, setRejectionReason] = useState('');
  const [reviewNotes, setReviewNotes] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [notesError, setNotesError] = useState<string | null>(null);

  const reasonInputRef = useRef<HTMLTextAreaElement | null>(null);
  const notesInputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!action) return;
    setRejectionReason('');
    setReviewNotes('');
    setReasonError(null);
    setNotesError(null);

    const focusTimer = window.setTimeout(() => {
      if (action === 'reject') {
        reasonInputRef.current?.focus();
      } else {
        notesInputRef.current?.focus();
      }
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

  const isApprove = action === 'approve';
  const trimmedReasonLen = rejectionReason.trim().length;
  const trimmedNotesLen = reviewNotes.trim().length;

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    let hasError = false;
    const trimmedReason = rejectionReason.trim();
    const trimmedNotes = reviewNotes.trim();

    if (!isApprove) {
      if (trimmedReason.length === 0) {
        setReasonError('Rejection reason is required.');
        reasonInputRef.current?.focus();
        hasError = true;
      } else if (trimmedReason.length > MAX_TEXT_LENGTH) {
        setReasonError(
          `Rejection reason must be at most ${MAX_TEXT_LENGTH} characters.`
        );
        reasonInputRef.current?.focus();
        hasError = true;
      } else {
        setReasonError(null);
      }
    }

    if (trimmedNotes.length > MAX_TEXT_LENGTH) {
      setNotesError(`Review notes must be at most ${MAX_TEXT_LENGTH} characters.`);
      if (!hasError) {
        notesInputRef.current?.focus();
      }
      hasError = true;
    } else {
      setNotesError(null);
    }

    if (hasError) return;

    if (isApprove) {
      onConfirm(trimmedNotes ? { review_notes: trimmedNotes } : {});
    } else {
      onConfirm({
        rejection_reason: trimmedReason,
        ...(trimmedNotes ? { review_notes: trimmedNotes } : {}),
      });
    }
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
            <span
              className={`pill ${isApprove ? 'pill--forest' : 'pill--error'}`}
              style={{ marginBottom: 8 }}>
              {isApprove ? 'Approve -> Published' : 'Reject -> Rejected'}
            </span>
            <h3 id={titleId} className="panel-title">
              {isApprove ? 'Approve Product Listing' : 'Reject Product Listing'}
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
            {isApprove
              ? `Approving "${productName}" (${artisanName}) publishes the product to the customer catalog so shoppers can browse it.`
              : `Rejecting "${productName}" (${artisanName}) returns the listing status to Rejected. The artisan can edit the product and resubmit it for review.`}
          </p>

          {isApprove && imageCount === 0 ? (
            <div className="banner banner--warning" role="status">
              <strong>No Uploaded Images:</strong> This product currently has zero uploaded
              images. Confirm approval only if you intend to publish it without photos.
            </div>
          ) : null}

          {apiError ? (
            <div className="banner banner--error" role="alert">
              {apiError}
            </div>
          ) : null}

          {!isApprove ? (
            <div className="field-group">
              <div className="field-label-row">
                <label htmlFor={reasonId} className="field-label">
                  Rejection Reason <span aria-hidden="true">*</span>
                </label>
                <span
                  className={`char-counter ${
                    trimmedReasonLen > MAX_TEXT_LENGTH ? 'char-counter--error' : ''
                  }`}>
                  {trimmedReasonLen}/{MAX_TEXT_LENGTH}
                </span>
              </div>

              <textarea
                ref={reasonInputRef}
                id={reasonId}
                className="text-input text-area"
                rows={4}
                value={rejectionReason}
                onChange={(e) => {
                  setRejectionReason(e.target.value);
                  if (reasonError) setReasonError(null);
                }}
                placeholder="Explain clearly why the product was rejected so the artisan knows what to fix..."
                disabled={submitting}
                required
                aria-required="true"
                aria-invalid={Boolean(reasonError)}
              />

              {reasonError ? (
                <p className="field-error" role="alert">
                  {reasonError}
                </p>
              ) : (
                <p className="field-hint">
                  Required. Shown directly to the artisan on their product screen and
                  saved in moderation history.
                </p>
              )}
            </div>
          ) : null}

          <div className="field-group">
            <div className="field-label-row">
              <label htmlFor={notesId} className="field-label">
                Review Notes (Optional)
              </label>
              <span
                className={`char-counter ${
                  trimmedNotesLen > MAX_TEXT_LENGTH ? 'char-counter--error' : ''
                }`}>
                {trimmedNotesLen}/{MAX_TEXT_LENGTH}
              </span>
            </div>

            <textarea
              ref={notesInputRef}
              id={notesId}
              className="text-input text-area"
              rows={3}
              value={reviewNotes}
              onChange={(e) => {
                setReviewNotes(e.target.value);
                if (notesError) setNotesError(null);
              }}
              placeholder={
                isApprove
                  ? 'Optional internal moderation notes for this approval...'
                  : 'Optional additional review notes for the audit log...'
              }
              disabled={submitting}
              aria-invalid={Boolean(notesError)}
            />

            {notesError ? (
              <p className="field-error" role="alert">
                {notesError}
              </p>
            ) : (
              <p className="field-hint">
                Optional. Leave blank to omit review notes, or enter up to{' '}
                {MAX_TEXT_LENGTH} characters.
              </p>
            )}
          </div>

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
              className={`btn ${isApprove ? 'btn--primary' : 'btn--danger'}`}
              disabled={submitting}>
              {submitting ? (
                <>
                  <span className="spinner spinner--inline" aria-hidden="true" />
                  <span>{isApprove ? 'Approving...' : 'Rejecting...'}</span>
                </>
              ) : isApprove ? (
                'Confirm Approval'
              ) : (
                'Confirm Rejection'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
