import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';

import { AdminShell } from '../components/AdminShell';
import { DeliveryStatusBadge } from '../components/DeliveryStatusBadge';
import { OrderStatusBadge } from '../components/OrderStatusBadge';
import { PaymentStatusBadge } from '../components/PaymentStatusBadge';
import { TibebStrip } from '../components/TibebStrip';
import { ApiError } from '../lib/api';
import {
  assignAdminDelivery,
  cancelAdminDelivery,
  completeAdminDelivery,
  formatDeliveryError,
  recordAdminDeliveryEvent,
  reopenAdminDelivery,
} from '../services/deliveriesApi';
import {
  cancelAdminOrder,
  formatOrderError,
  getAdminOrderById,
  transitionAdminOrderStatus,
} from '../services/ordersApi';
import { AdminOrderDetails, DeliveryEventStatus } from '../types/order';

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

function formatVariations(snapshot: Record<string, unknown> | null | undefined): string[] {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    return [];
  }
  return Object.entries(snapshot)
    .filter(([, val]) => val !== null && val !== undefined && String(val).trim() !== '')
    .map(([key, val]) => `${key}: ${String(val)}`);
}

export function OrderDetailPage() {
  const { orderId } = useParams<{ orderId: string }>();
  const location = useLocation();

  const normalizedOrderId = (orderId ?? '').trim();
  const isValidOrderId = UUID_REGEX.test(normalizedOrderId);

  const rawReturnSearch = (location.state as { returnSearch?: unknown } | null)
    ?.returnSearch;
  const safeReturnSearch =
    typeof rawReturnSearch === 'string' && rawReturnSearch.startsWith('?')
      ? rawReturnSearch
      : '';
  const backToQueuePath = `/orders${safeReturnSearch}`;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [details, setDetails] = useState<AdminOrderDetails | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [actionDialog, setActionDialog] = useState<
    'process' | 'ship' | 'deliver' | 'cancel' | null
  >(null);
  const [actionNotes, setActionNotes] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [actionSubmitting, setActionSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [deliveryDialogOpen, setDeliveryDialogOpen] = useState(false);
  const [deliveryPartner, setDeliveryPartner] = useState('');
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [deliverySubmitting, setDeliverySubmitting] = useState(false);
  const [deliveryError, setDeliveryError] = useState<string | null>(null);
  const [deliveryIdempotencyKey, setDeliveryIdempotencyKey] = useState<string | null>(null);
  const [eventDialogOpen, setEventDialogOpen] = useState(false);
  const [eventStatus, setEventStatus] = useState<DeliveryEventStatus>('picked_up');
  const [eventLocation, setEventLocation] = useState('');
  const [eventDescription, setEventDescription] = useState('');
  const [eventSubmitting, setEventSubmitting] = useState(false);
  const [eventError, setEventError] = useState<string | null>(null);
  const [eventIdempotencyKey, setEventIdempotencyKey] = useState<string | null>(null);
  const [deliveryActionDialog, setDeliveryActionDialog] = useState<
    'complete' | 'cancel' | 'reopen' | null
  >(null);
  const [deliveryActionReason, setDeliveryActionReason] = useState('');
  const [deliveryActionNotes, setDeliveryActionNotes] = useState('');
  const [deliveryActionSubmitting, setDeliveryActionSubmitting] = useState(false);
  const [deliveryActionError, setDeliveryActionError] = useState<string | null>(null);
  const [deliveryActionIdempotencyKey, setDeliveryActionIdempotencyKey] =
    useState<string | null>(null);

  const mountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const loadOrderDetails = useCallback(async () => {
    if (!isValidOrderId) {
      if (mountedRef.current) {
        setDetails(null);
        setNotFound(true);
        setError('Invalid order identifier.');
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
      const result = await getAdminOrderById(normalizedOrderId, controller.signal);
      if (!mountedRef.current || seq !== requestSeqRef.current) {
        return;
      }
      setDetails(result);
    } catch (err) {
      if (
        controller.signal.aborted ||
        !mountedRef.current ||
        seq !== requestSeqRef.current
      ) {
        return;
      }
      setDetails(null);
      if (err instanceof ApiError && err.status === 404) {
        setNotFound(true);
        setError('This order was not found.');
      } else {
        setError(formatOrderError(err));
      }
    } finally {
      if (mountedRef.current && seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [isValidOrderId, normalizedOrderId]);

  useEffect(() => {
    mountedRef.current = true;
    void loadOrderDetails();

    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, [loadOrderDetails, reloadTick]);

  useEffect(() => {
    if (!actionDialog) return;
    setActionNotes('');
    setCancelReason('');
    setActionError(null);
  }, [actionDialog]);

  useEffect(() => {
    if (!deliveryDialogOpen) return;
    setDeliveryPartner(details?.delivery?.delivery_partner ?? '');
    setDeliveryNotes(details?.delivery?.notes ?? '');
    setDeliveryError(null);
    setDeliveryIdempotencyKey(
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : null
    );
  }, [deliveryDialogOpen, details]);

  useEffect(() => {
    if (!eventDialogOpen) return;
    const allowed = allowedTrackingEventStatuses(details?.delivery?.delivery_status ?? '');
    setEventStatus(allowed[0] ?? 'picked_up');
    setEventLocation('');
    setEventDescription('');
    setEventError(null);
    setEventIdempotencyKey(
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : null
    );
  }, [eventDialogOpen, details]);


  useEffect(() => {
    if (!deliveryActionDialog) return;
    setDeliveryActionReason('');
    setDeliveryActionNotes('');
    setDeliveryActionError(null);
    setDeliveryActionIdempotencyKey(
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : null
    );
  }, [deliveryActionDialog]);


  const order = details?.order ?? null;
  const items = details?.items ?? [];
  const address = details?.address ?? null;
  const payments = details?.payments ?? [];
  const delivery = details?.delivery ?? null;
  const trackingEvents = details?.tracking_events ?? [];
  const sortedTrackingEvents = [...trackingEvents].sort((a, b) => {
    const timeDiff =
      new Date(a.occurred_at).getTime() - new Date(b.occurred_at).getTime();
    if (timeDiff !== 0) return timeDiff;
    return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
  });
  const statusHistory = [...(details?.status_history ?? [])].sort((a, b) => {
    const ta = new Date(a.created_at).getTime();
    const tb = new Date(b.created_at).getTime();
    if (Number.isNaN(ta) || Number.isNaN(tb)) return 0;
    if (ta !== tb) return ta - tb;
    return String(a.id).localeCompare(String(b.id));
  });

  const hasVerifiedSucceededPayment = payments.some(
    (payment) => payment.is_server_verified && payment.payment_status === 'succeeded'
  );
  const canProcess =
    !!order && order.order_status === 'confirmed' && hasVerifiedSucceededPayment;
  const canShip =
    !!order && order.order_status === 'processing' && hasVerifiedSucceededPayment;
  const canDeliver =
    !!order &&
    order.order_status === 'shipped' &&
    hasVerifiedSucceededPayment &&
    !delivery;
  const canCancel =
    !!order && ['pending', 'confirmed', 'processing'].includes(String(order.order_status));
  const hasAnyOrderAction = canProcess || canShip || canDeliver || canCancel;
  const canAssignDelivery =
    !!order &&
    ['confirmed', 'processing', 'shipped'].includes(String(order.order_status)) &&
    hasVerifiedSucceededPayment &&
    (!delivery ||
      (delivery.delivery_status !== 'delivered' &&
        delivery.delivery_status !== 'cancelled'));
  const isReassignment = !!delivery;
  const canRecordTrackingEvent =
    !!delivery &&
    !['delivered', 'cancelled'].includes(String(delivery.delivery_status)) &&
    !!order &&
    !['cancelled', 'delivered'].includes(String(order.order_status));
  const allowedTrackingEvents = delivery
    ? allowedTrackingEventStatuses(String(delivery.delivery_status))
    : [];
  const canCompleteDelivery =
    !!delivery &&
    !['delivered', 'cancelled'].includes(String(delivery.delivery_status)) &&
    !!order &&
    order.order_status === 'shipped';
  const canCancelDelivery =
    !!delivery &&
    !['delivered', 'cancelled'].includes(String(delivery.delivery_status)) &&
    !!order &&
    !['delivered', 'cancelled'].includes(String(order.order_status));
  const canReopenDelivery =
    !!delivery &&
    String(delivery.delivery_status) === 'cancelled' &&
    !!order &&
    !['delivered', 'cancelled'].includes(String(order.order_status));

  async function handleOrderActionSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!order || !actionDialog || actionSubmitting) return;

    if (actionDialog === 'cancel') {
      const reason = cancelReason.trim();
      if (reason.length < 3) {
        setActionError('Cancellation reason must be at least 3 characters.');
        return;
      }
    }

    setActionSubmitting(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      if (actionDialog === 'cancel') {
        await cancelAdminOrder(normalizedOrderId, {
          reason: cancelReason.trim(),
          notes: actionNotes.trim() ? actionNotes.trim() : null,
        });
      } else {
        const targetStatus =
          actionDialog === 'process'
            ? 'processing'
            : actionDialog === 'ship'
              ? 'shipped'
              : 'delivered';
        await transitionAdminOrderStatus(normalizedOrderId, {
          target_status: targetStatus,
          notes: actionNotes.trim() ? actionNotes.trim() : null,
        });
      }
      const successMessage =
        actionDialog === 'process'
          ? 'Order moved to Processing.'
          : actionDialog === 'ship'
            ? 'Order marked as Shipped.'
            : actionDialog === 'deliver'
              ? 'Order marked as Delivered.'
              : 'Order cancelled. Stock restored and refund review flagged if paid.';
      setActionDialog(null);
      setActionSuccess(successMessage);
      setReloadTick((prev) => prev + 1);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setNotFound(true);
        setError('This order was not found.');
        setActionDialog(null);
      } else {
        setActionError(formatOrderError(err));
      }
      if (err instanceof ApiError && err.status === 409) {
        setReloadTick((prev) => prev + 1);
      }
    } finally {
      setActionSubmitting(false);
    }
  }

  async function handleDeliveryAssignSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!order || deliverySubmitting) return;

    const partner = deliveryPartner.trim();
    const notes = deliveryNotes.trim();
    if (partner.length > 200) {
      setDeliveryError('Delivery partner cannot exceed 200 characters.');
      return;
    }
    if (notes.length > 500) {
      setDeliveryError('Assignment notes cannot exceed 500 characters.');
      return;
    }

    setDeliverySubmitting(true);
    setDeliveryError(null);
    setActionSuccess(null);
    try {
      await assignAdminDelivery(normalizedOrderId, {
        delivery_partner: partner ? partner : null,
        assignment_notes: notes ? notes : null,
        ...(deliveryIdempotencyKey ? { idempotency_key: deliveryIdempotencyKey } : {}),
      });
      setDeliveryDialogOpen(false);
      setActionSuccess(
        isReassignment ? 'Delivery reassigned.' : 'Delivery assigned.'
      );
      setReloadTick((prev) => prev + 1);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setNotFound(true);
        setError('This order was not found.');
        setDeliveryDialogOpen(false);
      } else {
        setDeliveryError(formatDeliveryError(err));
      }
      if (err instanceof ApiError && err.status === 409) {
        setReloadTick((prev) => prev + 1);
      }
    } finally {
      setDeliverySubmitting(false);
    }
  }

  function allowedTrackingEventStatuses(status: string): DeliveryEventStatus[] {
    switch (status) {
      case 'pending_assignment':
        return ['assigned'];
      case 'assigned':
        return ['picked_up', 'failed_attempt'];
      case 'picked_up':
        return ['in_transit', 'failed_attempt'];
      case 'in_transit':
        return ['out_for_delivery', 'failed_attempt'];
      case 'out_for_delivery':
        return ['failed_attempt'];
      case 'failed_attempt':
        return ['picked_up', 'in_transit', 'out_for_delivery'];
      default:
        return [];
    }
  }

  async function handleTrackingEventSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!delivery || eventSubmitting) return;

    const location = eventLocation.trim();
    const description = eventDescription.trim();
    if (location.length > 255) {
      setEventError('Location cannot exceed 255 characters.');
      return;
    }
    if (description.length > 500) {
      setEventError('Description cannot exceed 500 characters.');
      return;
    }

    setEventSubmitting(true);
    setEventError(null);
    setActionSuccess(null);
    try {
      await recordAdminDeliveryEvent(delivery.id, {
        event_status: eventStatus,
        location: location ? location : null,
        description: description ? description : null,
        ...(eventIdempotencyKey ? { idempotency_key: eventIdempotencyKey } : {}),
      });
      setEventDialogOpen(false);
      setActionSuccess('Tracking event recorded.');
      setReloadTick((prev) => prev + 1);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setNotFound(true);
        setError('This order was not found.');
        setEventDialogOpen(false);
      } else {
        setEventError(formatDeliveryError(err));
      }
      if (err instanceof ApiError && err.status === 409) {
        setReloadTick((prev) => prev + 1);
      }
    } finally {
      setEventSubmitting(false);
    }
  }

  async function handleDeliveryActionSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!delivery || !deliveryActionDialog || deliveryActionSubmitting) return;

    const reason = deliveryActionReason.trim();
    const notes = deliveryActionNotes.trim();

    if (
      (deliveryActionDialog === 'cancel' || deliveryActionDialog === 'reopen') &&
      reason.length < 3
    ) {
      setDeliveryActionError('A reason of at least 3 characters is required.');
      return;
    }
    if (reason.length > 500) {
      setDeliveryActionError('Reason cannot exceed 500 characters.');
      return;
    }
    if (notes.length > 500) {
      setDeliveryActionError('Notes cannot exceed 500 characters.');
      return;
    }

    setDeliveryActionSubmitting(true);
    setDeliveryActionError(null);
    setActionSuccess(null);
    try {
      if (deliveryActionDialog === 'complete') {
        await completeAdminDelivery(delivery.id, {
          notes: notes ? notes : null,
          ...(deliveryActionIdempotencyKey
            ? { idempotency_key: deliveryActionIdempotencyKey }
            : {}),
        });
        setActionSuccess('Delivery completed. Order marked as delivered.');
      } else if (deliveryActionDialog === 'cancel') {
        await cancelAdminDelivery(delivery.id, {
          reason,
          notes: notes ? notes : null,
        });
        setActionSuccess('Delivery cancelled.');
      } else {
        await reopenAdminDelivery(delivery.id, {
          reason,
          notes: notes ? notes : null,
        });
        setActionSuccess('Delivery reopened.');
      }
      setDeliveryActionDialog(null);
      setReloadTick((prev) => prev + 1);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setNotFound(true);
        setError('This order was not found.');
        setDeliveryActionDialog(null);
      } else {
        setDeliveryActionError(formatDeliveryError(err));
      }
      if (err instanceof ApiError && err.status === 409) {
        setReloadTick((prev) => prev + 1);
      }
    } finally {
      setDeliveryActionSubmitting(false);
    }
  }

  function formatActionType(value: string): string {
    const normalized = value.trim().replace(/_/g, ' ');
    if (!normalized) return 'Unknown';
    return normalized.replace(/\b\w/g, (char) => char.toUpperCase());
  }
  return (
    <AdminShell title="Order Details">
      <div className="detail-top-nav">
        <nav className="breadcrumb-row" aria-label="Breadcrumb">
          <Link to={backToQueuePath} className="breadcrumb-link">
            Orders
          </Link>
          <span aria-hidden="true">/</span>
          <span>{order ? order.order_reference : 'Order Details'}</span>
        </nav>

        <div className="actions-row">
          <Link to={backToQueuePath} className="btn btn--secondary btn--sm">
            Back to Orders
          </Link>
          {isValidOrderId ? (
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              onClick={() => setReloadTick((prev) => prev + 1)}
              disabled={loading}>
              {loading ? 'Refreshing...' : 'Refresh'}
            </button>
          ) : null}
        </div>
      </div>

      {loading ? (
        <section className="state-panel" aria-busy="true" aria-live="polite">
          <div className="spinner spinner--dark" aria-hidden="true" />
          <h2 className="panel-title">Loading Order Details</h2>
          <p className="section-subtitle">
            Fetching order summary, item snapshots, payments, and delivery history...
          </p>
        </section>
      ) : notFound ? (
        <section className="state-panel" role="alert">
          <h2 className="panel-title">Order Not Found</h2>
          <p className="section-subtitle">
            {error || 'No order matched the provided identifier.'}
          </p>
          <Link to={backToQueuePath} className="btn btn--primary btn--sm">
            Return to Orders Queue
          </Link>
        </section>
      ) : error || !order ? (
        <section className="state-panel" role="alert">
          <h2 className="panel-title">Could Not Load Order Details</h2>
          <div className="banner banner--error">{error || 'Unexpected error.'}</div>
          <div className="actions-row">
            <button
              type="button"
              className="btn btn--primary btn--sm"
              onClick={() => setReloadTick((prev) => prev + 1)}>
              Retry
            </button>
            <Link to={backToQueuePath} className="btn btn--secondary btn--sm">
              Back to Orders
            </Link>
          </div>
        </section>
      ) : (
        <>
          <section className="dashboard-hero" aria-labelledby="order-hero-title">
            <div className="dashboard-hero-top">
              <div>
                <p className="brand-overline">Read-Only Order Inspection</p>
                <h2 id="order-hero-title" className="dashboard-title">
                  {order.order_reference}
                </h2>
              </div>
              <div className="dashboard-hero-actions">
                <OrderStatusBadge status={order.order_status} />
                {delivery ? (
                  <DeliveryStatusBadge status={delivery.delivery_status} />
                ) : null}
              </div>
            </div>

            <TibebStrip />

            <p className="section-subtitle">
              Placed on {formatDateTime(order.placed_at)} ·{' '}
              {formatPriceEtb(order.total_etb, order.currency)} ({order.total_quantity}{' '}
              {order.total_quantity === 1 ? 'item' : 'items'}). Order status, payment
              verification, and delivery updates are read-only in Phase 7B.
            </p>
          </section>

          {actionSuccess ? (
            <div className="banner banner--success" role="status">
              {actionSuccess}{' '}
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                onClick={() => setActionSuccess(null)}
                style={{ marginLeft: 8 }}>
                Dismiss
              </button>
            </div>
          ) : null}

          {order.order_status === 'cancelled' ||
          order.cancellation_reason ||
          order.cancelled_at ? (
            <section className="cancellation-callout" role="note">
              <h3 className="panel-title">Cancellation Details</h3>
              <div className="detail-list">
                <div className="detail-row">
                  <span className="detail-label">Cancelled At</span>
                  <span className="detail-value">
                    {formatDateTime(order.cancelled_at)}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Reason</span>
                  <span className="detail-value">
                    {order.cancellation_reason || 'No cancellation reason recorded.'}
                  </span>
                </div>
              </div>
            </section>
          ) : null}

          <div className="dashboard-grid">
            <section className="panel" aria-labelledby="order-summary-heading">
              <h2 id="order-summary-heading" className="panel-title">
                Order Summary
              </h2>
              <div className="detail-list">
                <div className="detail-row">
                  <span className="detail-label">Order Reference</span>
                  <span className="detail-value">
                    <code className="order-ref-code">{order.order_reference}</code>
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Order Status</span>
                  <span className="detail-value">
                    <OrderStatusBadge status={order.order_status} />
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Placed Date</span>
                  <span className="detail-value">{formatDateTime(order.placed_at)}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Subtotal</span>
                  <span className="detail-value">
                    {formatPriceEtb(order.subtotal_etb, order.currency)}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Delivery Fee</span>
                  <span className="detail-value">
                    {formatPriceEtb(order.delivery_fee_etb, order.currency)}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Total Amount</span>
                  <span className="detail-value">
                    <strong>{formatPriceEtb(order.total_etb, order.currency)}</strong>
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Total Quantity</span>
                  <span className="detail-value">
                    {order.total_quantity.toLocaleString('en-US')}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Currency</span>
                  <span className="detail-value">{order.currency}</span>
                </div>
              </div>
            </section>

            <div className="order-side-stack">
              <section className="panel" aria-labelledby="order-customer-heading">
                <h2 id="order-customer-heading" className="panel-title">
                  Customer Information
                </h2>
                <div className="detail-list">
                  <div className="detail-row">
                    <span className="detail-label">Full Name</span>
                    <span className="detail-value">{order.customer.full_name}</span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Email</span>
                    <span className="detail-value">{order.customer.email}</span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Phone Number</span>
                    <span className="detail-value">
                      {order.customer.phone_number || (
                        <span className="cell-meta">Not provided</span>
                      )}
                    </span>
                  </div>
                </div>
              </section>

              <section className="panel" aria-labelledby="order-address-heading">
                <h2 id="order-address-heading" className="panel-title">
                  Delivery Address Snapshot
                </h2>
                {address ? (
                  <div className="detail-list">
                    <div className="detail-row">
                      <span className="detail-label">Recipient</span>
                      <span className="detail-value">{address.recipient_name}</span>
                    </div>
                    <div className="detail-row">
                      <span className="detail-label">Phone Number</span>
                      <span className="detail-value">{address.phone_number}</span>
                    </div>
                    <div className="detail-row">
                      <span className="detail-label">Region / City</span>
                      <span className="detail-value">
                        {address.region}, {address.city}
                      </span>
                    </div>
                    <div className="detail-row">
                      <span className="detail-label">Street Address</span>
                      <span className="detail-value">{address.street_address}</span>
                    </div>
                    {address.delivery_instructions ? (
                      <div className="detail-row">
                        <span className="detail-label">Instructions</span>
                        <span className="detail-value">
                          {address.delivery_instructions}
                        </span>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <p className="section-subtitle">
                    No delivery address snapshot was recorded for this order.
                  </p>
                )}
              </section>
            </div>
          </div>

          <section className="panel" aria-labelledby="order-items-heading">
            <div className="section-header-row" style={{ marginBottom: 14 }}>
              <div>
                <h2 id="order-items-heading" className="panel-title">
                  Order Items (Historical Snapshots)
                </h2>
                <p className="section-subtitle">
                  Product names, artisan names, variants, and prices preserved as
                  purchased.
                </p>
              </div>
              <span className="pill pill--neutral">
                {items.length} {items.length === 1 ? 'line item' : 'line items'}
              </span>
            </div>

            {items.length === 0 ? (
              <p className="section-subtitle">No order items recorded.</p>
            ) : (
              <div className="order-items-list">
                {items.map((item) => {
                  const variations = formatVariations(item.selected_variations_snapshot);
                  return (
                    <article key={item.id} className="order-item-card">
                      <div className="order-item-header">
                        <div>
                          <h3 className="order-item-title">
                            {item.product_name_snapshot}
                          </h3>
                          <p className="cell-secondary">
                            Artisan: {item.artisan_name_snapshot} · Variant:{' '}
                            {item.variant_title_snapshot}
                          </p>
                        </div>
                        <div className="order-item-total">
                          {formatPriceEtb(item.line_total_etb, order.currency)}
                        </div>
                      </div>

                      {variations.length > 0 ? (
                        <div className="orders-variation-chips">
                          {variations.map((entry) => (
                            <span key={entry} className="pill pill--neutral">
                              {entry}
                            </span>
                          ))}
                        </div>
                      ) : null}

                      <div className="order-item-metrics">
                        <span>
                          Qty: <strong>{item.quantity.toLocaleString('en-US')}</strong>
                        </span>
                        <span>
                          Unit Price:{' '}
                          <strong>
                            {formatPriceEtb(item.unit_price_etb, order.currency)}
                          </strong>
                        </span>
                        <span>
                          Line Total:{' '}
                          <strong>
                            {formatPriceEtb(item.line_total_etb, order.currency)}
                          </strong>
                        </span>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <section className="panel" aria-labelledby="order-payments-heading">
            <div className="section-header-row" style={{ marginBottom: 14 }}>
              <div>
                <h2 id="order-payments-heading" className="panel-title">
                  Payment Attempts
                </h2>
                <p className="section-subtitle">
                  Allowlisted payment attempt history. Raw verification payloads and
                  gateway secrets are never exposed.
                </p>
              </div>
              <span className="pill pill--neutral">
                {payments.length} {payments.length === 1 ? 'attempt' : 'attempts'}
              </span>
            </div>

            {payments.length === 0 ? (
              <p className="section-subtitle">
                No payment attempts have been recorded for this order yet.
              </p>
            ) : (
              <div className="payments-grid">
                {payments.map((payment) => (
                  <article key={payment.id} className="payment-card">
                    <div className="review-item-header">
                      <div>
                        <code className="order-ref-code">{payment.tx_ref}</code>
                        <div className="cell-secondary" style={{ marginTop: 4 }}>
                          Provider: {payment.provider}
                        </div>
                      </div>
                      <div className="actions-row">
                        <PaymentStatusBadge status={payment.payment_status} />
                        <span
                          className={`pill ${
                            payment.is_server_verified ? 'pill--forest' : 'pill--neutral'
                          }`}>
                          {payment.is_server_verified ? 'Server Verified' : 'Unverified'}
                        </span>
                      </div>
                    </div>

                    <div className="detail-list">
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
                      {payment.provider_reference ? (
                        <div className="detail-row">
                          <span className="detail-label">Provider Reference</span>
                          <span className="detail-value">
                            <code className="order-ref-code">
                              {payment.provider_reference}
                            </code>
                          </span>
                        </div>
                      ) : null}
                      {payment.verified_at ? (
                        <div className="detail-row">
                          <span className="detail-label">Verified At</span>
                          <span className="detail-value">
                            {formatDateTime(payment.verified_at)}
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
                        <span className="detail-label">Created</span>
                        <span className="detail-value">
                          {formatDateTime(payment.created_at)}
                        </span>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="panel" aria-labelledby="order-delivery-heading">
            <div className="section-header-row" style={{ marginBottom: 14 }}>
              <div>
                <h2 id="order-delivery-heading" className="panel-title">
                  Delivery &amp; Tracking Timeline
                </h2>
                <p className="section-subtitle">
                  Shipment assignment details and chronological tracking events.
                </p>
              </div>
              {delivery ? <DeliveryStatusBadge status={delivery.delivery_status} /> : null}
            </div>

            {!delivery ? (
              <div className="empty-delivery-box">
                <p className="section-subtitle">
                  No delivery record has been created for this order yet.
                </p>
              </div>
            ) : (
              <div className="delivery-section-stack">
                <div className="detail-list">
                  <div className="detail-row">
                    <span className="detail-label">Delivery Partner</span>
                    <span className="detail-value">
                      {delivery.delivery_partner || (
                        <span className="cell-meta">Unassigned</span>
                      )}
                    </span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Tracking Number</span>
                    <span className="detail-value">
                      {delivery.tracking_number ? (
                        <code className="order-ref-code">{delivery.tracking_number}</code>
                      ) : (
                        <span className="cell-meta">Not issued</span>
                      )}
                    </span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Delivery Status</span>
                    <span className="detail-value">
                      <DeliveryStatusBadge status={delivery.delivery_status} />
                    </span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Estimated Fee</span>
                    <span className="detail-value">
                      {delivery.estimated_fee_etb !== null
                        ? formatPriceEtb(delivery.estimated_fee_etb, order.currency)
                        : '—'}
                    </span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Dispatched At</span>
                    <span className="detail-value">
                      {formatDateTime(delivery.dispatched_at)}
                    </span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Delivered At</span>
                    <span className="detail-value">
                      {formatDateTime(delivery.delivered_at)}
                    </span>
                  </div>
                  {delivery.notes ? (
                    <div className="detail-row">
                      <span className="detail-label">Delivery Notes</span>
                      <span className="detail-value">{delivery.notes}</span>
                    </div>
                  ) : null}
                </div>

                <div className="actions-row" style={{ marginBottom: 12 }}>
                  {canCompleteDelivery ? (
                    <button
                      type="button"
                      className="btn btn--primary btn--sm"
                      onClick={() => setDeliveryActionDialog('complete')}
                      disabled={deliveryActionSubmitting}>
                      Complete Delivery
                    </button>
                  ) : null}
                  {canCancelDelivery ? (
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      onClick={() => setDeliveryActionDialog('cancel')}
                      disabled={deliveryActionSubmitting}>
                      Cancel Delivery
                    </button>
                  ) : null}
                  {canReopenDelivery ? (
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      onClick={() => setDeliveryActionDialog('reopen')}
                      disabled={deliveryActionSubmitting}>
                      Reopen Delivery
                    </button>
                  ) : null}
                </div>

                <div>
                  <div className="section-header-row" style={{ marginBottom: 8 }}>
                    <h3 className="tracking-heading">Tracking Events</h3>
                    {canRecordTrackingEvent && allowedTrackingEvents.length > 0 ? (
                      <button
                        type="button"
                        className="btn btn--primary btn--sm"
                        onClick={() => setEventDialogOpen(true)}
                        disabled={eventSubmitting}>
                        Add Tracking Event
                      </button>
                    ) : null}
                  </div>
                  {sortedTrackingEvents.length === 0 ? (
                    <p className="section-subtitle">
                      No tracking events have been logged for this shipment yet.
                    </p>
                  ) : (
                    <ol className="tracking-timeline">
                      {sortedTrackingEvents.map((event) => (
                        <li key={event.id} className="tracking-event-item">
                          <div className="review-item-header">
                            <div className="actions-row">
                              <DeliveryStatusBadge status={event.event_status} />
                              {event.location ? (
                                <span className="cell-primary">{event.location}</span>
                              ) : null}
                            </div>
                            <span className="review-meta-line">
                              {formatDateTime(event.occurred_at)}
                            </span>
                          </div>
                          <p className="review-notes-text">{event.description}</p>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </div>
            )}
          </section>

          {hasAnyOrderAction ? (
            <section className="panel" aria-labelledby="order-actions-heading">
              <div className="section-header-row" style={{ marginBottom: 14 }}>
                <div>
                  <h2 id="order-actions-heading" className="panel-title">
                    Order Actions
                  </h2>
                  <p className="section-subtitle">
                    Fulfillment and cancellation actions. The backend remains
                    authoritative for eligibility and state changes.
                  </p>
                </div>
              </div>

              <div className="actions-row">
                {canProcess ? (
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    onClick={() => setActionDialog('process')}
                    disabled={actionSubmitting}>
                    Process Order
                  </button>
                ) : null}
                {canShip ? (
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    onClick={() => setActionDialog('ship')}
                    disabled={actionSubmitting}>
                    Mark as Shipped
                  </button>
                ) : null}
                {canDeliver ? (
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    onClick={() => setActionDialog('deliver')}
                    disabled={actionSubmitting}>
                    Mark as Delivered
                  </button>
                ) : null}
                {canCancel ? (
                  <button
                    type="button"
                    className="btn btn--danger btn--sm"
                    onClick={() => setActionDialog('cancel')}
                    disabled={actionSubmitting}>
                    Cancel Order
                  </button>
                ) : null}
              </div>

              {delivery ? (
                <p className="section-subtitle" style={{ marginTop: 12 }}>
                  A delivery record exists for this order. Order delivery status is
                  managed through the delivery workflow.
                </p>
              ) : null}
            </section>
          ) : null}

          <section className="panel" aria-labelledby="delivery-assignment-heading">
            <div className="section-header-row" style={{ marginBottom: 14 }}>
              <div>
                <h2 id="delivery-assignment-heading" className="panel-title">
                  Delivery Assignment
                </h2>
                <p className="section-subtitle">
                  Assign or reassign a delivery partner for this order.
                </p>
              </div>
              {delivery ? <DeliveryStatusBadge status={delivery.delivery_status} /> : null}
            </div>

            {!delivery ? (
              <p className="section-subtitle">
                No delivery record exists for this order yet.
              </p>
            ) : (
              <div className="detail-list">
                <div className="detail-row">
                  <span className="detail-label">Delivery Partner</span>
                  <span className="detail-value">
                    {delivery.delivery_partner || (
                      <span className="cell-meta">Unassigned</span>
                    )}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Delivery Status</span>
                  <span className="detail-value">
                    <DeliveryStatusBadge status={delivery.delivery_status} />
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Last Updated</span>
                  <span className="detail-value">
                    {formatDateTime(delivery.updated_at)}
                  </span>
                </div>
                {delivery.notes ? (
                  <div className="detail-row">
                    <span className="detail-label">Delivery Notes</span>
                    <span className="detail-value">{delivery.notes}</span>
                  </div>
                ) : null}
              </div>
            )}

            {canAssignDelivery ? (
              <div className="actions-row" style={{ marginTop: 14 }}>
                <button
                  type="button"
                  className="btn btn--primary btn--sm"
                  onClick={() => setDeliveryDialogOpen(true)}
                  disabled={deliverySubmitting}>
                  {isReassignment ? 'Reassign Delivery' : 'Assign Delivery'}
                </button>
              </div>
            ) : (
              <p className="section-subtitle" style={{ marginTop: 12 }}>
                Delivery assignment is not available for this order state.
              </p>
            )}
          </section>

          <section className="panel" aria-labelledby="order-status-history-heading">
            <div className="section-header-row" style={{ marginBottom: 14 }}>
              <div>
                <h2 id="order-status-history-heading" className="panel-title">
                  Order Status History
                </h2>
                <p className="section-subtitle">
                  Chronological record of status changes, including the admin who
                  performed each action.
                </p>
              </div>
              <span className="pill pill--neutral">
                {statusHistory.length}{' '}
                {statusHistory.length === 1 ? 'entry' : 'entries'}
              </span>
            </div>

            {statusHistory.length === 0 ? (
              <p className="section-subtitle">
                No status history has been recorded for this order yet.
              </p>
            ) : (
              <ol className="status-history-timeline">
                {statusHistory.map((entry) => (
                  <li key={entry.id} className="status-history-item">
                    <div className="review-item-header">
                      <div className="actions-row">
                        <OrderStatusBadge status={entry.previous_status} />
                        <span className="cell-meta" aria-hidden="true">
                          →
                        </span>
                        <OrderStatusBadge status={entry.new_status} />
                        <span className="pill pill--neutral">
                          {formatActionType(entry.action_type)}
                        </span>
                      </div>
                      <span className="review-meta-line">
                        {formatDateTime(entry.created_at)}
                      </span>
                    </div>

                    <div className="detail-list">
                      <div className="detail-row">
                        <span className="detail-label">Previous Status</span>
                        <span className="detail-value">
                          {entry.previous_status ? (
                            <OrderStatusBadge status={entry.previous_status} />
                          ) : (
                            <span className="cell-meta">None (initial)</span>
                          )}
                        </span>
                      </div>
                      <div className="detail-row">
                        <span className="detail-label">New Status</span>
                        <span className="detail-value">
                          <OrderStatusBadge status={entry.new_status} />
                        </span>
                      </div>
                      <div className="detail-row">
                        <span className="detail-label">Action</span>
                        <span className="detail-value">
                          {formatActionType(entry.action_type)}
                        </span>
                      </div>
                      <div className="detail-row">
                        <span className="detail-label">Performed By</span>
                        <span className="detail-value">
                          {entry.admin_full_name || entry.admin_email || entry.admin_id}
                          {entry.admin_full_name && entry.admin_email ? (
                            <span className="cell-secondary">
                              {' '}
                              ({entry.admin_email})
                            </span>
                          ) : null}
                        </span>
                      </div>
                      {entry.reason ? (
                        <div className="detail-row">
                          <span className="detail-label">Reason</span>
                          <span className="detail-value">{entry.reason}</span>
                        </div>
                      ) : null}
                      {entry.notes ? (
                        <div className="detail-row">
                          <span className="detail-label">Notes</span>
                          <span className="detail-value">{entry.notes}</span>
                        </div>
                      ) : null}
                      <div className="detail-row">
                        <span className="detail-label">Date &amp; Time</span>
                        <span className="detail-value">
                          {formatDateTime(entry.created_at)}
                        </span>
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </>
      )}

      {actionDialog ? (
        <div
          className="preview-modal-backdrop"
          onClick={() => {
            if (!actionSubmitting) setActionDialog(null);
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="order-action-dialog-title">
          <div className="moderation-modal" onClick={(e) => e.stopPropagation()}>
            <div className="preview-modal-header">
              <div>
                <h3 id="order-action-dialog-title" className="panel-title">
                  {actionDialog === 'process'
                    ? 'Process Order'
                    : actionDialog === 'ship'
                      ? 'Mark Order as Shipped'
                      : actionDialog === 'deliver'
                        ? 'Mark Order as Delivered'
                        : 'Cancel Order'}
                </h3>
              </div>
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                onClick={() => setActionDialog(null)}
                disabled={actionSubmitting}>
                Close
              </button>
            </div>

            <form className="moderation-modal-body" onSubmit={handleOrderActionSubmit} noValidate>
              <p className="moderation-consequence">
                {actionDialog === 'process'
                  ? `This will move order ${order?.order_reference ?? ''} from Confirmed to Processing.`
                  : actionDialog === 'ship'
                    ? `This will move order ${order?.order_reference ?? ''} from Processing to Shipped.`
                    : actionDialog === 'deliver'
                      ? `This will move order ${order?.order_reference ?? ''} from Shipped to Delivered.`
                      : `This will cancel order ${order?.order_reference ?? ''}. Stock will be restored and, if the order was paid, it will be flagged for refund review.`}
              </p>

              {actionError ? (
                <div className="banner banner--error" role="alert">
                  {actionError}
                </div>
              ) : null}

              {actionDialog === 'cancel' ? (
                <div className="field-group">
                  <div className="field-label-row">
                    <label htmlFor="cancel-reason" className="field-label">
                      Cancellation Reason <span aria-hidden="true">*</span>
                    </label>
                  </div>
                  <textarea
                    id="cancel-reason"
                    className="text-input text-area"
                    rows={4}
                    value={cancelReason}
                    onChange={(e) => {
                      setCancelReason(e.target.value);
                      if (actionError) setActionError(null);
                    }}
                    placeholder="Explain why this order is being cancelled..."
                    disabled={actionSubmitting}
                    required
                    aria-required="true"
                  />
                  <p className="field-hint">
                    Required. At least 3 characters.
                  </p>
                </div>
              ) : null}

              <div className="field-group">
                <label htmlFor="action-notes" className="field-label">
                  Notes (Optional)
                </label>
                <textarea
                  id="action-notes"
                  className="text-input text-area"
                  rows={3}
                  value={actionNotes}
                  onChange={(e) => {
                    setActionNotes(e.target.value);
                    if (actionError) setActionError(null);
                  }}
                  placeholder="Optional internal notes for the audit log..."
                  disabled={actionSubmitting}
                />
              </div>

              <div className="moderation-modal-footer">
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={() => setActionDialog(null)}
                  disabled={actionSubmitting}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className={`btn ${
                    actionDialog === 'cancel' ? 'btn--danger' : 'btn--primary'
                  }`}
                  disabled={actionSubmitting}>
                  {actionSubmitting ? (
                    <>
                      <span className="spinner spinner--inline" aria-hidden="true" />
                      <span>Submitting...</span>
                    </>
                  ) : actionDialog === 'process' ? (
                    'Confirm Processing'
                  ) : actionDialog === 'ship' ? (
                    'Confirm Shipment'
                  ) : actionDialog === 'deliver' ? (
                    'Confirm Delivery'
                  ) : (
                    'Confirm Cancellation'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {deliveryDialogOpen ? (
        <div
          className="preview-modal-backdrop"
          onClick={() => {
            if (!deliverySubmitting) setDeliveryDialogOpen(false);
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="delivery-assign-dialog-title">
          <div className="moderation-modal" onClick={(e) => e.stopPropagation()}>
            <div className="preview-modal-header">
              <div>
                <h3 id="delivery-assign-dialog-title" className="panel-title">
                  {isReassignment ? 'Reassign Delivery' : 'Assign Delivery'}
                </h3>
              </div>
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                onClick={() => setDeliveryDialogOpen(false)}
                disabled={deliverySubmitting}>
                Close
              </button>
            </div>

            <form
              className="moderation-modal-body"
              onSubmit={handleDeliveryAssignSubmit}
              noValidate>
              <p className="moderation-consequence">
                {isReassignment
                  ? `This will update the delivery assignment for order ${order?.order_reference ?? ''}.`
                  : `This will create and assign a delivery for order ${order?.order_reference ?? ''}.`}
              </p>

              {delivery ? (
                <div className="detail-list" style={{ marginBottom: 12 }}>
                  <div className="detail-row">
                    <span className="detail-label">Current Partner</span>
                    <span className="detail-value">
                      {delivery.delivery_partner || (
                        <span className="cell-meta">Unassigned</span>
                      )}
                    </span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Current Status</span>
                    <span className="detail-value">
                      <DeliveryStatusBadge status={delivery.delivery_status} />
                    </span>
                  </div>
                </div>
              ) : null}

              {deliveryError ? (
                <div className="banner banner--error" role="alert">
                  {deliveryError}
                </div>
              ) : null}

              <div className="field-group">
                <label htmlFor="delivery-partner" className="field-label">
                  Delivery Partner (Optional)
                </label>
                <input
                  id="delivery-partner"
                  type="text"
                  className="text-input"
                  value={deliveryPartner}
                  onChange={(e) => {
                    setDeliveryPartner(e.target.value);
                    if (deliveryError) setDeliveryError(null);
                  }}
                  placeholder="Enter delivery partner name"
                  maxLength={200}
                  disabled={deliverySubmitting}
                />
              </div>

              <div className="field-group">
                <label htmlFor="delivery-assignment-notes" className="field-label">
                  Assignment Notes (Optional)
                </label>
                <textarea
                  id="delivery-assignment-notes"
                  className="text-input text-area"
                  rows={3}
                  value={deliveryNotes}
                  onChange={(e) => {
                    setDeliveryNotes(e.target.value);
                    if (deliveryError) setDeliveryError(null);
                  }}
                  placeholder="Optional assignment notes..."
                  maxLength={500}
                  disabled={deliverySubmitting}
                />
              </div>

              <div className="moderation-modal-footer">
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={() => setDeliveryDialogOpen(false)}
                  disabled={deliverySubmitting}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn--primary"
                  disabled={deliverySubmitting}>
                  {deliverySubmitting ? (
                    <>
                      <span className="spinner spinner--inline" aria-hidden="true" />
                      <span>Submitting...</span>
                    </>
                  ) : isReassignment ? (
                    'Confirm Reassignment'
                  ) : (
                    'Confirm Assignment'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {eventDialogOpen ? (
        <div
          className="preview-modal-backdrop"
          onClick={() => {
            if (!eventSubmitting) setEventDialogOpen(false);
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="tracking-event-dialog-title">
          <div className="moderation-modal" onClick={(e) => e.stopPropagation()}>
            <div className="preview-modal-header">
              <div>
                <h3 id="tracking-event-dialog-title" className="panel-title">
                  Add Tracking Event
                </h3>
              </div>
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                onClick={() => setEventDialogOpen(false)}
                disabled={eventSubmitting}>
                Close
              </button>
            </div>

            <form
              className="moderation-modal-body"
              onSubmit={handleTrackingEventSubmit}
              noValidate>
              <p className="moderation-consequence">
                Record a delivery progress event for order{' '}
                {order?.order_reference ?? ''}.
              </p>

              <div className="field-group">
                <label htmlFor="tracking-event-status" className="field-label">
                  Event Status
                </label>
                <select
                  id="tracking-event-status"
                  className="text-input"
                  value={eventStatus}
                  onChange={(e) => {
                    setEventStatus(e.target.value as DeliveryEventStatus);
                    if (eventError) setEventError(null);
                  }}
                  disabled={eventSubmitting}>
                  {allowedTrackingEvents.map((status) => (
                    <option key={status} value={status}>
                      {status
                        .split('_')
                        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
                        .join(' ')}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field-group">
                <label htmlFor="tracking-event-location" className="field-label">
                  Location (Optional)
                </label>
                <input
                  id="tracking-event-location"
                  type="text"
                  className="text-input"
                  value={eventLocation}
                  onChange={(e) => {
                    setEventLocation(e.target.value);
                    if (eventError) setEventError(null);
                  }}
                  placeholder="Enter location"
                  maxLength={255}
                  disabled={eventSubmitting}
                />
              </div>

              <div className="field-group">
                <label htmlFor="tracking-event-description" className="field-label">
                  Description (Optional)
                </label>
                <textarea
                  id="tracking-event-description"
                  className="text-input text-area"
                  rows={3}
                  value={eventDescription}
                  onChange={(e) => {
                    setEventDescription(e.target.value);
                    if (eventError) setEventError(null);
                  }}
                  placeholder="Optional event description..."
                  maxLength={500}
                  disabled={eventSubmitting}
                />
              </div>

              {eventError ? (
                <div className="banner banner--error" role="alert">
                  {eventError}
                </div>
              ) : null}

              <div className="moderation-modal-footer">
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={() => setEventDialogOpen(false)}
                  disabled={eventSubmitting}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn--primary"
                  disabled={eventSubmitting || allowedTrackingEvents.length === 0}>
                  {eventSubmitting ? (
                    <>
                      <span className="spinner spinner--inline" aria-hidden="true" />
                      <span>Submitting...</span>
                    </>
                  ) : (
                    'Record Event'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {deliveryActionDialog ? (
        <div
          className="preview-modal-backdrop"
          onClick={() => {
            if (!deliveryActionSubmitting) setDeliveryActionDialog(null);
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="delivery-action-dialog-title">
          <div className="moderation-modal" onClick={(e) => e.stopPropagation()}>
            <div className="preview-modal-header">
              <div>
                <h3 id="delivery-action-dialog-title" className="panel-title">
                  {deliveryActionDialog === 'complete'
                    ? 'Complete Delivery'
                    : deliveryActionDialog === 'cancel'
                      ? 'Cancel Delivery'
                      : 'Reopen Delivery'}
                </h3>
              </div>
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                onClick={() => setDeliveryActionDialog(null)}
                disabled={deliveryActionSubmitting}>
                Close
              </button>
            </div>

            <form
              className="moderation-modal-body"
              onSubmit={handleDeliveryActionSubmit}
              noValidate>
              <p className="moderation-consequence">
                {deliveryActionDialog === 'complete'
                  ? `This will mark delivery and order ${order?.order_reference ?? ''} as delivered.`
                  : deliveryActionDialog === 'cancel'
                    ? 'This cancels the delivery workflow. It does not cancel the order.'
                    : 'This reopens the cancelled delivery workflow. It does not change order or payment state.'}
              </p>

              {deliveryActionDialog !== 'complete' ? (
                <div className="field-group">
                  <label htmlFor="delivery-action-reason" className="field-label">
                    Reason (Required)
                  </label>
                  <textarea
                    id="delivery-action-reason"
                    className="text-input text-area"
                    rows={3}
                    value={deliveryActionReason}
                    onChange={(e) => {
                      setDeliveryActionReason(e.target.value);
                      if (deliveryActionError) setDeliveryActionError(null);
                    }}
                    placeholder="Enter a reason..."
                    maxLength={500}
                    disabled={deliveryActionSubmitting}
                  />
                </div>
              ) : null}

              <div className="field-group">
                <label htmlFor="delivery-action-notes" className="field-label">
                  Notes (Optional)
                </label>
                <textarea
                  id="delivery-action-notes"
                  className="text-input text-area"
                  rows={3}
                  value={deliveryActionNotes}
                  onChange={(e) => {
                    setDeliveryActionNotes(e.target.value);
                    if (deliveryActionError) setDeliveryActionError(null);
                  }}
                  placeholder="Optional notes..."
                  maxLength={500}
                  disabled={deliveryActionSubmitting}
                />
              </div>

              {deliveryActionError ? (
                <div className="banner banner--error" role="alert">
                  {deliveryActionError}
                </div>
              ) : null}

              <div className="moderation-modal-footer">
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={() => setDeliveryActionDialog(null)}
                  disabled={deliveryActionSubmitting}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn--primary"
                  disabled={deliveryActionSubmitting}>
                  {deliveryActionSubmitting ? (
                    <>
                      <span className="spinner spinner--inline" aria-hidden="true" />
                      <span>Submitting...</span>
                    </>
                  ) : (
                    'Confirm'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

    </AdminShell>
  );
}
