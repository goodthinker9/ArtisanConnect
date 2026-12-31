import { useCallback, useEffect, useState } from 'react';

import { AdminShell } from '../components/AdminShell';
import {
  formatAdminReviewError,
  listAdminReviews,
  updateAdminReviewVisibility,
} from '../services/reviewsApi';
import {
  AdminReviewRecord,
  ReviewVisibilityFilter,
} from '../types/review';

const PAGE_LIMIT = 10;

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function renderStars(rating: number): string {
  const filled = Math.max(0, Math.min(5, Math.round(rating)));
  return `${'★'.repeat(filled)}${'☆'.repeat(5 - filled)}`;
}

export function ReviewsPage() {
  const [reviews, setReviews] = useState<AdminReviewRecord[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);

  const [visibility, setVisibility] = useState<ReviewVisibilityFilter>('all');
  const [ratingFilter, setRatingFilter] = useState<string>('all');
  const [productIdInput, setProductIdInput] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [confirmHideReview, setConfirmHideReview] = useState<AdminReviewRecord | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadReviews = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const res = await listAdminReviews(
          {
            page,
            limit: PAGE_LIMIT,
            visibility,
            rating: ratingFilter === 'all' ? undefined : Number(ratingFilter),
            product_id: productIdInput.trim() || undefined,
            search: debouncedSearch || undefined,
          },
          signal
        );
        if (signal?.aborted) return;
        setReviews(res.reviews);
        setTotal(res.pagination.total);
        setTotalPages(res.pagination.total_pages);
      } catch (err) {
        if (signal?.aborted) return;
        setError(formatAdminReviewError(err));
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [debouncedSearch, page, productIdInput, ratingFilter, visibility]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadReviews(controller.signal);
    return () => controller.abort();
  }, [loadReviews]);

  const handleToggleVisibility = async (review: AdminReviewRecord, nextVisible: boolean) => {
    if (mutatingId) return;
    setMutatingId(review.id);
    setFeedback(null);
    setError(null);
    setConfirmHideReview(null);

    try {
      await updateAdminReviewVisibility(review.id, nextVisible);
      setFeedback(
        nextVisible
          ? `Review on "${review.product_name}" has been restored and is now visible.`
          : `Review on "${review.product_name}" has been hidden from the public catalog.`
      );
      await loadReviews();
    } catch (err) {
      setError(formatAdminReviewError(err));
    } finally {
      setMutatingId(null);
    }
  };

  return (
    <AdminShell title="Review Moderation">
      <div className="page-stack">
        <section className="card">
          <div className="section-header">
            <div>
              <h2 className="card-title">Customer Product Reviews</h2>
              <p className="muted-text">
                Inspect verified-purchase reviews, hide inappropriate content, or restore hidden reviews.
              </p>
            </div>
            <span className="pill pill--neutral">
              {total} {total === 1 ? 'review' : 'reviews'}
            </span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: '0.75rem',
              marginTop: '1rem',
            }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              <span className="muted-text">Visibility</span>
              <select
                aria-label="Filter by visibility"
                value={visibility}
                onChange={(e) => {
                  setVisibility(e.target.value as ReviewVisibilityFilter);
                  setPage(1);
                }}>
                <option value="all">All</option>
                <option value="visible">Visible</option>
                <option value="hidden">Hidden</option>
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              <span className="muted-text">Rating</span>
              <select
                aria-label="Filter by rating"
                value={ratingFilter}
                onChange={(e) => {
                  setRatingFilter(e.target.value);
                  setPage(1);
                }}>
                <option value="all">All ratings</option>
                <option value="5">5 stars</option>
                <option value="4">4 stars</option>
                <option value="3">3 stars</option>
                <option value="2">2 stars</option>
                <option value="1">1 star</option>
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              <span className="muted-text">Product ID (UUID)</span>
              <input
                type="text"
                aria-label="Filter by product ID"
                placeholder="Optional product UUID"
                value={productIdInput}
                onChange={(e) => {
                  setProductIdInput(e.target.value);
                  setPage(1);
                }}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              <span className="muted-text">Search</span>
              <input
                type="search"
                aria-label="Search reviews"
                placeholder="Product, text, or reviewer"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />
            </label>
          </div>
        </section>

        {feedback ? (
          <div className="alert alert--success" role="status">
            {feedback}
          </div>
        ) : null}

        {error ? (
          <div className="alert alert--error" role="alert">
            <span>{error}</span>
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              style={{ marginLeft: '0.75rem' }}
              onClick={() => void loadReviews()}>
              Retry
            </button>
          </div>
        ) : null}

        <section className="card">
          {loading ? (
            <p className="muted-text">Loading reviews...</p>
          ) : reviews.length === 0 ? (
            <p className="muted-text">No reviews match the current filters.</p>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Reviewer</th>
                    <th>Rating</th>
                    <th>Review</th>
                    <th>Status</th>
                    <th>Created</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {reviews.map((review) => {
                    const isBusy = mutatingId === review.id;
                    return (
                      <tr key={review.id}>
                        <td>
                          <strong>{review.product_name}</strong>
                          {review.order_reference ? (
                            <div className="muted-text">{review.order_reference}</div>
                          ) : null}
                        </td>
                        <td>{review.reviewer_name}</td>
                        <td aria-label={`${review.rating} out of 5 stars`}>
                          <span style={{ color: '#C7933B', whiteSpace: 'nowrap' }}>
                            {renderStars(review.rating)}
                          </span>{' '}
                          ({review.rating}/5)
                        </td>
                        <td style={{ maxWidth: '340px' }}>
                          {review.title ? <div><strong>{review.title}</strong></div> : null}
                          <div className="muted-text">
                            {review.comment ?? 'No comment provided.'}
                          </div>
                        </td>
                        <td>
                          <span
                            className={`pill ${
                              review.is_visible ? 'pill--forest' : 'pill--danger'
                            }`}>
                            {review.is_visible ? 'Visible' : 'Hidden'}
                          </span>
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {formatDate(review.created_at)}
                        </td>
                        <td>
                          {review.is_visible ? (
                            <button
                              type="button"
                              className="btn btn--danger btn--sm"
                              disabled={isBusy}
                              onClick={() => setConfirmHideReview(review)}>
                              {isBusy ? 'Hiding...' : 'Hide Review'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn btn--secondary btn--sm"
                              disabled={isBusy}
                              onClick={() => void handleToggleVisibility(review, true)}>
                              {isBusy ? 'Restoring...' : 'Restore Review'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {totalPages > 1 ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginTop: '1rem',
                gap: '0.75rem',
              }}>
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}>
                Previous
              </button>
              <span className="muted-text">
                Page {page} of {totalPages}
              </span>
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                disabled={page >= totalPages || loading}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
                Next
              </button>
            </div>
          ) : null}
        </section>
      </div>

      {confirmHideReview ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="hide-review-title">
          <div className="modal-card">
            <h3 id="hide-review-title" className="card-title">
              Hide Review?
            </h3>
            <p className="muted-text">
              This will hide the {confirmHideReview.rating}-star review on{' '}
              <strong>{confirmHideReview.product_name}</strong> from the public catalog and
              exclude it from the product&apos;s rating average. You can restore it at any time.
            </p>
            <div
              style={{
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '0.5rem',
                marginTop: '1rem',
              }}>
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                disabled={mutatingId === confirmHideReview.id}
                onClick={() => setConfirmHideReview(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn--danger btn--sm"
                disabled={mutatingId === confirmHideReview.id}
                onClick={() => void handleToggleVisibility(confirmHideReview, false)}>
                {mutatingId === confirmHideReview.id ? 'Hiding...' : 'Confirm Hide'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </AdminShell>
  );
}
