import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { AdminShell } from '../components/AdminShell';
import {
  CategoryFormDialog,
  CategoryFormSubmitPayload,
} from '../components/CategoryFormDialog';
import { TibebStrip } from '../components/TibebStrip';
import {
  createAdminCategory,
  deactivateAdminCategory,
  formatCategoryError,
  listAdminCategories,
  updateAdminCategory,
} from '../services/categoriesApi';
import {
  AdminCategoriesResponse,
  AdminCategoryRecord,
  CategoryStatusFilter,
} from '../types/category';

const PAGE_SIZE = 20;

const FILTER_OPTIONS: Array<{
  value: CategoryStatusFilter;
  label: string;
}> = [
  { value: 'all', label: 'All Categories' },
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
];

type BannerState =
  | {
      kind: 'success' | 'error';
      text: string;
    }
  | null;

function parseStatusFilter(value: string | null): CategoryStatusFilter {
  if (value === 'active' || value === 'inactive') {
    return value;
  }
  return 'all';
}

function parsePageParam(value: string | null): number {
  if (!value || !/^\d+$/.test(value)) {
    return 1;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
}

function buildSearchParams(
  status: CategoryStatusFilter,
  page: number
): URLSearchParams {
  const next = new URLSearchParams();
  if (status !== 'all') {
    next.set('status', status);
  }
  if (page > 1) {
    next.set('page', String(page));
  }
  return next;
}

function toIsActiveParam(status: CategoryStatusFilter): boolean | undefined {
  if (status === 'active') {
    return true;
  }
  if (status === 'inactive') {
    return false;
  }
  return undefined;
}

interface DeactivateCategoryDialogProps {
  category: AdminCategoryRecord | null;
  submitting: boolean;
  apiError: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

function DeactivateCategoryDialog({
  category,
  submitting,
  apiError,
  onCancel,
  onConfirm,
}: DeactivateCategoryDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!category) {
      return;
    }

    const focusTimer = window.setTimeout(() => {
      cancelButtonRef.current?.focus();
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
  }, [category, submitting, onCancel]);

  if (!category) {
    return null;
  }

  return (
    <div
      className="preview-modal-backdrop"
      role="presentation"
      onClick={() => {
        if (!submitting) {
          onCancel();
        }
      }}>
      <div
        className="moderation-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        onClick={(event) => event.stopPropagation()}>
        <div className="preview-modal-header">
          <div>
            <h2 id={titleId} className="preview-modal-title">
              Deactivate &ldquo;{category.name}&rdquo;?
            </h2>
            <p id={descriptionId} className="preview-modal-subtitle">
              Soft deactivation preserves catalog history and linked products.
            </p>
          </div>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={onCancel}
            disabled={submitting}>
            Close
          </button>
        </div>

        <div className="moderation-modal-body">
          <div className="moderation-consequence">
            <p>
              Deactivating this category sets <code>is_active = false</code> without
              deleting the record:
            </p>
            <ul>
              <li>It will be hidden from the public marketplace catalog.</li>
              <li>Artisans will no longer be able to submit new products under this category.</li>
              <li>Existing product category references remain intact and can be restored anytime by activating it again.</li>
            </ul>
          </div>

          {apiError ? (
            <p className="field-error" role="alert">
              {apiError}
            </p>
          ) : null}
        </div>

        <div className="moderation-modal-footer">
          <button
            ref={cancelButtonRef}
            type="button"
            className="btn btn--secondary"
            onClick={onCancel}
            disabled={submitting}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn--danger"
            onClick={onConfirm}
            disabled={submitting}>
            {submitting ? 'Deactivating...' : 'Confirm Deactivate'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function CategoriesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const statusFilter = parseStatusFilter(searchParams.get('status'));
  const currentPage = parsePageParam(searchParams.get('page'));

  const [data, setData] = useState<AdminCategoriesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingCategory, setEditingCategory] =
    useState<AdminCategoryRecord | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [deactivateTarget, setDeactivateTarget] =
    useState<AdminCategoryRecord | null>(null);
  const [deactivateError, setDeactivateError] = useState<string | null>(null);

  const [activatingId, setActivatingId] = useState<string | null>(null);
  const [mutating, setMutating] = useState(false);
  const [banner, setBanner] = useState<BannerState>(null);

  const mountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const listAbortRef = useRef<AbortController | null>(null);
  const actionAbortRef = useRef<AbortController | null>(null);
  const actionInFlightRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      listAbortRef.current?.abort();
      actionAbortRef.current?.abort();
    };
  }, []);

  const fetchCategories = useCallback(async () => {
    listAbortRef.current?.abort();
    const controller = new AbortController();
    listAbortRef.current = controller;
    const seq = ++requestSeqRef.current;

    setLoading(true);
    setError(null);

    try {
      const result = await listAdminCategories(
        {
          page: currentPage,
          limit: PAGE_SIZE,
          is_active: toIsActiveParam(statusFilter),
        },
        controller.signal
      );

      if (!mountedRef.current || seq !== requestSeqRef.current) {
        return;
      }

      if (
        result.pagination.total_pages > 0 &&
        currentPage > result.pagination.total_pages
      ) {
        setSearchParams(
          buildSearchParams(statusFilter, result.pagination.total_pages),
          { replace: true }
        );
        return;
      }

      setData(result);
    } catch (fetchError) {
      if (controller.signal.aborted || !mountedRef.current || seq !== requestSeqRef.current) {
        return;
      }
      setError(formatCategoryError(fetchError));
    } finally {
      if (mountedRef.current && seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [currentPage, statusFilter, setSearchParams]);

  useEffect(() => {
    void fetchCategories();
  }, [fetchCategories]);

  const handleFilterChange = (nextStatus: CategoryStatusFilter) => {
    setSearchParams(buildSearchParams(nextStatus, 1));
  };

  const handlePageChange = (nextPage: number) => {
    if (nextPage < 1) {
      return;
    }
    setSearchParams(buildSearchParams(statusFilter, nextPage));
  };

  const openCreateDialog = () => {
    if (actionInFlightRef.current) {
      return;
    }
    setEditingCategory(null);
    setFormError(null);
    setFormOpen(true);
  };

  const openEditDialog = (category: AdminCategoryRecord) => {
    if (actionInFlightRef.current) {
      return;
    }
    setEditingCategory(category);
    setFormError(null);
    setFormOpen(true);
  };

  const closeFormDialog = () => {
    if (actionInFlightRef.current) {
      return;
    }
    setFormOpen(false);
    setEditingCategory(null);
    setFormError(null);
  };

  const handleFormSubmit = async (payload: CategoryFormSubmitPayload) => {
    if (actionInFlightRef.current) {
      return;
    }

    actionInFlightRef.current = true;
    setMutating(true);
    setFormError(null);

    actionAbortRef.current?.abort();
    const controller = new AbortController();
    actionAbortRef.current = controller;

    try {
      if (payload.mode === 'create') {
        const created = await createAdminCategory(payload.data, controller.signal);
        if (!mountedRef.current) {
          return;
        }
        setFormOpen(false);
        setEditingCategory(null);
        setBanner({
          kind: 'success',
          text: `Category "${created.name}" was created (${created.is_active ? 'active' : 'inactive'}).`,
        });
      } else {
        const updated = await updateAdminCategory(
          payload.categoryId,
          payload.data,
          controller.signal
        );
        if (!mountedRef.current) {
          return;
        }
        setFormOpen(false);
        setEditingCategory(null);
        setBanner({
          kind: 'success',
          text: `Category "${updated.name}" was updated.`,
        });
      }

      void fetchCategories();
    } catch (submitError) {
      if (controller.signal.aborted || !mountedRef.current) {
        return;
      }
      setFormError(formatCategoryError(submitError));
    } finally {
      actionInFlightRef.current = false;
      if (mountedRef.current) {
        setMutating(false);
      }
    }
  };

  const openDeactivateDialog = (category: AdminCategoryRecord) => {
    if (actionInFlightRef.current) {
      return;
    }
    setDeactivateError(null);
    setDeactivateTarget(category);
  };

  const closeDeactivateDialog = () => {
    if (actionInFlightRef.current) {
      return;
    }
    setDeactivateTarget(null);
    setDeactivateError(null);
  };

  const handleConfirmDeactivate = async () => {
    if (!deactivateTarget || actionInFlightRef.current) {
      return;
    }

    actionInFlightRef.current = true;
    setMutating(true);
    setDeactivateError(null);

    actionAbortRef.current?.abort();
    const controller = new AbortController();
    actionAbortRef.current = controller;

    try {
      const result = await deactivateAdminCategory(
        deactivateTarget.id,
        controller.signal
      );
      if (!mountedRef.current) {
        return;
      }
      setDeactivateTarget(null);
      setBanner({
        kind: 'success',
        text: `Category "${result.category.name}" has been deactivated.`,
      });
      void fetchCategories();
    } catch (deactivateErr) {
      if (controller.signal.aborted || !mountedRef.current) {
        return;
      }
      setDeactivateError(formatCategoryError(deactivateErr));
    } finally {
      actionInFlightRef.current = false;
      if (mountedRef.current) {
        setMutating(false);
      }
    }
  };

  const handleActivateCategory = async (category: AdminCategoryRecord) => {
    if (actionInFlightRef.current) {
      return;
    }

    actionInFlightRef.current = true;
    setMutating(true);
    setActivatingId(category.id);

    actionAbortRef.current?.abort();
    const controller = new AbortController();
    actionAbortRef.current = controller;

    try {
      const updated = await updateAdminCategory(
        category.id,
        { is_active: true },
        controller.signal
      );
      if (!mountedRef.current) {
        return;
      }
      setBanner({
        kind: 'success',
        text: `Category "${updated.name}" is now active.`,
      });
      void fetchCategories();
    } catch (activateErr) {
      if (controller.signal.aborted || !mountedRef.current) {
        return;
      }
      setBanner({
        kind: 'error',
        text: formatCategoryError(activateErr),
      });
    } finally {
      actionInFlightRef.current = false;
      if (mountedRef.current) {
        setActivatingId(null);
        setMutating(false);
      }
    }
  };

  const categories = data?.categories ?? [];
  const pagination = data?.pagination;
  const totalPages = pagination?.total_pages ?? 0;

  return (
    <AdminShell title="Marketplace Categories">
      <section className="hero-card">
        <TibebStrip />
        <div className="hero-content categories-hero-content">
          <div>
            <span className="eyebrow">Catalog Taxonomy</span>
            <h2 className="hero-title">Marketplace Categories</h2>
            <p className="hero-description">
              Create, update, reorder, and safely deactivate categories without breaking
              existing artisan product records.
            </p>
          </div>
          <div className="hero-actions">
            <button
              type="button"
              className="btn btn--primary"
              onClick={openCreateDialog}
              disabled={mutating}>
              Create Category
            </button>
          </div>
        </div>
      </section>

      {banner ? (
        <div
          className={`banner ${
            banner.kind === 'success' ? 'banner--success' : 'banner--error'
          } banner--dismissible`}
          role={banner.kind === 'error' ? 'alert' : 'status'}>
          <span>{banner.text}</span>
          <button
            type="button"
            className="banner-dismiss-btn"
            onClick={() => setBanner(null)}
            aria-label="Dismiss message">
            Dismiss
          </button>
        </div>
      ) : null}

      <section
        className="queue-toolbar categories-toolbar"
        aria-label="Category filters and refresh">
        <div className="categories-toolbar-row">
          <div
            className="filter-tabs categories-filter-tabs"
            role="tablist"
            aria-label="Category status filter">
            {FILTER_OPTIONS.map((option) => {
              const active = statusFilter === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`filter-tab ${active ? 'filter-tab--active' : ''}`}
                  onClick={() => handleFilterChange(option.value)}>
                  {option.label}
                </button>
              );
            })}
          </div>

          <div className="categories-toolbar-actions">
            {pagination ? (
              <span className="categories-count-label">
                {pagination.total.toLocaleString('en-US')}{' '}
                {pagination.total === 1 ? 'category' : 'categories'}
              </span>
            ) : null}
            <button
              type="button"
              className="btn btn--secondary btn--sm categories-refresh-btn"
              onClick={() => void fetchCategories()}
              disabled={loading || mutating}>
              {loading ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>
        </div>
      </section>

      {loading && !data ? (
        <section className="state-panel" aria-live="polite">
          <h3 className="state-title">Loading marketplace categories...</h3>
          <p className="state-description">
            Fetching category records and display ordering from the backend.
          </p>
        </section>
      ) : error && !data ? (
        <section className="state-panel" role="alert">
          <h3 className="state-title">Unable to load categories</h3>
          <p className="state-description">{error}</p>
          <div className="actions-row" style={{ marginTop: 14 }}>
            <button
              type="button"
              className="btn btn--primary btn--sm"
              onClick={() => void fetchCategories()}>
              Retry
            </button>
          </div>
        </section>
      ) : (
        <>
          {error ? (
            <div className="banner banner--error" role="alert">
              <span>Failed to refresh categories: {error}</span>
            </div>
          ) : null}

          {categories.length === 0 ? (
            <section className="state-panel">
              <h3 className="state-title">No categories found</h3>
              <p className="state-description">
                {statusFilter === 'all'
                  ? 'No marketplace categories exist yet. Create your first category to enable product submissions.'
                  : `There are no ${statusFilter} categories matching this filter.`}
              </p>
              <div className="actions-row" style={{ marginTop: 14 }}>
                <button
                  type="button"
                  className="btn btn--primary btn--sm"
                  onClick={openCreateDialog}
                  disabled={mutating}>
                  Create Category
                </button>
                {statusFilter !== 'all' ? (
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    onClick={() => handleFilterChange('all')}>
                    Show All Categories
                  </button>
                ) : null}
              </div>
            </section>
          ) : (
            <section className="queue-table-card">
              <div className="queue-table-wrap">
                <table className="queue-table">
                  <thead>
                    <tr>
                      <th>Category</th>
                      <th>Slug</th>
                      <th>Icon Name</th>
                      <th>Display Order</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {categories.map((category) => {
                      const isActivatingThis = activatingId === category.id;
                      return (
                        <tr key={category.id}>
                          <td>
                            <div className="cell-primary">{category.name}</div>
                            {category.description ? (
                              <div className="cell-secondary category-desc-cell">
                                {category.description}
                              </div>
                            ) : (
                              <div className="cell-meta">No description</div>
                            )}
                          </td>
                          <td>
                            <code className="category-slug-code">{category.slug}</code>
                          </td>
                          <td>
                            {category.icon_name ? (
                              <span className="cell-secondary">{category.icon_name}</span>
                            ) : (
                              <span className="cell-meta">&mdash;</span>
                            )}
                          </td>
                          <td>
                            <span className="cell-primary">{category.display_order}</span>
                          </td>
                          <td>
                            <span
                              className={`pill ${
                                category.is_active ? 'pill--forest' : 'pill--neutral'
                              }`}>
                              {category.is_active ? 'Active' : 'Inactive'}
                            </span>
                          </td>
                          <td>
                            <div className="actions-row categories-row-actions">
                              <button
                                type="button"
                                className="btn btn--secondary btn--sm"
                                onClick={() => openEditDialog(category)}
                                disabled={mutating}>
                                Edit
                              </button>
                              {category.is_active ? (
                                <button
                                  type="button"
                                  className="btn btn--danger btn--sm"
                                  onClick={() => openDeactivateDialog(category)}
                                  disabled={mutating}>
                                  Deactivate
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="btn btn--primary btn--sm"
                                  onClick={() => void handleActivateCategory(category)}
                                  disabled={mutating}>
                                  {isActivatingThis ? 'Activating...' : 'Activate'}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="queue-mobile-list">
                {categories.map((category) => {
                  const isActivatingThis = activatingId === category.id;
                  return (
                    <article key={category.id} className="queue-mobile-card">
                      <div className="queue-mobile-card-top">
                        <div>
                          <h3 className="cell-primary">{category.name}</h3>
                          <code className="category-slug-code">{category.slug}</code>
                        </div>
                        <span
                          className={`pill ${
                            category.is_active ? 'pill--forest' : 'pill--neutral'
                          }`}>
                          {category.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </div>

                      {category.description ? (
                        <p className="cell-secondary category-desc-cell">
                          {category.description}
                        </p>
                      ) : null}

                      <dl className="detail-list">
                        <div className="detail-row">
                          <dt>Icon</dt>
                          <dd>{category.icon_name ?? '—'}</dd>
                        </div>
                        <div className="detail-row">
                          <dt>Display order</dt>
                          <dd>{category.display_order}</dd>
                        </div>
                      </dl>

                      <div className="actions-row categories-row-actions">
                        <button
                          type="button"
                          className="btn btn--secondary btn--sm"
                          onClick={() => openEditDialog(category)}
                          disabled={mutating}>
                          Edit
                        </button>
                        {category.is_active ? (
                          <button
                            type="button"
                            className="btn btn--danger btn--sm"
                            onClick={() => openDeactivateDialog(category)}
                            disabled={mutating}>
                            Deactivate
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn--primary btn--sm"
                            onClick={() => void handleActivateCategory(category)}
                            disabled={mutating}>
                            {isActivatingThis ? 'Activating...' : 'Activate'}
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>

              {pagination && totalPages > 1 ? (
                <div className="pagination-bar" aria-label="Categories pagination">
                  <span className="pagination-summary">
                    Page {pagination.page} of {totalPages} ({pagination.total} total)
                  </span>
                  <div className="pagination-buttons">
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      onClick={() => handlePageChange(pagination.page - 1)}
                      disabled={loading || pagination.page <= 1}>
                      Previous
                    </button>
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      onClick={() => handlePageChange(pagination.page + 1)}
                      disabled={loading || pagination.page >= totalPages}>
                      Next
                    </button>
                  </div>
                </div>
              ) : null}
            </section>
          )}
        </>
      )}

      <CategoryFormDialog
        open={formOpen}
        category={editingCategory}
        submitting={mutating && !deactivateTarget && activatingId === null}
        apiError={formError}
        onCancel={closeFormDialog}
        onSubmit={handleFormSubmit}
      />

      <DeactivateCategoryDialog
        category={deactivateTarget}
        submitting={mutating && deactivateTarget !== null}
        apiError={deactivateError}
        onCancel={closeDeactivateDialog}
        onConfirm={() => void handleConfirmDeactivate()}
      />
    </AdminShell>
  );
}
