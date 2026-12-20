import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';

import { AdminShell } from '../components/AdminShell';
import { DeliveryStatusBadge } from '../components/DeliveryStatusBadge';
import { OrderStatusBadge } from '../components/OrderStatusBadge';
import { PaymentStatusBadge } from '../components/PaymentStatusBadge';
import { TibebStrip } from '../components/TibebStrip';
import { ApiError } from '../lib/api';
import { formatOrderError, getAdminOrderById } from '../services/ordersApi';
import { AdminOrderDetails } from '../types/order';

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

  const order = details?.order ?? null;
  const items = details?.items ?? [];
  const address = details?.address ?? null;
  const payments = details?.payments ?? [];
  const delivery = details?.delivery ?? null;
  const trackingEvents = details?.tracking_events ?? [];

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

                <div>
                  <h3 className="tracking-heading">Tracking Events</h3>
                  {trackingEvents.length === 0 ? (
                    <p className="section-subtitle">
                      No tracking events have been logged for this shipment yet.
                    </p>
                  ) : (
                    <ol className="tracking-timeline">
                      {trackingEvents.map((event) => (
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
        </>
      )}
    </AdminShell>
  );
}
