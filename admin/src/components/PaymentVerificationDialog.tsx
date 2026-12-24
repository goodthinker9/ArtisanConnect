import { useEffect, useId, useRef } from 'react';

import { PaymentStatusBadge } from './PaymentStatusBadge';
import { AdminPaymentDetail } from '../types/payment';

interface PaymentVerificationDialogProps {
  open: boolean;
  payment: AdminPaymentDetail;
  submitting: boolean;
  apiError: string | null;
  apiErrorHint: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

function formatPriceEtb(value: number | null | undefined, currency = 'ETB'): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return '—';
  }
  return `${currency} ${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function PaymentVerificationDialog({
  open,
  payment,
  submitting,
  apiError,
  apiErrorHint,
  onCancel,
  onConfirm,
}: PaymentVerificationDialogProps) {
  const titleId = useId();
  const descId = useId();
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    const focusTimer = window.setTimeout(() => {
      cancelBtnRef.current?.focus();
    }, 0);
    return () => window.clearTimeout(focusTimer);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onCancel, submitting]);

  if (!open) {
    return null;
  }

  const isOrderCancelled = payment.order.order_status === 'cancelled';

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
            <span className="pill pill--forest" style={{ marginBottom: 8 }}>
              Chapa Verification
            </span>
            <h3 id={titleId} className="panel-title">
              Verify Payment with Chapa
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

        <div className="moderation-modal-body">
          <p id={descId} className="moderation-consequence">
            The backend will contact Chapa server-to-server to check transaction{' '}
            <code className="order-ref-code">{payment.tx_ref}</code> and reconcile the
            transaction reference, currency ({payment.currency}), and amount (
            {formatPriceEtb(payment.amount_etb, payment.currency)}). Payment status and
            server verification metadata are updated only from the backend response.
          </p>

          <div className="detail-list">
            <div className="detail-row">
              <span className="detail-label">Transaction Reference</span>
              <span className="detail-value">
                <code className="order-ref-code">{payment.tx_ref}</code>
              </span>
            </div>
            <div className="detail-row">
              <span className="detail-label">Provider</span>
              <span className="detail-value">{payment.provider}</span>
            </div>
            <div className="detail-row">
              <span className="detail-label">Expected Amount</span>
              <span className="detail-value">
                {formatPriceEtb(payment.amount_etb, payment.currency)}
              </span>
            </div>
            <div className="detail-row">
              <span className="detail-label">Current Status</span>
              <span className="detail-value">
                <PaymentStatusBadge status={payment.payment_status} />
              </span>
            </div>
            <div className="detail-row">
              <span className="detail-label">Related Order</span>
              <span className="detail-value">
                {payment.order.order_reference} ({payment.order.order_status})
              </span>
            </div>
          </div>

          {isOrderCancelled ? (
            <div className="banner banner--warning" role="status">
              <strong>Cancelled Order:</strong> If Chapa confirms this payment succeeded,
              the backend will record it as succeeded and flag it for manual refund
              review. It will <strong>not</strong> automatically issue a refund.
            </div>
          ) : null}

          <div className="banner banner--info" role="note">
            Verification and refund recording are separate operations. This action checks
            the transaction status with Chapa only and never issues or records a refund.
          </div>

          {submitting ? (
            <div className="banner banner--info" aria-live="polite">
              Contacting Chapa and reconciling transaction reference, currency, and
              amount...
            </div>
          ) : null}

          {apiError ? (
            <div className="banner banner--error" role="alert">
              <div>{apiError}</div>
              {apiErrorHint ? (
                <div style={{ marginTop: 6, fontSize: 12.5 }}>{apiErrorHint}</div>
              ) : null}
            </div>
          ) : null}

          <div className="moderation-modal-footer">
            <button
              ref={cancelBtnRef}
              type="button"
              className="btn btn--secondary"
              onClick={onCancel}
              disabled={submitting}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={onConfirm}
              disabled={submitting}>
              {submitting ? (
                <>
                  <span className="spinner spinner--inline" aria-hidden="true" />
                  <span>Verifying...</span>
                </>
              ) : (
                'Confirm Verification'
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
