import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';

import { AdminShell } from '../components/AdminShell';
import { DeliveryStatusBadge } from '../components/DeliveryStatusBadge';
import { OrderStatusBadge } from '../components/OrderStatusBadge';
import { TibebStrip } from '../components/TibebStrip';
import { formatOrderError, listAdminOrders } from '../services/ordersApi';
import {
  AdminOrder,
  AdminOrdersQueueResponse,
  OrderQueueFilter,
  OrderStatus,
  PaymentStatus,
} from '../types/order';

const PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 350;

const FILTER_OPTIONS: Array<{
  value: OrderQueueFilter;
  label: string;
}> = [
  { value: 'all', label: 'All Orders' },
  { value: 'pending', label: 'Pending' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'processing', label: 'Processing' },
  { value: 'shipped', label: 'Shipped' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
];

const VALID_STATUS_FILTERS = new Set<OrderStatus>([
  'pending',
  'confirmed',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
]);

const VALID_PAYMENT_STATUSES = new Set<PaymentStatus>([
  'initiated',
  'pending',
  'succeeded',
  'failed',
  'cancelled',
  'refunded',
]);

type PaymentQueueFilter = 'all' | PaymentStatus;
type RefundReviewFilter = 'all' | 'true' | 'false';

function parseStatusParam(raw: string | null): OrderQueueFilter {
  if (raw && VALID_STATUS_FILTERS.has(raw as OrderStatus)) {
    return raw as OrderStatus;
  }
  return 'all';
}

function parsePageParam(raw: string | null): number {
  if (!raw) return 1;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1) return 1;
  return parsed;
}

function parsePaymentParam(raw: string | null): PaymentQueueFilter {
  if (raw && VALID_PAYMENT_STATUSES.has(raw as PaymentStatus)) {
    return raw as PaymentStatus;
  }
  return 'all';
}

function parseRefundParam(raw: string | null): RefundReviewFilter {
  if (raw === 'true' || raw === 'false') {
    return raw;
  }
  return 'all';
}

