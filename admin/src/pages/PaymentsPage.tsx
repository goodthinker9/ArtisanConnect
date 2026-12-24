import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';

import { AdminShell } from '../components/AdminShell';
import { PaymentStatusBadge } from '../components/PaymentStatusBadge';
import { TibebStrip } from '../components/TibebStrip';
import { formatPaymentError, listAdminPayments } from '../services/paymentsApi';
import {
  AdminPaymentSummary,
  AdminPaymentsListResponse,
  PaymentProvider,
  PaymentStatus,
} from '../types/payment';

const PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 350;

const VALID_PROVIDERS = new Set<PaymentProvider>([
  'chapa',
  'manual_planned',
  'other',
]);

const VALID_PAYMENT_STATUSES = new Set<PaymentStatus>([
  'initiated',
  'pending',
  'succeeded',
  'failed',
  'cancelled',
  'refunded',
]);

type ProviderFilter = 'all' | PaymentProvider;
type PaymentQueueFilter = 'all' | PaymentStatus;
type BoolFilter = 'all' | 'true' | 'false';

function parseProviderParam(raw: string | null): ProviderFilter {
  if (raw && VALID_PROVIDERS.has(raw as PaymentProvider)) {
    return raw as PaymentProvider;
  }
  return 'all';
}

function parsePaymentParam(raw: string | null): PaymentQueueFilter {
  if (raw && VALID_PAYMENT_STATUSES.has(raw as PaymentStatus)) {
    return raw as PaymentStatus;
  }
  return 'all';
}

function parseBoolParam(raw: string | null): BoolFilter {
  if (raw === 'true' || raw === 'false') {
    return raw;
  }
  return 'all';
}

function parsePageParam(raw: string | null): number {
  if (!raw) return 1;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1) return 1;
  return parsed;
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

