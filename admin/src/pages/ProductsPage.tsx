import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';

import { AdminShell } from '../components/AdminShell';
import { ProductStatusBadge } from '../components/ProductStatusBadge';
import { TibebStrip } from '../components/TibebStrip';
import { formatProductError, listAdminProducts } from '../services/productsApi';
import {
  AdminProductRecord,
  AdminProductsQueueResponse,
  ProductModerationStatus,
  ProductQueueFilter,
} from '../types/product';

const PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 350;

const FILTER_OPTIONS: Array<{
  value: ProductQueueFilter;
  label: string;
}> = [
  { value: 'all', label: 'All Products' },
  { value: 'pending', label: 'Pending' },
  { value: 'published', label: 'Published' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'draft', label: 'Draft' },
  { value: 'archived', label: 'Archived' },
];

const VALID_STATUS_FILTERS = new Set<ProductModerationStatus>([
  'draft',
  'pending',
  'published',
  'rejected',
  'archived',
]);

function parseStatusParam(raw: string | null): ProductQueueFilter {
  if (raw && VALID_STATUS_FILTERS.has(raw as ProductModerationStatus)) {
    return raw as ProductModerationStatus;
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

function getPrimaryImage(product: AdminProductRecord): {
  url: string;
  alt: string;
} | null {
  if (!Array.isArray(product.images) || product.images.length === 0) {
    return null;
  }
  const primary =
    product.images.find((img) => img.is_primary) ?? product.images[0];
  if (!primary?.image_url) {
    return null;
  }
  return {
    url: primary.image_url,
    alt: primary.alt_text || product.name,
  };
}

interface ProductThumbnailProps {
  product: AdminProductRecord;
  size?: 'sm' | 'md';
}

function ProductThumbnail({ product, size = 'sm' }: ProductThumbnailProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const image = getPrimaryImage(product);

  const className =
    size === 'md' ? 'product-thumb product-thumb--md' : 'product-thumb';

  if (!image || failedUrl === image.url) {
    return (
      <div
        className={`${className} product-thumb--placeholder`}
        aria-label={`No image for ${product.name}`}
        title="No image available">
        <span aria-hidden="true">No img</span>
      </div>
    );
  }

  return (
    <img
      src={image.url}
      alt={image.alt}
      className={className}
      loading="lazy"
      onError={() => setFailedUrl(image.url)}
    />
  );
}

export function ProductsPage() {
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
  const [queue, setQueue] = useState<AdminProductsQueueResponse | null>(null);

  const mountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const updateUrlParams = useCallback(
    (updates: {
      status?: ProductQueueFilter;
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
      const result = await listAdminProducts(
        {
          status: statusFilter === 'all' ? undefined : statusFilter,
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
      setError(formatProductError(err));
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

  const handleSelectStatus = (nextStatus: ProductQueueFilter) => {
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

  const products = queue?.products ?? [];
  const pagination = queue?.pagination ?? null;
  const hasActiveFilterOrSearch = statusFilter !== 'all' || committedSearch.length > 0;
  const returnSearch = location.search;

  return (
    <AdminShell title="Product Moderation">
      <section className="dashboard-hero" aria-labelledby="products-hero-title">
        <div className="dashboard-hero-top">
          <div>
            <p className="brand-overline">Catalog Moderation</p>
            <h2 id="products-hero-title" className="dashboard-title">
              Product Moderation Queue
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
          Browse artisan product listings from <code>GET /api/v1/admin/products</code>.
          Filter by moderation status or search by product, shop, or artisan, and open any
          product to inspect its gallery, attributes, variants, and moderation history.
        </p>
      </section>

      <section className="queue-toolbar" aria-label="Filter and search products">
        <div className="filter-tabs" role="tablist" aria-label="Product status filter">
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
              placeholder="Search product name, slug, shop, artisan name, or email..."
              aria-label="Search products"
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
            <span className="section-subtitle">Loading matching products...</span>
          ) : error ? (
            <span className="section-subtitle">Product total unavailable</span>
          ) : pagination ? (
            <span className="section-subtitle">
              {pagination.total.toLocaleString('en-US')}{' '}
              {pagination.total === 1 ? 'product' : 'products'} found
              {committedSearch ? ` for "${committedSearch}"` : ''}
            </span>
          ) : null}
        </div>
      </section>

      {loading ? (
        <section className="state-panel" aria-busy="true" aria-live="polite">
          <div className="spinner" aria-hidden="true" />
          <h3 className="panel-title">Loading Products</h3>
          <p className="section-subtitle">
            Fetching product listings from the moderation queue...
          </p>
        </section>
      ) : error ? (
        <section className="state-panel" role="alert">
          <h3 className="panel-title">Could Not Load Products</h3>
          <div className="banner banner--error">{error}</div>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => setReloadTick((prev) => prev + 1)}>
            Retry
          </button>
        </section>
      ) : products.length === 0 ? (
        <section className="state-panel">
          <h3 className="panel-title">No Matching Products</h3>
          <p className="section-subtitle">
            {hasActiveFilterOrSearch
              ? 'No products matched your selected status filter or search query.'
              : 'There are currently no products in the moderation queue.'}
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
                    <th>Product</th>
                    <th>Artisan / Shop</th>
                    <th>Category</th>
                    <th>Price (ETB)</th>
                    <th>Status</th>
                    <th>Created</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {products.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div className="product-cell-main">
                          <ProductThumbnail product={item} size="sm" />
                          <div className="product-cell-text">
                            <div className="cell-primary">{item.name}</div>
                            <div className="cell-secondary">{item.slug}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className="cell-primary">
                          {item.artisan?.business_name || 'Unknown shop'}
                        </div>
                        <div className="cell-secondary">
                          {item.artisan?.owner?.full_name || 'Unknown artisan'}
                        </div>
                      </td>
                      <td>
                        <div>{item.category?.name || 'Uncategorized'}</div>
                      </td>
                      <td>
                        <div className="cell-primary">
                          {formatPriceEtb(item.base_price_etb)}
                        </div>
                      </td>
                      <td>
                        <ProductStatusBadge status={item.status} />
                      </td>
                      <td>
                        <div className="cell-primary">
                          {formatDate(item.created_at)}
                        </div>
                        <div className="cell-secondary">
                          Updated {formatDate(item.updated_at)}
                        </div>
                      </td>
                      <td>
                        <Link
                          to={`/products/${item.id}`}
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
            {products.map((item) => (
              <article key={item.id} className="queue-mobile-card">
                <div className="queue-mobile-card-top">
                  <div className="product-cell-main">
                    <ProductThumbnail product={item} size="md" />
                    <div className="product-cell-text">
                      <div className="cell-primary">{item.name}</div>
                      <div className="cell-secondary">
                        {item.artisan?.business_name || 'Unknown shop'}
                      </div>
                    </div>
                  </div>
                  <ProductStatusBadge status={item.status} />
                </div>

                <div className="detail-list">
                  <div className="detail-row">
                    <span className="detail-label">Artisan</span>
                    <span className="detail-value">
                      {item.artisan?.owner?.full_name || 'Unknown artisan'}
                    </span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Category</span>
                    <span className="detail-value">
                      {item.category?.name || 'Uncategorized'}
                    </span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Price</span>
                    <span className="detail-value">
                      {formatPriceEtb(item.base_price_etb)}
                    </span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Created</span>
                    <span className="detail-value">
                      {formatDate(item.created_at)}
                    </span>
                  </div>
                </div>

                <div className="actions-row" style={{ marginTop: 4 }}>
                  <Link
                    to={`/products/${item.id}`}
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
                {pagination.total === 1 ? 'product' : 'products'}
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
