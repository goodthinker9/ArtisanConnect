import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';

import { AdminShell } from '../components/AdminShell';
import { TibebStrip } from '../components/TibebStrip';
import { VerificationStatusBadge } from '../components/VerificationStatusBadge';
import {
  formatVerificationError,
  listArtisanVerifications,
} from '../services/verificationsApi';
import {
  VerificationOverviewStatus,
  VerificationQueueFilter,
  VerificationQueueResponse,
} from '../types/verification';

const PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 350;

const FILTER_OPTIONS: Array<{
  value: VerificationQueueFilter;
  label: string;
}> = [
  { value: 'all', label: 'All applications' },
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'suspended', label: 'Suspended' },
];

const VALID_STATUS_FILTERS = new Set<VerificationOverviewStatus>([
  'pending',
  'approved',
  'rejected',
  'suspended',
]);

function parseStatusParam(raw: string | null): VerificationQueueFilter {
  if (raw && VALID_STATUS_FILTERS.has(raw as VerificationOverviewStatus)) {
    return raw as VerificationOverviewStatus;
  }
  return 'all';
}

function parsePageParam(raw: string | null): number {
  if (!raw) return 1;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1) return 1;
  return parsed;
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function VerificationsPage() {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const statusFilter = parseStatusParam(searchParams.get('status'));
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
  const [queue, setQueue] = useState<VerificationQueueResponse | null>(null);

  const mountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const updateUrlParams = useCallback(
    (updates: {
      status?: VerificationQueueFilter;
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
      const result = await listArtisanVerifications(
        {
          verification_status: statusFilter === 'all' ? undefined : statusFilter,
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
      if (!mountedRef.current || seq !== requestSeqRef.current) {
        return;
      }
      setQueue(null);
      setError(formatVerificationError(err));
    } finally {
      if (mountedRef.current && seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [committedSearch, page, statusFilter]);

  useEffect(() => {
    mountedRef.current = true;
    void fetchQueue();

    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, [fetchQueue, reloadTick]);

  const handleSelectStatus = (nextStatus: VerificationQueueFilter) => {
    if (nextStatus === statusFilter && page === 1) {
      setReloadTick((prev) => prev + 1);
      return;
    }
    updateUrlParams({ status: nextStatus, page: 1 });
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
    if (statusFilter !== 'all' || committedSearch || page !== 1) {
      updateUrlParams({ status: 'all', search: '', page: 1 });
    } else {
      setReloadTick((prev) => prev + 1);
    }
  };

  const profiles = queue?.profiles ?? [];
  const pagination = queue?.pagination ?? null;
  const hasActiveFilterOrSearch = statusFilter !== 'all' || committedSearch.length > 0;
  const returnSearch = location.search;

  return (
    <AdminShell title="Artisan Verification">
      <section className="dashboard-hero" aria-labelledby="queue-hero-title">
        <div className="dashboard-hero-top">
          <div>
            <p className="brand-overline">Application Queue</p>
            <h2 id="queue-hero-title" className="dashboard-title">
              Artisan Verification Queue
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
          Browse artisan applications from{' '}
          <code>GET /api/v1/admin/artisans/verifications</code> and open individual
          applications to inspect private verification documents and review history.
        </p>
      </section>

      <section className="queue-toolbar" aria-label="Filter and search applications">
        <div className="filter-tabs" role="tablist" aria-label="Verification status filter">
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

        <form className="search-bar-row" onSubmit={handleSearchSubmit}>
          <div className="search-input-wrap">
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              maxLength={100}
              placeholder="Search business name, slug, artisan name, or email..."
              aria-label="Search artisan applications"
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
            <span className="section-subtitle">Loading matching applications...</span>
          ) : error ? (
            <span className="section-subtitle">Application total unavailable</span>
          ) : pagination ? (
            <span className="section-subtitle">
              {pagination.total.toLocaleString('en-US')}{' '}
              {pagination.total === 1 ? 'application' : 'applications'} found
              {committedSearch ? ` for "${committedSearch}"` : ''}
            </span>
          ) : null}
        </div>
      </section>

      {loading ? (
        <section className="state-panel" aria-busy="true" aria-live="polite">
          <div className="spinner" aria-hidden="true" />
          <h3 className="panel-title">Loading Applications</h3>
          <p className="section-subtitle">
            Fetching artisan verification applications from the backend...
          </p>
        </section>
      ) : error ? (
        <section className="state-panel" role="alert">
          <h3 className="panel-title">Could Not Load Applications</h3>
          <div className="banner banner--error">{error}</div>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => setReloadTick((prev) => prev + 1)}>
            Retry
          </button>
        </section>
      ) : profiles.length === 0 ? (
        <section className="state-panel">
          <h3 className="panel-title">No Matching Applications</h3>
          <p className="section-subtitle">
            {hasActiveFilterOrSearch
              ? 'No artisan applications matched your selected status filter or search query.'
              : 'There are currently no artisan applications in the verification queue.'}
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
                    <th>Artisan</th>
                    <th>Business / Shop</th>
                    <th>Location</th>
                    <th>Status</th>
                    <th>Documents</th>
                    <th>Submission</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {profiles.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div className="cell-primary">{item.owner.full_name}</div>
                        <div className="cell-secondary">{item.owner.email}</div>
                      </td>
                      <td>
                        <div className="cell-primary">{item.business_name}</div>
                        <div className="cell-secondary">{item.craft_specialty}</div>
                      </td>
                      <td>
                        <div>
                          {item.city}, {item.region}
                        </div>
                      </td>
                      <td>
                        <VerificationStatusBadge status={item.verification_status} />
                      </td>
                      <td>
                        <div className="cell-primary">
                          {item.document_count}{' '}
                          {item.document_count === 1 ? 'document' : 'documents'}
                        </div>
                      </td>
                      <td>
                        <div className="cell-primary">
                          {item.latest_submission_round > 0
                            ? `Round ${item.latest_submission_round}`
                            : 'No submission round'}
                        </div>
                        <div className="cell-secondary">
                          Updated {formatDate(item.updated_at)}
                        </div>
                      </td>
                      <td>
                        <Link
                          to={`/verifications/${item.id}`}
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
            {profiles.map((item) => (
              <article key={item.id} className="queue-mobile-card">
                <div className="queue-mobile-card-top">
                  <div>
                    <div className="cell-primary">{item.business_name}</div>
                    <div className="cell-secondary">
                      {item.owner.full_name} · {item.owner.email}
                    </div>
                  </div>
                  <VerificationStatusBadge status={item.verification_status} />
                </div>

                <div className="detail-list">
                  <div className="detail-row">
                    <span className="detail-label">Craft</span>
                    <span className="detail-value">{item.craft_specialty}</span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Location</span>
                    <span className="detail-value">
                      {item.city}, {item.region}
                    </span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Documents</span>
                    <span className="detail-value">
                      {item.document_count}{' '}
                      {item.document_count === 1 ? 'document' : 'documents'}
                    </span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Submission</span>
                    <span className="detail-value">
                      {item.latest_submission_round > 0
                        ? `Round ${item.latest_submission_round}`
                        : 'No submission round'}{' '}
                      · Updated {formatDate(item.updated_at)}
                    </span>
                  </div>
                </div>

                <div className="actions-row" style={{ marginTop: 4 }}>
                  <Link
                    to={`/verifications/${item.id}`}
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
                {pagination.total === 1 ? 'application' : 'applications'}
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
