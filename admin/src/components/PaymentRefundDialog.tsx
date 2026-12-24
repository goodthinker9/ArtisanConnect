import { FormEvent, useEffect, useId, useRef, useState } from 'react';

import { AdminPaymentDetail } from '../types/payment';

const REF_MIN = 3;
const REF_MAX = 128;
const NOTES_MIN = 3;
const NOTES_MAX = 500;

export interface PaymentRefundDialogSubmitPayload {
  refund_reference: string;
  refund_notes: string;
}

interface PaymentRefundDialogProps {
  open: boolean;
  payment: AdminPaymentDetail;
  submitting: boolean;
  apiError: string | null;
  onCancel: () => void;
  onConfirm: (payload: PaymentRefundDialogSubmitPayload) => void | Promise<void>;
}

export function PaymentRefundDialog({
  open,
  payment,
  submitting,
  apiError,
  onCancel,
  onConfirm,
}: PaymentRefundDialogProps) {
  const titleId = useId();
  const descId = useId();
  const refInputId = useId();
  const notesInputId = useId();

  const refInputRef = useRef<HTMLInputElement | null>(null);
  const wasOpenRef = useRef(false);

  const [refundReference, setRefundReference] = useState('');
  const [refundNotes, setRefundNotes] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    if (justOpened) {
      setRefundReference('');
      setRefundNotes('');
      setValidationError(null);
    }
    if (!open) {
      setValidationError(null);
    }
    wasOpenRef.current = open;
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const focusTimer = window.setTimeout(() => {
      refInputRef.current?.focus();
    }, 0);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, submitting, onCancel]);

  if (!open) {
    return null;
  }

  const trimmedRef = refundReference.trim();
  const trimmedNotes = refundNotes.trim();
  const refLen = trimmedRef.length;
  const notesLen = trimmedNotes.length;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    if (refLen < REF_MIN || refLen > REF_MAX) {
      setValidationError(
        `Refund reference must be between ${REF_MIN} and ${REF_MAX} characters.`
      );
      refInputRef.current?.focus();
      return;
    }

    if (notesLen < NOTES_MIN || notesLen > NOTES_MAX) {
      setValidationError(
        `Refund notes must be between ${NOTES_MIN} and ${NOTES_MAX} characters.`
      );
      return;
    }

    setValidationError(null);
    void onConfirm({
      refund_reference: trimmedRef,
      refund_notes: trimmedNotes,
    });
  };

  const displayError = validationError ?? apiError;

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
            <span className="pill pill--terracotta" style={{ marginBottom: 8 }}>
              Refund Recording
            </span>
            <h3 id={titleId} className="panel-title">
              Record External Refund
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
            This records a refund that has already been processed externally for
            payment <code className="order-ref-code">{payment.tx_ref}</code>. It
            does not send money or initiate a refund through Chapa.
          </p>

          <div className="banner banner--warning" role="status">
            <strong>External refund only:</strong> This action records a refund that
            has already been processed externally. It does not send money or
            initiate a refund through Chapa.
          </div>

          <div className="detail-list">
            <div className="detail-row">
              <span className="detail-label">Transaction Reference</span>
              <span className="detail-value">
                <code className="order-ref-code">{payment.tx_ref}</code>
              </span>
            </div>
            <div className="detail-row">
              <span className="detail-label">Amount</span>
              <span className="detail-value">
                {payment.amount_etb.toLocaleString('en-US', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}{' '}
                {payment.currency}
              </span>
            </div>
            <div className="detail-row">
              <span className="detail-label">Related Order</span>
              <span className="detail-value">
                {payment.order.order_reference} ({payment.order.order_status})
              </span>
            </div>
          </div>

          <div className="field-group">
            <div className="field-label-row">
              <label htmlFor={refInputId} className="field-label">
                Refund Reference <span aria-hidden="true">*</span>
              </label>
              <span
                className={`char-counter ${
                  refLen > REF_MAX || refLen < REF_MIN ? 'char-counter--error' : ''
                }`}>
                {refLen}/{REF_MAX}
              </span>
            </div>
            <input
              ref={refInputRef}
              id={refInputId}
              type="text"
              className="text-input"
              value={refundReference}
              onChange={(event) => {
                setRefundReference(event.target.value);
                if (validationError) setValidationError(null);
              }}
              placeholder="External refund reference"
              maxLength={REF_MAX}
              disabled={submitting}
              required
              aria-required="true"
            />
            <span className="field-hint">
              Between {REF_MIN} and {REF_MAX} characters.
            </span>
          </div>

          <div className="field-group">
            <div className="field-label-row">
              <label htmlFor={notesInputId} className="field-label">
                Refund Notes <span aria-hidden="true">*</span>
              </label>
              <span
                className={`char-counter ${
                  notesLen > NOTES_MAX || notesLen < NOTES_MIN
                    ? 'char-counter--error'
                    : ''
                }`}>
                {notesLen}/{NOTES_MAX}
              </span>
            </div>
            <textarea
              id={notesInputId}
              className="text-input text-area"
              rows={4}
              value={refundNotes}
              onChange={(event) => {
                setRefundNotes(event.target.value);
                if (validationError) setValidationError(null);
              }}
              placeholder="Describe the external refund evidence and context..."
              maxLength={NOTES_MAX}
              disabled={submitting}
              required
              aria-required="true"
            />
            <span className="field-hint">
              Between {NOTES_MIN} and {NOTES_MAX} characters.
            </span>
          </div>

          {displayError ? (
            <div className="banner banner--error" role="alert">
              {displayError}
            </div>
          ) : null}

          {submitting ? (
            <div className="banner banner--info" aria-live="polite">
              Recording refund evidence with the backend...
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
              className="btn btn--primary"
              disabled={submitting}>
              {submitting ? (
                <>
                  <span className="spinner spinner--inline" aria-hidden="true" />
                  <span>Recording...</span>
                </>
              ) : (
                'Record Refund'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}