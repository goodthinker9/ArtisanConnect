import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';

import { AdminShell } from '../components/AdminShell';
import { PaymentStatusBadge } from '../components/PaymentStatusBadge';
import { PaymentRefundDialog } from '../components/PaymentRefundDialog';
import { PaymentVerificationDialog } from '../components/PaymentVerificationDialog';
import { TibebStrip } from '../components/TibebStrip';
import { ApiError, ApiNetworkError } from '../lib/api';
import {
  formatPaymentError,
  getAdminPaymentById,
  recordAdminPaymentRefund,
  verifyAdminPayment,
} from '../services/paymentsApi';
import { AdminPaymentDetail, VerifyPaymentResult } from '../types/payment';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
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

function formatPriceEtb(value: number | null | undefined, currency = 'ETB'): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return '—';
  }
  return `${currency} ${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function getVerificationErrorHint(error: unknown): string | null {
  if (error instanceof ApiNetworkError) {
    return 'Check that the backend server is reachable and retry when your connection is stable.';
  }
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return 'Sign in again to resume payment verification.';
    }
    if (error.status === 403) {
      return 'An active administrator account is required to verify payments.';
    }
    if (error.status === 404) {
      if (error.code === 'PROVIDER_PAYMENT_NOT_FOUND') {
        return 'The local payment record is unchanged. Chapa may not have recorded this transaction reference yet.';
      }
      return 'Close this dialog and refresh payment details to confirm the record still exists.';
    }
    if (error.status === 409) {
      return 'Close this dialog and refresh payment details to inspect the current payment state.';
    }
    if (error.status === 422) {
      return 'No local payment status change was recorded. Review the payment details before retrying.';
    }
    if (error.status === 502) {
      if (
        error.code === 'PAYMENT_REFERENCE_MISMATCH' ||
        error.code === 'PAYMENT_CURRENCY_MISMATCH' ||
        error.code === 'PAYMENT_AMOUNT_MISMATCH'
      ) {
        return 'Reconciliation failed closed and no local payment status change was recorded. Manual review is required.';
      }
      if (error.code === 'UNSUPPORTED_PROVIDER_STATUS') {
        return 'Chapa returned a transaction status requiring manual review. No local payment status change was recorded.';
      }
      return 'No local payment status change was recorded. Retry after the payment provider responds normally.';
    }
    if (error.status === 503) {
      return 'No local payment status change was recorded. Verify backend Chapa gateway configuration.';
    }
    if (error.status === 504) {
      return 'No local payment status change was confirmed. Refresh payment details before retrying.';
    }
  }
  return null;
}

interface VerificationOutcomeDisplay {
  tone: 'success' | 'warning' | 'info';
  title: string;
  description: string;
}

function getVerificationOutcomeDisplay(
  result: VerifyPaymentResult
): VerificationOutcomeDisplay {
  switch (result.outcome) {
    case 'confirmed':
      return {
        tone: 'success',
        title: 'Payment Verified — Order Confirmed',
        description:
          'Chapa confirmed this payment and the backend reconciled reference, currency, and amount. The related order is now confirmed. Verification does not issue a refund.',
      };
    case 'flagged_for_refund_review':
      return {
        tone: 'warning',
        title: 'Payment Verified — Flagged for Refund Review',
        description:
          'Chapa confirmed a successful payment after the order was already cancelled. The backend marked this payment as succeeded and flagged it for manual refund review. No refund has been issued automatically; refund recording is a separate operation.',
      };
    case 'already_verified':
      return {
        tone: 'info',
        title: 'Payment Already Server-Verified',
        description:
          'This payment was already recorded as server-verified and succeeded. No new Chapa request was required.',
      };
    case 'already_verified_refund_review':
      return {
        tone: 'warning',
        title: 'Payment Already Verified — Refund Review Flagged',
        description:
          'This payment was already server-verified and flagged for manual refund review. No refund has been issued automatically; refund recording is a separate operation.',
      };
    case 'already_refunded':
      return {
        tone: 'info',
        title: 'Payment Already Refunded',
        description:
          'This payment is already recorded as refunded. No new Chapa verification call or status change was performed.',
      };
    case 'preserved_existing_success':
      return {
        tone: 'info',
        title: 'Existing Verified Success Preserved',
        description:
          'The backend kept the existing server-verified succeeded payment status unchanged.',
      };
    case 'preserved_terminal_status':
      return {
        tone: 'info',
        title: 'Existing Status Preserved',
        description: `Chapa reported a pending status, so the backend preserved the payment's current "${result.payment_status}" status.`,
      };
    case 'pending':
      return {
        tone: 'info',
        title: 'Payment Still Pending at Chapa',
        description:
          'Chapa reports this transaction is still pending. The local payment record was updated accordingly and the order status was not changed.',
      };
    case 'already_pending':
      return {
        tone: 'info',
        title: 'Payment Still Pending at Chapa',
        description:
          'Chapa still reports this transaction as pending. Payment and order statuses remain unchanged.',
      };
    case 'failed':
      return {
        tone: 'warning',
        title: 'Payment Failed at Chapa',
        description:
          'Chapa reported this transaction as failed. The local payment status was updated and the order status was not changed.',
      };
    case 'already_failed':
      return {
        tone: 'warning',
        title: 'Payment Remains Failed at Chapa',
        description:
          'Chapa continues to report this transaction as failed. Payment and order statuses remain unchanged.',
      };
    case 'cancelled':
      return {
        tone: 'warning',
        title: 'Payment Cancelled at Chapa',
        description:
          'Chapa reported this transaction as cancelled. The local payment status was updated and the order status was not changed.',
      };
    case 'already_cancelled':
      return {
        tone: 'warning',
        title: 'Payment Remains Cancelled at Chapa',
        description:
          'Chapa continues to report this transaction as cancelled. Payment and order statuses remain unchanged.',
      };
    default:
      return {
        tone: 'info',
        title: 'Verification Completed',
        description: `The backend returned verification outcome "${result.outcome}". Review the updated payment status and metadata below.`,
      };
  }
}

