import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';

import { AdminShell } from '../components/AdminShell';
import { ProductModerationDialog } from '../components/ProductModerationDialog';
import { ProductStatusBadge } from '../components/ProductStatusBadge';
import { TibebStrip } from '../components/TibebStrip';
import { VerificationStatusBadge } from '../components/VerificationStatusBadge';
import { ApiError } from '../lib/api';
import {
  approveAdminProduct,
  formatProductError,
  getAdminProduct,
  rejectAdminProduct,
} from '../services/productsApi';
import {
  AdminProductRecord,
  ProductModerationActionType,
  ProductModerationImage,
  ProductModerationStatus,
} from '../types/product';
import { VerificationStatus } from '../types/verification';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function formatDateTime(value: string | null | undefined): string {
  if (!value) return 'Unknown date';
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

function formatPriceEtb(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return '—';
  }
  return `ETB ${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatBytes(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) {
    return 'Unknown size';
  }
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function statusLabel(status: ProductModerationStatus | string): string {
  switch (status) {
    case 'draft':
      return 'Draft';
    case 'pending':
      return 'Pending';
    case 'published':
      return 'Published';
    case 'rejected':
      return 'Rejected';
    case 'archived':
      return 'Archived';
    default:
      return status;
  }
}

function decisionBadge(decision: string): { label: string; className: string } {
  switch (decision) {
    case 'approved':
      return { label: 'Approved', className: 'pill--forest' };
    case 'rejected':
      return { label: 'Rejected', className: 'pill--error' };
    default:
      return { label: decision, className: 'pill--neutral' };
  }
}

function normalizeJsonArrayToStrings(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];

  const result: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (trimmed.length > 0) {
        result.push(trimmed);
      }
      continue;
    }

    if (typeof item === 'number' || typeof item === 'boolean') {
      result.push(String(item));
      continue;
    }

    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const record = item as Record<string, unknown>;
      const label =
        typeof record.label === 'string'
          ? record.label.trim()
          : typeof record.name === 'string'
            ? record.name.trim()
            : typeof record.key === 'string'
              ? record.key.trim()
              : '';
      const val = record.value;

      if (label && val !== undefined && val !== null && typeof val !== 'object') {
        result.push(`${label}: ${String(val).trim()}`);
        continue;
      }

      const entries = Object.entries(record)
        .filter(([, v]) => v !== undefined && v !== null)
        .map(([k, v]) =>
          typeof v === 'object' ? `${k}: ${JSON.stringify(v)}` : `${k}: ${String(v)}`
        );
      if (entries.length > 0) {
        result.push(entries.join(', '));
      }
      continue;
    }

    if (item !== null && item !== undefined) {
      try {
        const serialized = JSON.stringify(item);
        if (serialized) result.push(serialized);
      } catch {
        // Ignore unserializable entries safely.
      }
    }
  }

  return result;
}

export function ProductDetailPage() {
  const { productId } = useParams<{ productId: string }>();
  const location = useLocation();

  const normalizedProductId = (productId ?? '').trim();
  const isValidProductId = UUID_REGEX.test(normalizedProductId);

  const rawReturnSearch = (location.state as { returnSearch?: unknown } | null)
    ?.returnSearch;
  const safeReturnSearch =
    typeof rawReturnSearch === 'string' && rawReturnSearch.startsWith('?')
      ? rawReturnSearch
      : '';
  const backToQueuePath = `/products${safeReturnSearch}`;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [product, setProduct] = useState<AdminProductRecord | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [selectedImageId, setSelectedImageId] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const [activeAction, setActiveAction] = useState<ProductModerationActionType | null>(
    null
  );
  const [submittingAction, setSubmittingAction] = useState(false);
  const [actionApiError, setActionApiError] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<{
    type: 'success' | 'warning';
    message: string;
  } | null>(null);

  const mountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const moderationAbortRef = useRef<AbortController | null>(null);
  const actionInFlightRef = useRef(false);
  const closePreviewBtnRef = useRef<HTMLButtonElement | null>(null);

  const loadProduct = useCallback(async () => {
    if (!isValidProductId) {
      if (mountedRef.current) {
        setProduct(null);
        setNotFound(true);
        setError('Invalid product identifier.');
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
      const result = await getAdminProduct(normalizedProductId, controller.signal);
      if (!mountedRef.current || seq !== requestSeqRef.current) {
        return;
      }

      setProduct(result);
      setFailedImages({});

      const defaultImg =
        result.images.find((img) => img.is_primary) ?? result.images[0] ?? null;
      setSelectedImageId(defaultImg ? defaultImg.id : null);
    } catch (err) {
      if (!mountedRef.current || seq !== requestSeqRef.current) {
        return;
      }
      setProduct(null);
      if (err instanceof ApiError && err.status === 404) {
        setNotFound(true);
        setError('This product listing was not found.');
      } else {
        setError(formatProductError(err));
      }
    } finally {
      if (mountedRef.current && seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [isValidProductId, normalizedProductId]);

  useEffect(() => {
    mountedRef.current = true;
    setPreviewOpen(false);
    setSelectedImageId(null);
    setFailedImages({});
    setActiveAction(null);
    setActionApiError(null);
    setActionBanner(null);
    void loadProduct();

    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      moderationAbortRef.current?.abort();
      actionInFlightRef.current = false;
    };
  }, [loadProduct, reloadTick]);

  useEffect(() => {
    if (!previewOpen) return undefined;
    const focusTimer = window.setTimeout(() => {
      closePreviewBtnRef.current?.focus();
    }, 0);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPreviewOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [previewOpen]);

  const sortedImages = useMemo<ProductModerationImage[]>(() => {
    if (!product || !Array.isArray(product.images)) return [];
    return [...product.images].sort((a, b) => {
      if (a.display_order !== b.display_order) {
        return a.display_order - b.display_order;
      }
      return a.created_at.localeCompare(b.created_at);
    });
  }, [product]);

  const activeImage = useMemo<ProductModerationImage | null>(() => {
    if (sortedImages.length === 0) return null;
    if (selectedImageId) {
      const match = sortedImages.find((img) => img.id === selectedImageId);
      if (match) return match;
    }
    return sortedImages.find((img) => img.is_primary) ?? sortedImages[0] ?? null;
  }, [selectedImageId, sortedImages]);

  const materials = useMemo(
    () => (product ? normalizeJsonArrayToStrings(product.materials) : []),
    [product]
  );

  const specifications = useMemo(
    () => (product ? normalizeJsonArrayToStrings(product.specifications) : []),
    [product]
  );

  const sortedOptions = useMemo(() => {
    if (!product || !Array.isArray(product.options)) return [];
    return [...product.options]
      .sort((a, b) => a.display_order - b.display_order)
      .map((opt) => ({
        ...opt,
        values: Array.isArray(opt.values)
          ? [...opt.values].sort((a, b) => a.display_order - b.display_order)
          : [],
      }));
  }, [product]);

  const sortedVariants = useMemo(() => {
    if (!product || !Array.isArray(product.variants)) return [];
    return [...product.variants].sort((a, b) => {
      if (a.is_default !== b.is_default) {
        return a.is_default ? -1 : 1;
      }
      return 0;
    });
  }, [product]);

  const handleRefresh = () => {
    if (submittingAction) return;
    setPreviewOpen(false);
    setActionBanner(null);
    setReloadTick((prev) => prev + 1);
  };

  const handleOpenModeration = (action: ProductModerationActionType) => {
    if (!product || product.status !== 'pending' || submittingAction) return;
    setPreviewOpen(false);
    setActionApiError(null);
    setActiveAction(action);
  };

  const handleCancelModeration = () => {
    if (submittingAction) return;
    setActiveAction(null);
    setActionApiError(null);
  };

  const handleConfirmModeration = async (payload: {
    rejection_reason?: string;
    review_notes?: string;
  }) => {
    if (!product || !activeAction || actionInFlightRef.current) {
      return;
    }

    if (product.status !== 'pending') {
      setActionApiError(
        `Moderation action cannot be submitted while product status is "${product.status}". Refresh and try again.`
      );
      return;
    }

    const targetProductId = product.id;
    const targetAction = activeAction;

    actionInFlightRef.current = true;
    setSubmittingAction(true);
    setActionApiError(null);

    moderationAbortRef.current?.abort();
    const controller = new AbortController();
    moderationAbortRef.current = controller;

    try {
      const updatedProduct =
        targetAction === 'approve'
          ? await approveAdminProduct(
              targetProductId,
              { review_notes: payload.review_notes },
              controller.signal
            )
          : await rejectAdminProduct(
              targetProductId,
              {
                rejection_reason: payload.rejection_reason ?? '',
                review_notes: payload.review_notes,
              },
              controller.signal
            );

      if (!mountedRef.current) return;

      // Cancel any older detail GET so stale responses cannot overwrite the authoritative result.
      abortRef.current?.abort();
      requestSeqRef.current += 1;

      setProduct(updatedProduct);
      setFailedImages({});
      setActiveAction(null);
      setActionApiError(null);
      setActionBanner({
        type: 'success',
        message:
          targetAction === 'approve'
            ? `"${updatedProduct.name}" was approved and published. Status and moderation history have been updated.`
            : `"${updatedProduct.name}" was rejected. Status and moderation history have been updated.`,
      });
    } catch (err) {
      if (!mountedRef.current) return;

      if (err instanceof ApiError && err.code === 'SELF_REVIEW_NOT_ALLOWED') {
        setActionApiError(
          'An administrator cannot approve or reject their own product listing.'
        );
        return;
      }

      if (err instanceof ApiError && err.code === 'INVALID_STATUS_TRANSITION') {
        abortRef.current?.abort();
        const refreshController = new AbortController();
        abortRef.current = refreshController;
        const seq = ++requestSeqRef.current;

        try {
          const refreshed = await getAdminProduct(
            targetProductId,
            refreshController.signal
          );
          if (!mountedRef.current || seq !== requestSeqRef.current) return;

          setProduct(refreshed);
          setFailedImages({});
          setActiveAction(null);
          setActionApiError(null);
          setActionBanner({
            type: 'warning',
            message: `This product's status changed before your decision could be applied (current status: ${statusLabel(
              refreshed.status
            )}). The latest product details have been loaded.`,
          });
        } catch {
          if (!mountedRef.current) return;
          setActionApiError(
            'This product status has changed and can no longer be moderated from the previous state. Close this dialog and click Refresh Details.'
          );
        }
        return;
      }

      setActionApiError(formatProductError(err));
    } finally {
      if (mountedRef.current) {
        setSubmittingAction(false);
      }
      actionInFlightRef.current = false;
    }
  };

  const markImageFailed = (imageId: string) => {
    setFailedImages((prev) => (prev[imageId] ? prev : { ...prev, [imageId]: true }));
  };

  return (
    <AdminShell title="Product Details">
      <div className="detail-top-nav">
        <nav className="breadcrumb-row" aria-label="Breadcrumb">
          <Link to={backToQueuePath} className="breadcrumb-link">
            Product Moderation
          </Link>
          <span aria-hidden="true">/</span>
          <span>Product Details</span>
        </nav>

        <div className="actions-row">
          <Link to={backToQueuePath} className="btn btn--secondary btn--sm">
            ← Back to Products
          </Link>
          <button
            type="button"
            className="btn btn--primary btn--sm"
            onClick={handleRefresh}
            disabled={loading || submittingAction || !isValidProductId}>
            {loading ? 'Refreshing...' : 'Refresh Details'}
          </button>
        </div>
      </div>

      {loading ? (
        <section className="state-panel" aria-busy="true" aria-live="polite">
          <div className="spinner" aria-hidden="true" />
          <h2 className="panel-title">Loading Product Details</h2>
          <p className="section-subtitle">
            Fetching product listing, images, variants, options, and moderation history...
          </p>
        </section>
      ) : error || !product ? (
        <section className="state-panel" role="alert">
          <h2 className="panel-title">
            {notFound ? 'Product Not Found' : 'Could Not Load Product'}
          </h2>
          <div className="banner banner--error">
            {error ?? 'Product details are unavailable.'}
          </div>
          <div className="actions-row">
            {!notFound && isValidProductId ? (
              <button
                type="button"
                className="btn btn--primary"
                onClick={handleRefresh}>
                Retry
              </button>
            ) : null}
            <Link to={backToQueuePath} className="btn btn--secondary">
              Back to Products
            </Link>
          </div>
        </section>
      ) : (
        <>
          {/* Hero Summary */}
          <section className="dashboard-hero" aria-labelledby="product-hero-title">
            <div className="dashboard-hero-top">
              <div>
                <p className="brand-overline">Product Review</p>
                <h2 id="product-hero-title" className="dashboard-title">
                  {product.name}
                </h2>
                <p className="section-subtitle" style={{ marginTop: 4 }}>
                  Slug: <code>{product.slug}</code> · Base Price:{' '}
                  <strong>{formatPriceEtb(product.base_price_etb)}</strong> · Category:{' '}
                  {product.category?.name || 'Uncategorized'}
                </p>
              </div>
              <div className="actions-row">
                <span className="pill pill--neutral">
                  {product.is_handmade ? 'Handmade' : 'Standard Craft'}
                </span>
                <ProductStatusBadge status={product.status} />
              </div>
            </div>

            <TibebStrip />

            {product.status === 'rejected' || product.rejection_reason?.trim() ? (
              <div className="banner banner--error" role="status">
                <strong>Rejection Reason:</strong>{' '}
                {product.rejection_reason?.trim() ||
                  'This product is rejected without a recorded rejection reason.'}
              </div>
            ) : null}

            {actionBanner ? (
              <div
                className={`banner ${
                  actionBanner.type === 'success' ? 'banner--success' : 'banner--warning'
                } banner--dismissible`}
                role="status">
                <span>{actionBanner.message}</span>
                <button
                  type="button"
                  className="banner-dismiss-btn"
                  onClick={() => setActionBanner(null)}
                  aria-label="Dismiss notification">
                  ×
                </button>
              </div>
            ) : null}

            <div className="moderation-actions-bar" aria-label="Product moderation actions">
              <div className="moderation-actions-copy">
                <strong>Moderation Actions</strong>
                <span className="section-subtitle">
                  {product.status === 'pending'
                    ? 'Review product details and photos, then approve to publish or reject with feedback.'
                    : `No moderation actions available while status is ${statusLabel(
                        product.status
                      )}. Only pending products can be approved or rejected.`}
                </span>
              </div>

              {product.status === 'pending' ? (
                <div className="actions-row">
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    onClick={() => handleOpenModeration('approve')}
                    disabled={loading || submittingAction}>
                    Approve Product
                  </button>
                  <button
                    type="button"
                    className="btn btn--danger btn--sm"
                    onClick={() => handleOpenModeration('reject')}
                    disabled={loading || submittingAction}>
                    Reject Product
                  </button>
                </div>
              ) : null}
            </div>
          </section>

          {/* Product Images Gallery */}
          <section className="panel" aria-labelledby="gallery-heading">
            <div className="section-header-row">
              <div>
                <h2 id="gallery-heading" className="panel-title">
                  Product Images ({sortedImages.length})
                </h2>
                <p className="section-subtitle">
                  Images ordered by display order. Click any thumbnail to inspect or enlarge.
                </p>
              </div>
              {activeImage && activeImage.image_url && !failedImages[activeImage.id] ? (
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={() => setPreviewOpen(true)}>
                  Enlarge Selected Image
                </button>
              ) : null}
            </div>

            {sortedImages.length === 0 ? (
              <div className="banner banner--warning">
                No product images have been uploaded for this listing yet.
              </div>
            ) : (
              <div className="product-gallery-layout">
                <div className="product-gallery-stage">
                  {activeImage ? (
                    <>
                      {activeImage.image_url && !failedImages[activeImage.id] ? (
                        <button
                          type="button"
                          className="product-stage-button"
                          onClick={() => setPreviewOpen(true)}
                          aria-label={`Enlarge image: ${activeImage.alt_text || product.name}`}>
                          <img
                            src={activeImage.image_url}
                            alt={activeImage.alt_text || product.name}
                            className="product-stage-image"
                            onError={() => markImageFailed(activeImage.id)}
                          />
                        </button>
                      ) : (
                        <div className="product-stage-fallback" role="status">
                          <p className="cell-primary">Image failed to load</p>
                          <p className="section-subtitle">
                            The image URL could not be loaded by the browser.
                          </p>
                        </div>
                      )}

                      <div className="product-stage-meta">
                        <div className="actions-row">
                          {activeImage.is_primary ? (
                            <span className="pill pill--forest">Primary Image</span>
                          ) : (
                            <span className="pill pill--neutral">
                              Display Order #{activeImage.display_order}
                            </span>
                          )}
                          <span className="cell-secondary">
                            {activeImage.mime_type || 'Unknown type'} ·{' '}
                            {formatBytes(activeImage.file_size_bytes)}
                          </span>
                        </div>
                        <p className="cell-secondary">
                          <strong>Alt text:</strong>{' '}
                          {activeImage.alt_text?.trim() || 'None provided'} · Uploaded{' '}
                          {formatDateTime(activeImage.created_at)}
                        </p>
                        {activeImage.image_url ? (
                          <div className="actions-row">
                            <a
                              href={activeImage.image_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn--secondary btn--sm">
                              Open Full Image in New Tab
                            </a>
                          </div>
                        ) : null}
                      </div>
                    </>
                  ) : null}
                </div>

                {sortedImages.length > 1 ? (
                  <div
                    className="product-gallery-thumbs"
                    role="list"
                    aria-label="Product image thumbnails">
                    {sortedImages.map((img, index) => {
                      const selected = activeImage?.id === img.id;
                      const broken = Boolean(failedImages[img.id]) || !img.image_url;

                      return (
                        <button
                          key={img.id}
                          type="button"
                          role="listitem"
                          onClick={() => setSelectedImageId(img.id)}
                          aria-pressed={selected}
                          aria-label={`View image ${index + 1}${
                            img.is_primary ? ' (primary)' : ''
                          }: ${img.alt_text || product.name}`}
                          className={`gallery-thumb-btn ${
                            selected ? 'gallery-thumb-btn--active' : ''
                          }`}>
                          {broken ? (
                            <span className="gallery-thumb-fallback">Broken img</span>
                          ) : (
                            <img
                              src={img.image_url}
                              alt={img.alt_text || `${product.name} thumbnail ${index + 1}`}
                              className="gallery-thumb-img"
                              loading="lazy"
                              onError={() => markImageFailed(img.id)}
                            />
                          )}
                          <span className="gallery-thumb-caption">
                            {img.is_primary ? 'Primary' : `#${img.display_order}`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            )}
          </section>

          {/* Product Details & Artisan/Owner Details */}
          <div className="dashboard-grid">
            <section className="panel" aria-labelledby="product-info-heading">
              <h2 id="product-info-heading" className="panel-title">
                Product Information &amp; Attributes
              </h2>

              <div className="detail-list">
                <div className="detail-row">
                  <span className="detail-label">Product Name</span>
                  <span className="detail-value">{product.name}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Slug</span>
                  <span className="detail-value">
                    <code>{product.slug}</code>
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Status</span>
                  <span className="detail-value">
                    <ProductStatusBadge status={product.status} />
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Category</span>
                  <span className="detail-value">
                    {product.category?.name || 'Uncategorized'}
                    {product.category?.slug ? ` (${product.category.slug})` : ''}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Base Price</span>
                  <span className="detail-value">
                    {formatPriceEtb(product.base_price_etb)}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Origin Region</span>
                  <span className="detail-value">
                    {product.origin_region || 'Not specified'}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Handmade</span>
                  <span className="detail-value">
                    {product.is_handmade ? 'Yes' : 'No'}
                  </span>
                </div>
                {product.published_at ? (
                  <div className="detail-row">
                    <span className="detail-label">Published At</span>
                    <span className="detail-value">
                      {formatDateTime(product.published_at)}
                    </span>
                  </div>
                ) : null}
                <div className="detail-row">
                  <span className="detail-label">Created</span>
                  <span className="detail-value">
                    {formatDateTime(product.created_at)}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Last Updated</span>
                  <span className="detail-value">
                    {formatDateTime(product.updated_at)}
                  </span>
                </div>
              </div>

              <div className="field-group">
                <span className="detail-label">Description</span>
                <div className="bio-box">
                  {product.description?.trim() || 'No description provided.'}
                </div>
              </div>

              {product.craftsmanship?.trim() ? (
                <div className="field-group">
                  <span className="detail-label">Craftsmanship</span>
                  <div className="bio-box">{product.craftsmanship}</div>
                </div>
              ) : null}

              <div className="field-group">
                <span className="detail-label">Materials ({materials.length})</span>
                {materials.length > 0 ? (
                  <div className="reasons-list">
                    {materials.map((material, idx) => (
                      <span key={`mat-${idx}`} className="pill pill--neutral">
                        {material}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="section-subtitle">No materials listed.</p>
                )}
              </div>

              <div className="field-group">
                <span className="detail-label">
                  Specifications ({specifications.length})
                </span>
                {specifications.length > 0 ? (
                  <ul className="specs-list">
                    {specifications.map((spec, idx) => (
                      <li key={`spec-${idx}`}>{spec}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="section-subtitle">No specifications listed.</p>
                )}
              </div>
            </section>

            <section className="panel" aria-labelledby="artisan-info-heading">
              <div className="section-header-row">
                <h2 id="artisan-info-heading" className="panel-title">
                  Artisan &amp; Owner Details
                </h2>
                {product.artisan?.id ? (
                  <Link
                    to={`/verifications/${product.artisan.id}`}
                    className="btn btn--secondary btn--sm">
                    View Artisan Verification
                  </Link>
                ) : null}
              </div>

              <div className="detail-list">
                <div className="detail-row">
                  <span className="detail-label">Business / Shop Name</span>
                  <span className="detail-value">
                    {product.artisan?.business_name || 'Unknown shop'}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Shop Slug</span>
                  <span className="detail-value">
                    <code>{product.artisan?.slug || '—'}</code>
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Artisan Verification</span>
                  <span className="detail-value">
                    {product.artisan?.verification_status ? (
                      <VerificationStatusBadge
                        status={product.artisan.verification_status as VerificationStatus}
                      />
                    ) : (
                      'Unknown'
                    )}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Owner Full Name</span>
                  <span className="detail-value">
                    {product.artisan?.owner?.full_name || 'Unknown'}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Owner Email</span>
                  <span className="detail-value">
                    {product.artisan?.owner?.email || 'Unknown'}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Owner Role</span>
                  <span className="detail-value">
                    {product.artisan?.owner?.role || 'Unknown'}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Owner Account Status</span>
                  <span className="detail-value">
                    {product.artisan?.owner?.account_status || 'Unknown'}
                  </span>
                </div>
              </div>

              {/* Read-Only Default Variant Snapshot */}
              <div className="field-group" style={{ marginTop: 4 }}>
                <span className="detail-label">Default Variant (Read-Only)</span>
                {product.default_variant ? (
                  <div className="default-variant-box">
                    <div className="detail-list">
                      <div className="detail-row">
                        <span className="detail-label">Title</span>
                        <span className="detail-value">
                          {product.default_variant.title}
                        </span>
                      </div>
                      <div className="detail-row">
                        <span className="detail-label">Price</span>
                        <span className="detail-value">
                          {formatPriceEtb(product.default_variant.price_etb)}
                        </span>
                      </div>
                      <div className="detail-row">
                        <span className="detail-label">Stock Quantity</span>
                        <span className="detail-value">
                          {product.default_variant.stock_quantity}
                        </span>
                      </div>
                      <div className="detail-row">
                        <span className="detail-label">Availability</span>
                        <span className="detail-value">
                          <span
                            className={`pill ${
                              product.default_variant.is_available
                                ? 'pill--forest'
                                : 'pill--neutral'
                            }`}>
                            {product.default_variant.is_available
                              ? 'Available'
                              : 'Unavailable'}
                          </span>
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="section-subtitle">No default variant returned.</p>
                )}
              </div>
            </section>
          </div>

          {/* Variants & Options (Read-Only) */}
          <section className="panel" aria-labelledby="variants-options-heading">
            <div>
              <h2 id="variants-options-heading" className="panel-title">
                Variants &amp; Product Options (Read-Only)
              </h2>
              <p className="section-subtitle">
                Variant pricing, stock counts, and option selections configured by the artisan.
              </p>
            </div>

            <div className="field-group">
              <span className="detail-label">
                Product Variants ({sortedVariants.length})
              </span>
              {sortedVariants.length === 0 ? (
                <div className="banner banner--info">
                  No product variants returned for this listing.
                </div>
              ) : (
                <div className="variants-table-wrap">
                  <table className="queue-table variants-table">
                    <thead>
                      <tr>
                        <th>Variant Title</th>
                        <th>Role</th>
                        <th>Price (ETB)</th>
                        <th>Stock Quantity</th>
                        <th>Availability</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortedVariants.map((variant) => (
                        <tr key={variant.id}>
                          <td>
                            <div className="cell-primary">{variant.title}</div>
                          </td>
                          <td>
                            {variant.is_default ? (
                              <span className="pill pill--forest">Default</span>
                            ) : (
                              <span className="pill pill--neutral">Standard</span>
                            )}
                          </td>
                          <td>{formatPriceEtb(variant.price_etb)}</td>
                          <td>{variant.stock_quantity}</td>
                          <td>
                            <span
                              className={`pill ${
                                variant.is_available ? 'pill--forest' : 'pill--error'
                              }`}>
                              {variant.is_available ? 'Available' : 'Unavailable'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="field-group">
              <span className="detail-label">
                Product Options ({sortedOptions.length})
              </span>
              {sortedOptions.length === 0 ? (
                <p className="section-subtitle">No configurable product options.</p>
              ) : (
                <div className="options-grid">
                  {sortedOptions.map((option) => (
                    <article key={option.id} className="option-card">
                      <div className="review-item-header">
                        <span className="cell-primary">{option.name}</span>
                        <span
                          className={`pill ${
                            option.is_required ? 'pill--terracotta' : 'pill--neutral'
                          }`}>
                          {option.is_required ? 'Required' : 'Optional'}
                        </span>
                      </div>

                      {option.values.length > 0 ? (
                        <div className="reasons-list" aria-label={`${option.name} values`}>
                          {option.values.map((val) => (
                            <span key={val.id} className="pill pill--neutral">
                              {val.value}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="section-subtitle">No values defined.</p>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Moderation History (Read-Only) */}
          <section className="panel" aria-labelledby="product-history-heading">
            <div>
              <h2 id="product-history-heading" className="panel-title">
                Moderation History ({product.moderation_history.length})
              </h2>
              <p className="section-subtitle">
                Audit log of product moderation decisions recorded by administrators.
              </p>
            </div>

            {product.moderation_history.length === 0 ? (
              <div className="banner banner--info">
                No moderation history exists yet for this product.
              </div>
            ) : (
              <div className="reviews-list">
                {product.moderation_history.map((entry) => {
                  const badge = decisionBadge(entry.decision);

                  return (
                    <article key={entry.id} className="review-item">
                      <div className="review-item-header">
                        <div className="actions-row">
                          <span className={`pill ${badge.className}`}>{badge.label}</span>
                          <span className="review-meta-line">
                            From {statusLabel(entry.previous_status)}
                          </span>
                        </div>
                        <span className="review-meta-line">
                          {formatDateTime(entry.created_at)}
                        </span>
                      </div>

                      <div className="review-meta-line">
                        Reviewer ID: <code>{entry.reviewer_id}</code>
                      </div>

                      {entry.rejection_reason?.trim() ? (
                        <div className="banner banner--error">
                          <strong>Rejection Reason:</strong> {entry.rejection_reason}
                        </div>
                      ) : null}

                      {entry.review_notes?.trim() ? (
                        <p className="review-notes-text">{entry.review_notes}</p>
                      ) : (
                        <p className="section-subtitle">No review notes recorded.</p>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {/* Enlarged Image Preview Modal */}
      {previewOpen && activeImage ? (
        <div
          className="preview-modal-backdrop"
          onClick={() => setPreviewOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="product-preview-modal-title">
          <div className="preview-modal" onClick={(e) => e.stopPropagation()}>
            <div className="preview-modal-header">
              <div>
                <h3 id="product-preview-modal-title" className="panel-title">
                  {product?.name} — Image #{activeImage.display_order}
                </h3>
                <p className="section-subtitle">
                  {activeImage.alt_text?.trim() || 'No alt text'} ·{' '}
                  {activeImage.mime_type || 'Unknown type'} ·{' '}
                  {formatBytes(activeImage.file_size_bytes)}
                </p>
              </div>
              <button
                ref={closePreviewBtnRef}
                type="button"
                className="btn btn--secondary btn--sm"
                onClick={() => setPreviewOpen(false)}>
                Close
              </button>
            </div>

            <div className="preview-modal-body">
              {activeImage.image_url && !failedImages[activeImage.id] ? (
                <>
                  <img
                    src={activeImage.image_url}
                    alt={activeImage.alt_text || product?.name || 'Product image'}
                    className="preview-image"
                    onError={() => markImageFailed(activeImage.id)}
                  />
                  <a
                    href={activeImage.image_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn--secondary btn--sm">
                    Open Full Image in New Tab
                  </a>
                </>
              ) : (
                <div className="banner banner--error">
                  Could not display image preview. The image URL failed to load or is
                  unavailable.
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      <ProductModerationDialog
        action={activeAction}
        productName={product?.name ?? ''}
        artisanName={
          product?.artisan?.business_name ||
          product?.artisan?.owner?.full_name ||
          'Unknown artisan'
        }
        imageCount={sortedImages.length}
        submitting={submittingAction}
        apiError={actionApiError}
        onCancel={handleCancelModeration}
        onConfirm={(payload) => void handleConfirmModeration(payload)}
      />
    </AdminShell>
  );
}