export function PaymentsPage() {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const providerFilter = parseProviderParam(searchParams.get('provider'));
  const paymentFilter = parsePaymentParam(searchParams.get('payment_status'));
  const verifiedFilter = parseBoolParam(searchParams.get('is_server_verified'));
  const refundFilter = parseBoolParam(searchParams.get('requires_refund_review'));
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
  const [result, setResult] = useState<AdminPaymentsListResponse | null>(null);

  const mountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const updateUrlParams = useCallback(
    (updates: {
      provider?: ProviderFilter;
      payment_status?: PaymentQueueFilter;
      is_server_verified?: BoolFilter;
      requires_refund_review?: BoolFilter;
      search?: string;
      page?: number;
    }) => {
      const nextParams = new URLSearchParams(searchParams);

      if (updates.provider !== undefined) {
        if (updates.provider === 'all') {
          nextParams.delete('provider');
        } else {
          nextParams.set('provider', updates.provider);
        }
      }

      if (updates.payment_status !== undefined) {
        if (updates.payment_status === 'all') {
          nextParams.delete('payment_status');
        } else {
          nextParams.set('payment_status', updates.payment_status);
        }
      }

      if (updates.is_server_verified !== undefined) {
        if (updates.is_server_verified === 'all') {
          nextParams.delete('is_server_verified');
        } else {
          nextParams.set('is_server_verified', updates.is_server_verified);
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

  const fetchPayments = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++requestSeqRef.current;

    setLoading(true);
    setError(null);

    try {
      const data = await listAdminPayments(
        {
          provider: providerFilter === 'all' ? undefined : providerFilter,
          payment_status: paymentFilter === 'all' ? undefined : paymentFilter,
          is_server_verified:
            verifiedFilter === 'all' ? undefined : verifiedFilter === 'true',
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

      setResult(data);
    } catch (err) {
      if (
        controller.signal.aborted ||
        !mountedRef.current ||
        seq !== requestSeqRef.current
      ) {
        return;
      }
      setResult(null);
      setError(formatPaymentError(err));
    } finally {
      if (mountedRef.current && seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [committedSearch, page, providerFilter, paymentFilter, verifiedFilter, refundFilter]);

  useEffect(() => {
    mountedRef.current = true;
    void fetchPayments();

    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, [fetchPayments, reloadTick]);

  const handleSelectProvider = (nextProvider: ProviderFilter) => {
    if (nextProvider === providerFilter && page === 1) {
      setReloadTick((prev) => prev + 1);
      return;
    }
    updateUrlParams({ provider: nextProvider, page: 1 });
  };

  const handleSelectPayment = (nextPayment: PaymentQueueFilter) => {
    if (nextPayment === paymentFilter && page === 1) {
      setReloadTick((prev) => prev + 1);
      return;
    }
    updateUrlParams({ payment_status: nextPayment, page: 1 });
  };

  const handleSelectVerified = (nextVerified: BoolFilter) => {
    if (nextVerified === verifiedFilter && page === 1) {
      setReloadTick((prev) => prev + 1);
      return;
    }
    updateUrlParams({ is_server_verified: nextVerified, page: 1 });
  };

  const handleSelectRefund = (nextRefund: BoolFilter) => {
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
      providerFilter !== 'all' ||
      paymentFilter !== 'all' ||
      verifiedFilter !== 'all' ||
      refundFilter !== 'all' ||
      committedSearch ||
      page !== 1
    ) {
      updateUrlParams({
        provider: 'all',
        payment_status: 'all',
        is_server_verified: 'all',
        requires_refund_review: 'all',
        search: '',
        page: 1,
      });
    } else {
      setReloadTick((prev) => prev + 1);
    }
  };

  const payments: AdminPaymentSummary[] = result?.payments ?? [];
  const pagination = result?.pagination ?? null;
  const hasActiveFilterOrSearch =
    providerFilter !== 'all' ||
    paymentFilter !== 'all' ||
    verifiedFilter !== 'all' ||
    refundFilter !== 'all' ||
    committedSearch.length > 0;
  const returnSearch = location.search;

  return (
    <AdminShell title="Payments">
      <section className="dashboard-hero" aria-labelledby="payments-hero-title">
        <div className="dashboard-hero-top">
          <div>
            <p className="brand-overline">Payment Administration</p>
            <h2 id="payments-hero-title" className="dashboard-title">
              Payments Queue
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
          Browse payment transactions from <code>GET /api/v1/admin/payments</code>.
          Filter by provider, payment status, server verification, or refund review.
        </p>
      </section>

      <section className="queue-toolbar" aria-label="Filter and search payments">
        <div className="filter-selects-row">
          <label className="filter-select-label">
            Provider
            <select
              className="text-input filter-select"
              value={providerFilter}
              onChange={(event) =>
                handleSelectProvider(event.target.value as ProviderFilter)
              }
              aria-label="Filter by payment provider">
              <option value="all">All providers</option>
              {Array.from(VALID_PROVIDERS).map((provider) => (
                <option key={provider} value={provider}>
                  {provider}
                </option>
              ))}
            </select>
          </label>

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
            Server verified
            <select
              className="text-input filter-select"
              value={verifiedFilter}
              onChange={(event) =>
                handleSelectVerified(event.target.value as BoolFilter)
              }
              aria-label="Filter by server verification">
              <option value="all">All verification states</option>
              <option value="true">Verified</option>
              <option value="false">Not verified</option>
            </select>
          </label>

          <label className="filter-select-label">
            Refund review
            <select
              className="text-input filter-select"
              value={refundFilter}
              onChange={(event) =>
                handleSelectRefund(event.target.value as BoolFilter)
              }
              aria-label="Filter by refund review">
              <option value="all">All payments</option>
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
              placeholder="Search by order reference, transaction reference, provider reference, customer name, or email..."
              aria-label="Search payments"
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
            <span className="section-subtitle">Loading matching payments...</span>
          ) : error ? (
            <span className="section-subtitle">Payment total unavailable</span>
          ) : pagination ? (
            <span className="section-subtitle">
              {pagination.total.toLocaleString('en-US')}{' '}
              {pagination.total === 1 ? 'payment' : 'payments'} found
              {committedSearch ? ` for "${committedSearch}"` : ''}
            </span>
          ) : null}
        </div>
      </section>

      {loading ? (
        <section className="state-panel" aria-busy="true" aria-live="polite">
          <div className="spinner spinner--dark" aria-hidden="true" />
          <h3 className="panel-title">Loading Payments</h3>
          <p className="section-subtitle">
            Fetching payment transactions from the ArtisanConnect backend...
          </p>
        </section>
      ) : error ? (
        <section className="state-panel" role="alert">
          <h3 className="panel-title">Could Not Load Payments</h3>
          <div className="banner banner--error">{error}</div>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => setReloadTick((prev) => prev + 1)}>
            Retry
          </button>
        </section>
      ) : payments.length === 0 ? (
        <section className="state-panel">
          <h3 className="panel-title">
            {committedSearch ? 'No Matching Payments' : 'No Payments Found'}
          </h3>
          <p className="section-subtitle">
            {hasActiveFilterOrSearch
              ? 'No payments matched your selected filters or search query.'
              : 'There are currently no payment transactions in the database.'}
          </p>
          {hasActiveFilterOrSearch ? (
            <button type="button" className="btn btn--secondary" onClick={handleResetAll}>
              Reset Filters
            </button>
          ) : null}
        </section>
      ) : (
        <>
          <div className="queue-table-card">
            <div className="queue-table-wrap">
              <table className="queue-table">
                <thead>
                  <tr>
                    <th>Payment Ref</th>
                    <th>Order Ref</th>
                    <th>Customer</th>
                    <th>Provider</th>
                    <th>Amount (ETB)</th>
                    <th>Payment Status</th>
                    <th>Verified</th>
                    <th>Refund Review</th>
                    <th>Created</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <code className="order-ref-code">{item.tx_ref}</code>
                      </td>
                      <td>
                        <code className="order-ref-code">{item.order_reference}</code>
                      </td>
                      <td>
                        <div className="cell-primary">{item.customer_full_name}</div>
                        <div className="cell-secondary">{item.customer_email}</div>
                      </td>
                      <td>
                        <div className="cell-primary">{item.provider}</div>
                      </td>
                      <td>
                        <div className="cell-primary">
                          {formatPriceEtb(item.amount_etb)}
                        </div>
                        <div className="cell-secondary">{item.currency}</div>
                      </td>
                      <td>
                        <PaymentStatusBadge status={item.payment_status} />
                      </td>
                      <td>
                        <span className="cell-primary">
                          {item.is_server_verified ? 'Yes' : 'No'}
                        </span>
                      </td>
                      <td>
                        {item.requires_refund_review ? (
                          <span className="cell-meta">Required</span>
                        ) : (
                          <span className="cell-meta">None</span>
                        )}
                      </td>
                      <td>
                        <div className="cell-primary">{formatDate(item.created_at)}</div>
                      </td>
                      <td>
                        <div className="actions-row">
                          <Link
                            to={`/payments/${item.id}`}
                            state={{ returnSearch }}
                            className="btn btn--primary btn--sm">
                            View Details
                          </Link>
                          <Link
                            to={`/orders/${item.order_id}`}
                            state={{ returnSearch }}
                            className="btn btn--secondary btn--sm">
                            View Order
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="queue-mobile-list">
            {payments.map((item) => (
              <article key={item.id} className="queue-mobile-card">
                <div className="queue-mobile-card-top">
                  <div>
                    <code className="order-ref-code">{item.tx_ref}</code>
                    <div className="cell-primary" style={{ marginTop: 4 }}>
                      {item.customer_full_name}
                    </div>
                    <div className="cell-secondary">{item.customer_email}</div>
                  </div>
                  <PaymentStatusBadge status={item.payment_status} />
                </div>

                <div className="detail-list">
                  <div className="detail-row">
                    <span className="detail-label">Order</span>
                    <span className="detail-value">{item.order_reference}</span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Provider</span>
                    <span className="detail-value">{item.provider}</span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Amount</span>
                    <span className="detail-value">
                      {formatPriceEtb(item.amount_etb)} {item.currency}
                    </span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Verified</span>
                    <span className="detail-value">
                      {item.is_server_verified ? 'Yes' : 'No'}
                    </span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Refund Review</span>
                    <span className="detail-value">
                      {item.requires_refund_review ? 'Required' : 'None'}
                    </span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Created</span>
                    <span className="detail-value">{formatDate(item.created_at)}</span>
                  </div>
                </div>

                <div className="actions-row" style={{ marginTop: 4 }}>
                  <Link
                    to={`/payments/${item.id}`}
                    state={{ returnSearch }}
                    className="btn btn--primary btn--sm btn--full">
                    View Details
                  </Link>
                  <Link
                    to={`/orders/${item.order_id}`}
                    state={{ returnSearch }}
                    className="btn btn--secondary btn--sm btn--full">
                    View Order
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
                {pagination.total === 1 ? 'payment' : 'payments'}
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