export function PaymentDetailPage() {
  const { paymentId } = useParams<{ paymentId: string }>();
  const location = useLocation();

  const normalizedPaymentId = (paymentId ?? '').trim();
  const isValidPaymentId = UUID_REGEX.test(normalizedPaymentId);

  const rawReturnSearch = (location.state as { returnSearch?: unknown } | null)
    ?.returnSearch;
  const safeReturnSearch =
    typeof rawReturnSearch === 'string' && rawReturnSearch.startsWith('?')
      ? rawReturnSearch
      : '';
  const backToPaymentsPath = `/payments${safeReturnSearch}`;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [payment, setPayment] = useState<AdminPaymentDetail | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [verifyDialogOpen, setVerifyDialogOpen] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifyErrorHint, setVerifyErrorHint] = useState<string | null>(null);
  const [verificationResult, setVerificationResult] =
    useState<VerifyPaymentResult | null>(null);
  const [refreshWarning, setRefreshWarning] = useState<string | null>(null);

  const [refundDialogOpen, setRefundDialogOpen] = useState(false);
  const [refunding, setRefunding] = useState(false);
  const [refundError, setRefundError] = useState<string | null>(null);
  const [refundHistoryId, setRefundHistoryId] = useState<string | null>(null);
  const refundInFlightRef = useRef(false);

  const mountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const verifyInFlightRef = useRef(false);

  const loadPayment = useCallback(async () => {
    if (!isValidPaymentId) {
      if (mountedRef.current) {
        setPayment(null);
        setNotFound(true);
        setError('Invalid payment identifier.');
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

    try {
      const result = await getAdminPaymentById(normalizedPaymentId, controller.signal);
      if (!mountedRef.current || seq !== requestSeqRef.current) {
        return;
      }
      setPayment(result);
    } catch (err) {
      if (
        controller.signal.aborted ||
        !mountedRef.current ||
        seq !== requestSeqRef.current
      ) {
        return;
      }
      setPayment(null);
      if (err instanceof ApiError && err.status === 404) {
        setNotFound(true);
        setError('This payment was not found.');
      } else {
        setError(formatPaymentError(err));
      }
    } finally {
      if (mountedRef.current && seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [isValidPaymentId, normalizedPaymentId]);

  useEffect(() => {
    setVerifyDialogOpen(false);
    setVerifying(false);
    setVerifyError(null);
    setVerifyErrorHint(null);
    setVerificationResult(null);
    setRefreshWarning(null);
    setRefundDialogOpen(false);
    setRefunding(false);
    setRefundError(null);
    setRefundHistoryId(null);
    verifyInFlightRef.current = false;
    refundInFlightRef.current = false;
  }, [normalizedPaymentId]);

  useEffect(() => {
    mountedRef.current = true;
    void loadPayment();

    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, [loadPayment, reloadTick]);

  const handleOpenVerifyDialog = () => {
    if (!payment || verifying || verifyInFlightRef.current) return;
    setVerifyError(null);
    setVerifyErrorHint(null);
    setVerifyDialogOpen(true);
  };

  const handleCancelVerifyDialog = () => {
    if (verifying || verifyInFlightRef.current) return;
    setVerifyDialogOpen(false);
    setVerifyError(null);
    setVerifyErrorHint(null);
  };

  const handleConfirmVerify = async () => {
    if (!payment || !isValidPaymentId || verifying || verifyInFlightRef.current) {
      return;
    }

    const normalizedProvider = (payment.provider ?? '').trim().toLowerCase();
    if (
      normalizedProvider !== 'chapa' ||
      payment.payment_status === 'succeeded' ||
      payment.payment_status === 'refunded'
    ) {
      return;
    }

    verifyInFlightRef.current = true;
    setVerifying(true);
    setVerifyError(null);
    setVerifyErrorHint(null);
    setRefreshWarning(null);

    try {
      const result = await verifyAdminPayment(normalizedPaymentId);
      if (!mountedRef.current) {
        return;
      }

      // Immediately reflect backend-verified payment and verification summary.
      setPayment(result.payment);
      setVerificationResult(result.verification);
      setVerifyDialogOpen(false);

      // Refresh payment details from the server without wiping verification result.
      abortRef.current?.abort();
      const refreshController = new AbortController();
      abortRef.current = refreshController;
      const refreshSeq = ++requestSeqRef.current;

      try {
        const refreshed = await getAdminPaymentById(
          normalizedPaymentId,
          refreshController.signal
        );
        if (
          refreshController.signal.aborted ||
          !mountedRef.current ||
          refreshSeq !== requestSeqRef.current
        ) {
          return;
        }
        setPayment(refreshed);
      } catch (refreshErr) {
        if (
          refreshController.signal.aborted ||
          !mountedRef.current ||
          refreshSeq !== requestSeqRef.current
        ) {
          return;
        }
        setRefreshWarning(
          `Verification completed, but refreshing the latest payment details failed: ${formatPaymentError(refreshErr)}`
        );
      }
    } catch (err) {
      if (!mountedRef.current) {
        return;
      }
      setVerifyError(formatPaymentError(err));
      setVerifyErrorHint(getVerificationErrorHint(err));
    } finally {
      verifyInFlightRef.current = false;
      if (mountedRef.current) {
        setVerifying(false);
      }
    }
  };

  const handleOpenRefundDialog = () => {
    if (!payment || refunding || refundInFlightRef.current) return;
    setRefundError(null);
    setRefundDialogOpen(true);
  };

  const handleCancelRefundDialog = () => {
    if (refunding || refundInFlightRef.current) return;
    setRefundDialogOpen(false);
    setRefundError(null);
  };

  const handleConfirmRefund = async (input: {
    refund_reference: string;
    refund_notes: string;
  }) => {
    if (
      !payment ||
      !isValidPaymentId ||
      refunding ||
      refundInFlightRef.current
    ) {
      return;
    }

    refundInFlightRef.current = true;
    setRefunding(true);
    setRefundError(null);
    setRefreshWarning(null);

    try {
      const result = await recordAdminPaymentRefund(normalizedPaymentId, input);
      if (!mountedRef.current) {
        return;
      }

      setPayment(result.payment);
      setRefundHistoryId(result.history_id);
      setRefundDialogOpen(false);

      // Refresh payment details from the server without wiping refund result.
      abortRef.current?.abort();
      const refreshController = new AbortController();
      abortRef.current = refreshController;
      const refreshSeq = ++requestSeqRef.current;

      try {
        const refreshed = await getAdminPaymentById(
          normalizedPaymentId,
          refreshController.signal
        );
        if (
          refreshController.signal.aborted ||
          !mountedRef.current ||
          refreshSeq !== requestSeqRef.current
        ) {
          return;
        }
        setPayment(refreshed);
      } catch (refreshErr) {
        if (
          refreshController.signal.aborted ||
          !mountedRef.current ||
          refreshSeq !== requestSeqRef.current
        ) {
          return;
        }
        setRefreshWarning(
          `Refund recorded, but refreshing the latest payment details failed: ${formatPaymentError(refreshErr)}`
        );
      }
    } catch (err) {
      if (!mountedRef.current) {
        return;
      }
      setRefundError(formatPaymentError(err));
    } finally {
      refundInFlightRef.current = false;
      if (mountedRef.current) {
        setRefunding(false);
      }
    }
  };

  const normalizedProvider = payment ? (payment.provider ?? '').trim().toLowerCase() : '';
  const isChapaProvider = normalizedProvider === 'chapa';
  const isTerminalVerifiedStatus = payment
    ? payment.payment_status === 'succeeded' || payment.payment_status === 'refunded'
    : false;
  const canVerifyWithChapa = Boolean(
    payment && isChapaProvider && !isTerminalVerifiedStatus
  );
  const verificationOutcome = verificationResult
    ? getVerificationOutcomeDisplay(verificationResult)
    : null;

  const alreadyRefunded = Boolean(
    payment &&
      (payment.payment_status === 'refunded' ||
        payment.refunded_at ||
        payment.refund_reference)
  );
  const canRecordRefund = Boolean(
    payment &&
      payment.payment_status === 'succeeded' &&
      payment.is_server_verified &&
      payment.order.order_status === 'cancelled' &&
      !alreadyRefunded
  );

  return (
    <AdminShell title="Payment Details">
      <div className="detail-top-nav">
        <nav className="breadcrumb-row" aria-label="Breadcrumb">
          <Link to={backToPaymentsPath} className="breadcrumb-link">
            Payments
          </Link>
          <span aria-hidden="true">/</span>
          <span>{payment ? payment.tx_ref : 'Payment Details'}</span>
        </nav>

        <div className="actions-row">
          <Link to={backToPaymentsPath} className="btn btn--secondary btn--sm">
            Back to Payments
          </Link>
          {isValidPaymentId ? (
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              onClick={() => {
                setRefreshWarning(null);
                setReloadTick((prev) => prev + 1);
              }}
              disabled={loading || verifying}>
              {loading ? 'Refreshing...' : 'Refresh'}
            </button>
          ) : null}
        </div>
      </div>

      {loading ? (
        <section className="state-panel" aria-busy="true" aria-live="polite">
          <div className="spinner spinner--dark" aria-hidden="true" />
          <h2 className="panel-title">Loading Payment Details</h2>
          <p className="section-subtitle">
            Fetching payment transaction details from the ArtisanConnect backend...
          </p>
        </section>
      ) : notFound ? (
        <section className="state-panel" role="alert">
          <h2 className="panel-title">Payment Not Found</h2>
          <p className="section-subtitle">
            {error || 'No payment matched the provided identifier.'}
          </p>
          <Link to={backToPaymentsPath} className="btn btn--primary btn--sm">
            Return to Payments Queue
          </Link>
        </section>
      ) : error || !payment ? (
        <section className="state-panel" role="alert">
          <h2 className="panel-title">Could Not Load Payment Details</h2>
          <div className="banner banner--error">{error || 'Unexpected error.'}</div>
          <div className="actions-row">
            <button
              type="button"
              className="btn btn--primary btn--sm"
              onClick={() => setReloadTick((prev) => prev + 1)}>
              Retry
            </button>
            <Link to={backToPaymentsPath} className="btn btn--secondary btn--sm">
              Back to Payments
            </Link>
          </div>
        </section>
      ) : (
        <>
          <section className="dashboard-hero" aria-labelledby="payment-hero-title">
            <div className="dashboard-hero-top">
              <div>
                <p className="brand-overline">Payment Inspection &amp; Verification</p>
                <h2 id="payment-hero-title" className="dashboard-title">
                  {payment.tx_ref}
                </h2>
              </div>
              <div className="dashboard-hero-actions">
                <PaymentStatusBadge status={payment.payment_status} />
                <span
                  className={`pill ${
                    payment.is_server_verified ? 'pill--forest' : 'pill--neutral'
                  }`}>
                  {payment.is_server_verified ? 'Server Verified' : 'Unverified'}
                </span>
              </div>
            </div>

            <TibebStrip />

            <p className="section-subtitle">
              Payment for order {payment.order.order_reference} ·{' '}
              {formatPriceEtb(payment.amount_etb, payment.currency)} · Created{' '}
              {formatDateTime(payment.created_at)}.
            </p>
          </section>

          <div className="dashboard-grid">
            <section className="panel" aria-labelledby="payment-summary-heading">
              <h2 id="payment-summary-heading" className="panel-title">
                Payment Summary
              </h2>
              <div className="detail-list">
                <div className="detail-row">
                  <span className="detail-label">Payment ID</span>
                  <span className="detail-value">
                    <code className="order-ref-code">{payment.id}</code>
                  </span>
                </div>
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
                  <span className="detail-label">Amount</span>
                  <span className="detail-value">
                    {formatPriceEtb(payment.amount_etb, payment.currency)}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Currency</span>
                  <span className="detail-value">{payment.currency}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Payment Status</span>
                  <span className="detail-value">
                    <PaymentStatusBadge status={payment.payment_status} />
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Server Verified</span>
                  <span className="detail-value">
                    {payment.is_server_verified ? 'Yes' : 'No'}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Verified At</span>
                  <span className="detail-value">
                    {formatDateTime(payment.verified_at)}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Created</span>
                  <span className="detail-value">
                    {formatDateTime(payment.created_at)}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Updated</span>
                  <span className="detail-value">
                    {formatDateTime(payment.updated_at)}
                  </span>
                </div>
              </div>
            </section>

            <div className="order-side-stack">
              <section className="panel" aria-labelledby="payment-customer-heading">
                <h2 id="payment-customer-heading" className="panel-title">
                  Customer Information
                </h2>
                <div className="detail-list">
                  <div className="detail-row">
                    <span className="detail-label">Full Name</span>
                    <span className="detail-value">{payment.customer.full_name}</span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Email</span>
                    <span className="detail-value">{payment.customer.email}</span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Phone Number</span>
                    <span className="detail-value">
                      {payment.customer.phone_number || (
                        <span className="cell-meta">Not provided</span>
                      )}
                    </span>
                  </div>
                </div>
              </section>

              <section className="panel" aria-labelledby="payment-order-heading">
                <h2 id="payment-order-heading" className="panel-title">
                  Related Order
                </h2>
                <div className="detail-list">
                  <div className="detail-row">
                    <span className="detail-label">Order Reference</span>
                    <span className="detail-value">
                      <Link
                        to={`/orders/${payment.order.id}`}
                        className="breadcrumb-link">
                        {payment.order.order_reference}
                      </Link>
                    </span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Order Status</span>
                    <span className="detail-value">{payment.order.order_status}</span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Subtotal</span>
                    <span className="detail-value">
                      {formatPriceEtb(payment.order.subtotal_etb, payment.order.currency)}
                    </span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Delivery Fee</span>
                    <span className="detail-value">
                      {formatPriceEtb(payment.order.delivery_fee_etb, payment.order.currency)}
                    </span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Total</span>
                    <span className="detail-value">
                      <strong>
                        {formatPriceEtb(payment.order.total_etb, payment.order.currency)}
                      </strong>
                    </span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Quantity</span>
                    <span className="detail-value">
                      {payment.order.total_quantity.toLocaleString('en-US')}
                    </span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Placed</span>
                    <span className="detail-value">
                      {formatDateTime(payment.order.placed_at)}
                    </span>
                  </div>
                </div>
              </section>
            </div>
          </div>

          <section className="panel" aria-labelledby="payment-verification-heading">
            <h2 id="payment-verification-heading" className="panel-title">
              Verification Metadata
            </h2>

            {verificationResult && verificationOutcome ? (
              <div
                className={`banner banner--${verificationOutcome.tone} banner--dismissible`}
                role="status"
                aria-live="polite">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <strong>{verificationOutcome.title}</strong>
                  <p style={{ marginTop: 4 }}>{verificationOutcome.description}</p>
                  <div className="detail-list" style={{ marginTop: 12 }}>
                    <div className="detail-row">
                      <span className="detail-label">Outcome</span>
                      <span className="detail-value">
                        <code className="order-ref-code">{verificationResult.outcome}</code>
                      </span>
                    </div>
                    <div className="detail-row">
                      <span className="detail-label">Payment Status</span>
                      <span className="detail-value">
                        <PaymentStatusBadge status={verificationResult.payment_status} />
                      </span>
                    </div>
                    <div className="detail-row">
                      <span className="detail-label">Server Verified</span>
                      <span className="detail-value">
                        {verificationResult.is_server_verified ? 'Yes' : 'No'}
                      </span>
                    </div>
                    {verificationResult.verified_at ? (
                      <div className="detail-row">
                        <span className="detail-label">Verified At</span>
                        <span className="detail-value">
                          {formatDateTime(verificationResult.verified_at)}
                        </span>
                      </div>
                    ) : null}
                    {verificationResult.provider_reference ? (
                      <div className="detail-row">
                        <span className="detail-label">Provider Reference</span>
                        <span className="detail-value">
                          <code className="order-ref-code">
                            {verificationResult.provider_reference}
                          </code>
                        </span>
                      </div>
                    ) : null}
                    <div className="detail-row">
                      <span className="detail-label">Reconciled Amount</span>
                      <span className="detail-value">
                        {formatPriceEtb(
                          verificationResult.amount_etb,
                          verificationResult.currency
                        )}
                      </span>
                    </div>
                    <div className="detail-row">
                      <span className="detail-label">Order Status</span>
                      <span className="detail-value">
                        {verificationResult.order_status}
                      </span>
                    </div>
                    <div className="detail-row">
                      <span className="detail-label">Requires Refund Review</span>
                      <span className="detail-value">
                        {verificationResult.requires_refund_review ? 'Yes' : 'No'}
                      </span>
                    </div>
                    {verificationResult.refund_review_reason ? (
                      <div className="detail-row">
                        <span className="detail-label">Refund Review Reason</span>
                        <span className="detail-value">
                          {verificationResult.refund_review_reason}
                        </span>
                      </div>
                    ) : null}
                  </div>
                </div>
                <button
                  type="button"
                  className="banner-dismiss-btn"
                  aria-label="Dismiss verification result"
                  onClick={() => setVerificationResult(null)}>
                  ×
                </button>
              </div>
            ) : null}

            {refreshWarning ? (
              <div className="banner banner--warning banner--dismissible" role="status">
                <span>{refreshWarning}</span>
                <button
                  type="button"
                  className="banner-dismiss-btn"
                  aria-label="Dismiss refresh warning"
                  onClick={() => setRefreshWarning(null)}>
                  ×
                </button>
              </div>
            ) : null}

            {canVerifyWithChapa ? (
              <div className="moderation-actions-bar">
                <div className="moderation-actions-copy">
                  <strong style={{ fontSize: 14 }}>Verify with Chapa</strong>
                  <p className="section-subtitle">
                    Contacts Chapa server-to-server to check transaction{' '}
                    <code className="order-ref-code">{payment.tx_ref}</code> and
                    reconcile reference, currency, and amount. Does not issue a refund;
                    refund recording is a separate operation.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn--primary btn--sm"
                  onClick={handleOpenVerifyDialog}
                  disabled={verifying || loading}>
                  {verifying ? (
                    <>
                      <span className="spinner spinner--inline" aria-hidden="true" />
                      <span>Verifying...</span>
                    </>
                  ) : (
                    'Verify with Chapa'
                  )}
                </button>
              </div>
            ) : !isChapaProvider ? (
              <div className="banner banner--info" role="note">
                Only Chapa payment attempts support server-to-server verification. This
                payment uses provider <strong>{payment.provider}</strong>.
              </div>
            ) : payment.payment_status === 'refunded' ? (
              <div className="banner banner--info" role="note">
                This payment is already recorded as refunded, so Chapa verification is
                not needed.
              </div>
            ) : (
              <div className="banner banner--info" role="note">
                This Chapa payment is already recorded as succeeded
                {payment.is_server_verified ? ' and server-verified' : ''}, so no new
                verification request is required.
                {payment.requires_refund_review
                  ? ' Refund review is flagged; refund recording is a separate operation.'
                  : ''}
              </div>
            )}

            <div className="detail-list">
              {payment.provider_reference ? (
                <div className="detail-row">
                  <span className="detail-label">Provider Reference</span>
                  <span className="detail-value">
                    <code className="order-ref-code">{payment.provider_reference}</code>
                  </span>
                </div>
              ) : null}
              {payment.failure_reason ? (
                <div className="detail-row">
                  <span className="detail-label">Failure Reason</span>
                  <span className="detail-value" style={{ color: 'var(--error)' }}>
                    {payment.failure_reason}
                  </span>
                </div>
              ) : null}
              <div className="detail-row">
                <span className="detail-label">Requires Refund Review</span>
                <span className="detail-value">
                  {payment.requires_refund_review ? 'Yes' : 'No'}
                </span>
              </div>
              {payment.refund_review_reason ? (
                <div className="detail-row">
                  <span className="detail-label">Refund Review Reason</span>
                  <span className="detail-value">{payment.refund_review_reason}</span>
                </div>
              ) : null}
              {payment.refund_review_flagged_at ? (
                <div className="detail-row">
                  <span className="detail-label">Refund Review Flagged At</span>
                  <span className="detail-value">
                    {formatDateTime(payment.refund_review_flagged_at)}
                  </span>
                </div>
              ) : null}
              {!payment.provider_reference &&
              !payment.failure_reason &&
              !payment.requires_refund_review &&
              !payment.refund_review_reason &&
              !payment.refund_review_flagged_at ? (
                <p className="section-subtitle">
                  No additional verification metadata is available.
                </p>
              ) : null}
            </div>
          </section>

          <section className="panel" aria-labelledby="payment-refund-heading">
            <h2 id="payment-refund-heading" className="panel-title">
              Refund Audit
            </h2>

            {refundHistoryId ? (
              <div className="banner banner--success" role="status" aria-live="polite">
                Refund recorded successfully. Refund history ID:{' '}
                <code className="order-ref-code">{refundHistoryId}</code>
              </div>
            ) : null}

            {canRecordRefund ? (
              <div className="moderation-actions-bar">
                <div className="moderation-actions-copy">
                  <strong style={{ fontSize: 14 }}>Record External Refund</strong>
                  <p className="section-subtitle">
                    Records a refund that has already been processed externally for
                    payment <code className="order-ref-code">{payment.tx_ref}</code>.
                    This does not send money or initiate a refund through Chapa.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn--primary btn--sm"
                  onClick={handleOpenRefundDialog}
                  disabled={refunding || loading}>
                  {refunding ? (
                    <>
                      <span className="spinner spinner--inline" aria-hidden="true" />
                      <span>Recording...</span>
                    </>
                  ) : (
                    'Record Refund'
                  )}
                </button>
              </div>
            ) : alreadyRefunded ? (
              <div className="banner banner--info" role="note">
                This payment is already recorded as refunded, so no further refund
                recording is available.
              </div>
            ) : payment.payment_status !== 'succeeded' ? (
              <div className="banner banner--info" role="note">
                Refund recording is available only for payments with status
                succeeded.
              </div>
            ) : !payment.is_server_verified ? (
              <div className="banner banner--info" role="note">
                Refund recording requires a server-verified payment.
              </div>
            ) : payment.order.order_status !== 'cancelled' ? (
              <div className="banner banner--info" role="note">
                Refund recording is available only when the related order is
                cancelled.
              </div>
            ) : null}

            <div className="detail-list">
              <div className="detail-row">
                <span className="detail-label">Refunded At</span>
                <span className="detail-value">{formatDateTime(payment.refunded_at)}</span>
              </div>
              {payment.refunded_by ? (
                <div className="detail-row">
                  <span className="detail-label">Refunded By</span>
                  <span className="detail-value">
                    <code className="order-ref-code">{payment.refunded_by}</code>
                  </span>
                </div>
              ) : null}
              {payment.refund_reference ? (
                <div className="detail-row">
                  <span className="detail-label">Refund Reference</span>
                  <span className="detail-value">
                    <code className="order-ref-code">{payment.refund_reference}</code>
                  </span>
                </div>
              ) : null}
              {payment.refund_notes ? (
                <div className="detail-row">
                  <span className="detail-label">Refund Notes</span>
                  <span className="detail-value">{payment.refund_notes}</span>
                </div>
              ) : null}
              {refundHistoryId ? (
                <div className="detail-row">
                  <span className="detail-label">Refund History ID</span>
                  <span className="detail-value">
                    <code className="order-ref-code">{refundHistoryId}</code>
                  </span>
                </div>
              ) : null}
              {!payment.refunded_at &&
              !payment.refunded_by &&
              !payment.refund_reference &&
              !payment.refund_notes ? (
                <p className="section-subtitle">
                  No refund has been recorded for this payment.
                </p>
              ) : null}
            </div>
          </section>
          <PaymentVerificationDialog
            open={verifyDialogOpen}
            payment={payment}
            submitting={verifying}
            apiError={verifyError}
            apiErrorHint={verifyErrorHint}
            onCancel={handleCancelVerifyDialog}
            onConfirm={() => {
              void handleConfirmVerify();
            }}
          />
          <PaymentRefundDialog
            open={refundDialogOpen}
            payment={payment}
            submitting={refunding}
            apiError={refundError}
            onCancel={handleCancelRefundDialog}
            onConfirm={(input) => {
              void handleConfirmRefund(input);
            }}
          />
        </>
      )}
    </AdminShell>
  );
}