function formatDate(value: string | null | undefined): string {
  if (!value) return 'Unknown date';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatPriceEtb(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return '—';
  }
  return `ETB ${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function OrdersPage() {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const statusFilter = parseStatusParam(searchParams.get('status'));
  const paymentFilter = parsePaymentParam(searchParams.get('payment_status'));
  const refundFilter = parseRefundParam(searchParams.get('requires_refund_review'));
  const committedSearch = (searchParams.get('search') ?? '').trim().slice(0, 100);
  const page = parsePageParam(searchParams.get('page'));

  const [searchInput, setSearchInput] = useState(committedSearch);
  const [prevCommittedSearch, setPrevCommittedSearch] = useState(committedSearch);
  const [reloadTick, setReloadTick] = useState(0);

  if (prevCommittedSearch !== committedSearch) {
    setPrevCommittedSearch(committedSearch);
    if (searchInput.trim() !== committedSearch) {
      setSearchInput(committedSearch);
    }
  }

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [queue, setQueue] = useState<AdminOrdersQueueResponse | null>(null);

  const mountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const updateUrlParams = useCallback(
    (updates: {
      status?: OrderQueueFilter;
      payment_status?: PaymentQueueFilter;
      requires_refund_review?: RefundReviewFilter;
      search?: string;
      page?: number;
    }) => {
      const nextParams = new URLSearchParams(searchParams);

      if (updates.status !== undefined) {
        if (updates.status === 'all') {
          nextParams.delete('status');
        } else {
          nextParams.set('status', updates.status);
        }
      }

      if (updates.payment_status !== undefined) {
        if (updates.payment_status === 'all') {
          nextParams.delete('payment_status');
        } else {
          nextParams.set('payment_status', updates.payment_status);
        }
      }

      if (updates.requires_refund_review !== undefined) {
        if (updates.requires_refund_review === 'all') {
          nextParams.delete('requires_refund_review');
        } else {
          nextParams.set('requires_refund_review', updates.requires_refund_review);
        }
      }

      if (updates.search !== undefined) {
        const trimmed = updates.search.trim().slice(0, 100);
        if (!trimmed) {
          nextParams.delete('search');
        } else {
          nextParams.set('search', trimmed);
        }
      }

      if (updates.page !== undefined) {
        if (updates.page <= 1) {
          nextParams.delete('page');
        } else {
          nextParams.set('page', String(updates.page));
        }
      }

      setSearchParams(nextParams, { replace: true });
    },
    [searchParams, setSearchParams]
  );

  // Debounce search input without firing on initial mount or when unchanged.
  useEffect(() => {
    const trimmed = searchInput.trim().slice(0, 100);
    if (trimmed === committedSearch) {
      return undefined;
    }

    const timer = window.setTimeout(() => {
      updateUrlParams({ search: trimmed, page: 1 });
    }, SEARCH_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [committedSearch, searchInput, updateUrlParams]);

  const fetchQueue = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++requestSeqRef.current;

    setLoading(true);
    setError(null);

    try {
      const result = await listAdminOrders(
        {
          status: statusFilter === 'all' ? undefined : statusFilter,
          payment_status: paymentFilter === 'all' ? undefined : (paymentFilter as PaymentStatus),
          requires_refund_review:
            refundFilter === 'all' ? undefined : refundFilter === 'true',
          page,
          limit: PAGE_SIZE,
          search: committedSearch || undefined,
        },
        controller.signal
      );

      if (!mountedRef.current || seq !== requestSeqRef.current) {
        return;
      }

      setQueue(result);
    } catch (err) {
      if (
        controller.signal.aborted ||
        !mountedRef.current ||
        seq !== requestSeqRef.current
      ) {
        return;
      }
      setQueue(null);
      setError(formatOrderError(err));
    } finally {
      if (mountedRef.current && seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [committedSearch, page, statusFilter, paymentFilter, refundFilter]);

  useEffect(() => {
    mountedRef.current = true;
    void fetchQueue();

    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, [fetchQueue, reloadTick]);

  const handleSelectStatus = (nextStatus: OrderQueueFilter) => {
    if (nextStatus === statusFilter && page === 1) {
      setReloadTick((prev) => prev + 1);
      return;
    }
    updateUrlParams({ status: nextStatus, page: 1 });
  };

  const handleSelectPayment = (nextPayment: PaymentQueueFilter) => {
    if (nextPayment === paymentFilter && page === 1) {
      setReloadTick((prev) => prev + 1);
      return;
    }
    updateUrlParams({ payment_status: nextPayment, page: 1 });
  };

  const handleSelectRefund = (nextRefund: RefundReviewFilter) => {
    if (nextRefund === refundFilter && page === 1) {
      setReloadTick((prev) => prev + 1);
      return;
    }
    updateUrlParams({ requires_refund_review: nextRefund, page: 1 });
  };

  const handleSearchSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = searchInput.trim().slice(0, 100);
    if (trimmed === committedSearch && page === 1) {
      setReloadTick((prev) => prev + 1);
      return;
    }
    updateUrlParams({ search: trimmed, page: 1 });
  };

  const handleClearSearch = () => {
    setSearchInput('');
    if (committedSearch || page !== 1) {
      updateUrlParams({ search: '', page: 1 });
    }
  };

  const handleResetAll = () => {
    setSearchInput('');
    if (
      statusFilter !== 'all' ||
      paymentFilter !== 'all' ||
      refundFilter !== 'all' ||
      committedSearch ||
      page !== 1
    ) {
      updateUrlParams({
        status: 'all',
        payment_status: 'all',
        requires_refund_review: 'all',
        search: '',
        page: 1,
      });
    } else {
      setReloadTick((prev) => prev + 1);
    }
  };

  const orders: AdminOrder[] = queue?.orders ?? [];
  const pagination = queue?.pagination ?? null;
  const hasActiveFilterOrSearch =
    statusFilter !== 'all' ||
    paymentFilter !== 'all' ||
    refundFilter !== 'all' ||
    committedSearch.length > 0;
  const returnSearch = location.search;

  return (
    <AdminShell title="Orders">
      <section className="dashboard-hero" aria-labelledby="orders-hero-title">
        <div className="dashboard-hero-top">
          <div>
            <p className="brand-overline">Order Administration</p>
            <h2 id="orders-hero-title" className="dashboard-title">
              Orders Queue
            </h2>
          </div>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={() => setReloadTick((prev) => prev + 1)}
            disabled={loading}>
            {loading ? 'Refreshing...' : 'Refresh Queue'}
          </button>
        </div>

        <TibebStrip />

        <p className="section-subtitle">
          Browse customer orders from <code>GET /api/v1/admin/orders</code>. Filter by
          order status or search by order reference, customer name, or customer email to
          inspect immutable order items, delivery snapshots, payment attempts, and
          tracking events.
        </p>
      </section>

      <section className="queue-toolbar" aria-label="Filter and search orders">
        <div className="filter-tabs" role="tablist" aria-label="Order status filter">
          {FILTER_OPTIONS.map((option) => {
            const active = statusFilter === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="tab"
                aria-selected={active}
                className={`filter-tab ${active ? 'filter-tab--active' : ''}`}
                onClick={() => handleSelectStatus(option.value)}>
                {option.label}
              </button>
            );
          })}
        </div>

        <div className="filter-selects-row">
          <label className="filter-select-label">
            Payment status
            <select
              className="text-input filter-select"
              value={paymentFilter}
              onChange={(event) =>
                handleSelectPayment(event.target.value as PaymentQueueFilter)
              }
              aria-label="Filter by payment status">
              <option value="all">All payment statuses</option>
              {Array.from(VALID_PAYMENT_STATUSES).map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </label>

          <label className="filter-select-label">
            Refund review
            <select
              className="text-input filter-select"
              value={refundFilter}
              onChange={(event) =>
                handleSelectRefund(event.target.value as RefundReviewFilter)
              }
              aria-label="Filter by refund review">
              <option value="all">All orders</option>
              <option value="true">Requires refund review</option>
              <option value="false">No refund review</option>
            </select>
          </label>
        </div>

        <form className="search-bar-row" onSubmit={handleSearchSubmit}>
          <div className="search-input-wrap">
            <input
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              maxLength={100}
              placeholder="Search by order reference, customer name, or email..."
              aria-label="Search orders"
              className="text-input search-input"
            />
            {searchInput.length > 0 ? (
              <button
                type="button"
                className="search-clear-btn"
                onClick={handleClearSearch}
                aria-label="Clear search">
                Clear
              </button>
            ) : null}
          </div>

          <button type="submit" className="btn btn--primary" disabled={loading}>
            Search
          </button>
        </form>

        <div className="queue-meta-bar">
          {loading ? (
            <span className="section-subtitle">Loading matching orders...</span>
          ) : error ? (
            <span className="section-subtitle">Order total unavailable</span>
          ) : pagination ? (
            <span className="section-subtitle">
              {pagination.total.toLocaleString('en-US')}{' '}
              {pagination.total === 1 ? 'order' : 'orders'} found
              {committedSearch ? ` for "${committedSearch}"` : ''}
            </span>
          ) : null}
        </div>
      </section>

      {loading ? (
        <section className="state-panel" aria-busy="true" aria-live="polite">
          <div className="spinner spinner--dark" aria-hidden="true" />
          <h3 className="panel-title">Loading Orders</h3>
          <p className="section-subtitle">
            Fetching customer orders from the ArtisanConnect backend...
          </p>
        </section>
      ) : error ? (
        <section className="state-panel" role="alert">
          <h3 className="panel-title">Could Not Load Orders</h3>
          <div className="banner banner--error">{error}</div>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => setReloadTick((prev) => prev + 1)}>
            Retry
          </button>
        </section>
      ) : orders.length === 0 ? (
        <section className="state-panel">
          <h3 className="panel-title">
            {committedSearch ? 'No Matching Orders' : 'No Orders Found'}
          </h3>
          <p className="section-subtitle">
            {hasActiveFilterOrSearch
              ? 'No orders matched your selected status filter or search query.'
              : 'There are currently no customer orders in the database.'}
          </p>
          {hasActiveFilterOrSearch ? (
            <button type="button" className="btn btn--secondary" onClick={handleResetAll}>
              Reset Filters
            </button>
          ) : null}
        </section>
      ) : (
        <>
          {/* Desktop Table View */}
          <div className="queue-table-card">
            <div className="queue-table-wrap">
              <table className="queue-table">
                <thead>
                  <tr>
                    <th>Order Reference</th>
                    <th>Customer</th>
                    <th>Order Status</th>
                    <th>Total (ETB)</th>
                    <th>Quantity</th>
                    <th>Delivery Status</th>
                    <th>Order Date</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <code className="order-ref-code">{item.order_reference}</code>
                      </td>
                      <td>
                        <div className="cell-primary">{item.customer_full_name}</div>
                        <div className="cell-secondary">{item.customer_email}</div>
                      </td>
                      <td>
                        <OrderStatusBadge status={item.order_status} />
                      </td>
                      <td>
                        <div className="cell-primary">
                          {formatPriceEtb(item.total_etb)}
                        </div>
                      </td>
                      <td>
                        <div className="cell-primary">
                          {item.total_quantity.toLocaleString('en-US')}{' '}
                          {item.total_quantity === 1 ? 'item' : 'items'}
                        </div>
                      </td>
                      <td>
                        {item.delivery_status ? (
                          <DeliveryStatusBadge status={item.delivery_status} />
                        ) : (
                          <span className="cell-meta">Not created</span>
                        )}
                      </td>
                      <td>
                        <div className="cell-primary">{formatDate(item.placed_at)}</div>
                      </td>
                      <td>
                        <Link
                          to={`/orders/${item.id}`}
                          state={{ returnSearch }}
                          className="btn btn--secondary btn--sm">
                          View Details
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile & Tablet Card View */}
          <div className="queue-mobile-list">
            {orders.map((item) => (
              <article key={item.id} className="queue-mobile-card">
                <div className="queue-mobile-card-top">
                  <div>
                    <code className="order-ref-code">{item.order_reference}</code>
                    <div className="cell-primary" style={{ marginTop: 4 }}>
                      {item.customer_full_name}
                    </div>
                    <div className="cell-secondary">{item.customer_email}</div>
                  </div>
                  <OrderStatusBadge status={item.order_status} />
                </div>

                <div className="detail-list">
                  <div className="detail-row">
                    <span className="detail-label">Total</span>
                    <span className="detail-value">{formatPriceEtb(item.total_etb)}</span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Quantity</span>
                    <span className="detail-value">
                      {item.total_quantity.toLocaleString('en-US')}{' '}
                      {item.total_quantity === 1 ? 'item' : 'items'}
                    </span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Delivery</span>
                    <span className="detail-value">
                      {item.delivery_status ? (
                        <DeliveryStatusBadge status={item.delivery_status} />
                      ) : (
                        <span className="cell-meta">Not created</span>
                      )}
                    </span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Placed</span>
                    <span className="detail-value">{formatDate(item.placed_at)}</span>
                  </div>
                </div>

                <div className="actions-row" style={{ marginTop: 4 }}>
                  <Link
                    to={`/orders/${item.id}`}
                    state={{ returnSearch }}
                    className="btn btn--secondary btn--sm btn--full">
                    View Details
                  </Link>
                </div>
              </article>
            ))}
          </div>

          {pagination ? (
            <div className="pagination-bar">
              <span className="pagination-info">
                Page {pagination.page} of {Math.max(pagination.total_pages, 1)} ·{' '}
                {pagination.total.toLocaleString('en-US')} total{' '}
                {pagination.total === 1 ? 'order' : 'orders'}
              </span>

              <div className="pagination-controls">
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={() =>
                    updateUrlParams({ page: Math.max(1, pagination.page - 1) })
                  }
                  disabled={loading || pagination.page <= 1}>
                  Previous
                </button>
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={() => updateUrlParams({ page: pagination.page + 1 })}
                  disabled={
                    loading ||
                    pagination.total_pages === 0 ||
                    pagination.page >= pagination.total_pages
                  }>
                  Next
                </button>
              </div>
            </div>
          ) : null}
        </>
      )}
    </AdminShell>
  );
}
