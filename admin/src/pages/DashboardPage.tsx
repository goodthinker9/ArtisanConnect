import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import { AdminShell } from '../components/AdminShell';
import { TibebStrip } from '../components/TibebStrip';
import { VerificationStatCard } from '../components/VerificationStatCard';
import { useAuth } from '../context/AuthContext';
import { formatProductError, getProductStatusTotal } from '../services/productsApi';
import {
  formatVerificationError,
  getVerificationStatusTotal,
} from '../services/verificationsApi';
import {
  ProductOverviewCounts,
  ProductOverviewStatus,
  ProductStatCardState,
} from '../types/product';
import {
  VerificationOverviewCounts,
  VerificationOverviewStatus,
} from '../types/verification';

const VERIFICATION_STATUS_META: Array<{
  status: VerificationOverviewStatus;
  label: string;
  pillLabel: string;
  caption: string;
}> = [
  {
    status: 'pending',
    label: 'Pending Applications',
    pillLabel: 'Needs Review',
    caption: 'Artisan profiles with submitted documents awaiting review.',
  },
  {
    status: 'approved',
    label: 'Approved Artisans',
    pillLabel: 'Verified',
    caption: 'Verified artisan shops eligible to manage and publish products.',
  },
  {
    status: 'rejected',
    label: 'Rejected Applications',
    pillLabel: 'Returned',
    caption: 'Applications returned for updated details or resubmitted documents.',
  },
  {
    status: 'suspended',
    label: 'Suspended Artisans',
    pillLabel: 'Restricted',
    caption: 'Artisan profiles temporarily suspended from storefront selling.',
  },
];

const PRODUCT_STATUS_META: Array<{
  status: ProductOverviewStatus;
  label: string;
  pillLabel: string;
  pillClass: string;
  caption: string;
}> = [
  {
    status: 'pending',
    label: 'Pending Products',
    pillLabel: 'Needs Review',
    pillClass: 'pill--terracotta',
    caption: 'Submitted artisan products awaiting moderation review.',
  },
  {
    status: 'published',
    label: 'Published Products',
    pillLabel: 'Live',
    pillClass: 'pill--forest',
    caption: 'Approved products currently visible in the public catalog.',
  },
  {
    status: 'rejected',
    label: 'Rejected Products',
    pillLabel: 'Returned',
    pillClass: 'pill--error',
    caption: 'Listings returned to artisans with rejection feedback.',
  },
  {
    status: 'draft',
    label: 'Draft Products',
    pillLabel: 'Draft',
    pillClass: 'pill--neutral',
    caption: 'Unfinished artisan listings saved before moderation submission.',
  },
];

const INITIAL_VERIFICATION_COUNTS: VerificationOverviewCounts = {
  pending: { status: 'loading' },
  approved: { status: 'loading' },
  rejected: { status: 'loading' },
  suspended: { status: 'loading' },
};

const INITIAL_PRODUCT_COUNTS: ProductOverviewCounts = {
  pending: { status: 'loading' },
  published: { status: 'loading' },
  rejected: { status: 'loading' },
  draft: { status: 'loading' },
};

interface ProductStatCardProps {
  status: ProductOverviewStatus;
  label: string;
  pillLabel: string;
  pillClass: string;
  caption: string;
  state: ProductStatCardState;
  onRetry: (status: ProductOverviewStatus) => void;
}

function ProductStatCard({
  status,
  label,
  pillLabel,
  pillClass,
  caption,
  state,
  onRetry,
}: ProductStatCardProps) {
  return (
    <article
      className={`stat-card stat-card--${status}`}
      aria-label={`${label} moderation summary`}>
      <div className="stat-card-top">
        <span className="stat-card-label">{label}</span>
        <span className={`pill ${pillClass}`}>{pillLabel}</span>
      </div>

      {state.status === 'loading' ? (
        <div className="stat-card-loading" aria-busy="true">
          <span className="spinner spinner--dark" aria-hidden="true" />
          <span>Loading...</span>
        </div>
      ) : state.status === 'error' ? (
        <div className="stat-card-error" role="alert">
          <p className="stat-card-error-text">{state.message}</p>
          <div>
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              onClick={() => onRetry(status)}>
              Retry
            </button>
          </div>
        </div>
      ) : (
        <div className="stat-card-value">{state.count.toLocaleString('en-US')}</div>
      )}

      <p className="stat-card-caption">{caption}</p>
    </article>
  );
}

export function DashboardPage() {
  const { user } = useAuth();

  const [verificationCounts, setVerificationCounts] =
    useState<VerificationOverviewCounts>(INITIAL_VERIFICATION_COUNTS);
  const [productCounts, setProductCounts] =
    useState<ProductOverviewCounts>(INITIAL_PRODUCT_COUNTS);

  const mountedRef = useRef(true);

  const verificationSeqRef = useRef<Record<VerificationOverviewStatus, number>>({
    pending: 0,
    approved: 0,
    rejected: 0,
    suspended: 0,
  });
  const verificationAbortRefs = useRef<
    Partial<Record<VerificationOverviewStatus, AbortController>>
  >({});

  const productSeqRef = useRef<Record<ProductOverviewStatus, number>>({
    pending: 0,
    published: 0,
    rejected: 0,
    draft: 0,
  });
  const productAbortRefs = useRef<
    Partial<Record<ProductOverviewStatus, AbortController>>
  >({});

  const loadVerificationStatus = useCallback(
    async (status: VerificationOverviewStatus) => {
      verificationAbortRefs.current[status]?.abort();
      const controller = new AbortController();
      verificationAbortRefs.current[status] = controller;
      const seq = ++verificationSeqRef.current[status];

      if (mountedRef.current) {
        setVerificationCounts((prev) => ({
          ...prev,
          [status]: { status: 'loading' },
        }));
      }

      try {
        const total = await getVerificationStatusTotal(status, controller.signal);
        if (!mountedRef.current || seq !== verificationSeqRef.current[status]) {
          return;
        }
        setVerificationCounts((prev) => ({
          ...prev,
          [status]: { status: 'ready', count: total },
        }));
      } catch (error) {
        if (
          controller.signal.aborted ||
          !mountedRef.current ||
          seq !== verificationSeqRef.current[status]
        ) {
          return;
        }
        setVerificationCounts((prev) => ({
          ...prev,
          [status]: { status: 'error', message: formatVerificationError(error) },
        }));
      }
    },
    []
  );

  const loadProductStatus = useCallback(async (status: ProductOverviewStatus) => {
    productAbortRefs.current[status]?.abort();
    const controller = new AbortController();
    productAbortRefs.current[status] = controller;
    const seq = ++productSeqRef.current[status];

    if (mountedRef.current) {
      setProductCounts((prev) => ({
        ...prev,
        [status]: { status: 'loading' },
      }));
    }

    try {
      const total = await getProductStatusTotal(status, controller.signal);
      if (!mountedRef.current || seq !== productSeqRef.current[status]) {
        return;
      }
      setProductCounts((prev) => ({
        ...prev,
        [status]: { status: 'ready', count: total },
      }));
    } catch (error) {
      if (
        controller.signal.aborted ||
        !mountedRef.current ||
        seq !== productSeqRef.current[status]
      ) {
        return;
      }
      setProductCounts((prev) => ({
        ...prev,
        [status]: { status: 'error', message: formatProductError(error) },
      }));
    }
  }, []);

  const loadAllVerificationStatuses = useCallback(async () => {
    await Promise.all(
      VERIFICATION_STATUS_META.map((item) => loadVerificationStatus(item.status))
    );
  }, [loadVerificationStatus]);

  const loadAllProductStatuses = useCallback(async () => {
    await Promise.all(
      PRODUCT_STATUS_META.map((item) => loadProductStatus(item.status))
    );
  }, [loadProductStatus]);

  const refreshDashboard = useCallback(async () => {
    await Promise.all([loadAllVerificationStatuses(), loadAllProductStatuses()]);
  }, [loadAllVerificationStatuses, loadAllProductStatuses]);

  useEffect(() => {
    mountedRef.current = true;
    const verificationControllers = verificationAbortRefs.current;
    const productControllers = productAbortRefs.current;

    void loadAllVerificationStatuses();
    void loadAllProductStatuses();

    return () => {
      mountedRef.current = false;
      Object.values(verificationControllers).forEach((controller) =>
        controller?.abort()
      );
      Object.values(productControllers).forEach((controller) =>
        controller?.abort()
      );
    };
  }, [loadAllVerificationStatuses, loadAllProductStatuses]);

  if (!user) {
    return null;
  }

  const anyVerificationLoading = VERIFICATION_STATUS_META.some(
    (item) => verificationCounts[item.status].status === 'loading'
  );
  const anyProductLoading = PRODUCT_STATUS_META.some(
    (item) => productCounts[item.status].status === 'loading'
  );
  const anyDashboardLoading = anyVerificationLoading || anyProductLoading;

  const pendingVerificationState = verificationCounts.pending;
  const pendingProductState = productCounts.pending;

  return (
    <AdminShell title="Dashboard Overview">
      <section className="dashboard-hero" aria-labelledby="welcome-heading">
        <div className="dashboard-hero-top">
          <div>
            <p className="brand-overline">ArtisanConnect Ethiopia</p>
            <h2 id="welcome-heading" className="dashboard-title">
              Welcome back, {user.full_name}
            </h2>
          </div>
          <div className="dashboard-hero-actions">
            <span className="pill pill--forest">Active Admin Session</span>
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              onClick={() => void refreshDashboard()}
              disabled={anyDashboardLoading}>
              {anyDashboardLoading ? 'Refreshing...' : 'Refresh Dashboard'}
            </button>
          </div>
        </div>

        <TibebStrip />

        <p className="section-subtitle">
          Monitor live artisan verification and product moderation totals from the
          ArtisanConnect backend and jump directly into active moderation queues.
        </p>
      </section>

      <section aria-labelledby="verification-overview-heading">
        <div className="section-header-row" style={{ marginBottom: 14 }}>
          <div>
            <h2 id="verification-overview-heading" className="section-title">
              Artisan Verification Summary
            </h2>
            <p className="section-subtitle">
              Live totals per verification status from{' '}
              <code>GET /api/v1/admin/artisans/verifications</code>.
            </p>
          </div>

          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={() => void loadAllVerificationStatuses()}
            disabled={anyVerificationLoading}>
            {anyVerificationLoading ? 'Refreshing...' : 'Refresh Counts'}
          </button>
        </div>

        <div className="stats-grid">
          {VERIFICATION_STATUS_META.map((item) => (
            <VerificationStatCard
              key={item.status}
              status={item.status}
              label={item.label}
              pillLabel={item.pillLabel}
              caption={item.caption}
              state={verificationCounts[item.status]}
              onRetry={(target) => void loadVerificationStatus(target)}
            />
          ))}
        </div>
      </section>

      <section aria-labelledby="product-overview-heading">
        <div className="section-header-row" style={{ marginBottom: 14 }}>
          <div>
            <h2 id="product-overview-heading" className="section-title">
              Product Moderation Summary
            </h2>
            <p className="section-subtitle">
              Live totals per product status from{' '}
              <code>GET /api/v1/admin/products</code>.
            </p>
          </div>

          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={() => void loadAllProductStatuses()}
            disabled={anyProductLoading}>
            {anyProductLoading ? 'Refreshing...' : 'Refresh Counts'}
          </button>
        </div>

        <div className="stats-grid">
          {PRODUCT_STATUS_META.map((item) => (
            <ProductStatCard
              key={item.status}
              status={item.status}
              label={item.label}
              pillLabel={item.pillLabel}
              pillClass={item.pillClass}
              caption={item.caption}
              state={productCounts[item.status]}
              onRetry={(target) => void loadProductStatus(target)}
            />
          ))}
        </div>
      </section>

      <section className="panel" aria-labelledby="quick-actions-heading">
        <div className="section-header-row" style={{ marginBottom: 14 }}>
          <div>
            <p className="brand-overline">Operations</p>
            <h2 id="quick-actions-heading" className="panel-title">
              Quick Administrative Actions
            </h2>
            <p className="section-subtitle">
              Navigate directly to pending moderation queues, catalog listings, and
              marketplace categories.
            </p>
          </div>
        </div>

        <div className="quick-actions-grid">
          <div className="quick-action-card">
            <div className="quick-action-copy">
              <div className="quick-action-header">
                <h3 className="quick-action-title">Pending Product Reviews</h3>
                {pendingProductState.status === 'ready' ? (
                  <span className="pill pill--terracotta">
                    {pendingProductState.count.toLocaleString('en-US')} pending
                  </span>
                ) : null}
              </div>
              <p className="quick-action-description">
                Inspect submitted artisan product listings, photos, and details awaiting
                approval or rejection.
              </p>
            </div>
            <Link to="/products?status=pending" className="btn btn--terracotta btn--sm">
              View Pending Products
            </Link>
          </div>

          <div className="quick-action-card">
            <div className="quick-action-copy">
              <div className="quick-action-header">
                <h3 className="quick-action-title">Full Product Catalog Queue</h3>
              </div>
              <p className="quick-action-description">
                Browse, search, and filter all draft, pending, published, rejected, and
                archived listings.
              </p>
            </div>
            <Link to="/products" className="btn btn--secondary btn--sm">
              View All Products
            </Link>
          </div>

          <div className="quick-action-card">
            <div className="quick-action-copy">
              <div className="quick-action-header">
                <h3 className="quick-action-title">Pending Artisan Applications</h3>
                {pendingVerificationState.status === 'ready' ? (
                  <span className="pill pill--terracotta">
                    {pendingVerificationState.count.toLocaleString('en-US')} pending
                  </span>
                ) : null}
              </div>
              <p className="quick-action-description">
                Review artisan business profiles and uploaded verification documents ready
                for decision.
              </p>
            </div>
            <Link to="/verifications?status=pending" className="btn btn--primary btn--sm">
              View Pending Artisan Applications
            </Link>
          </div>

          <div className="quick-action-card">
            <div className="quick-action-copy">
              <div className="quick-action-header">
                <h3 className="quick-action-title">Marketplace Taxonomy</h3>
              </div>
              <p className="quick-action-description">
                Create, edit, reorder, activate, or deactivate marketplace product
                categories.
              </p>
            </div>
            <Link to="/categories" className="btn btn--secondary btn--sm">
              Manage Categories
            </Link>
          </div>
        </div>
      </section>

      <div className="dashboard-grid">
        <section className="panel" aria-labelledby="admin-scope-heading">
          <h2 id="admin-scope-heading" className="panel-title">
            What You Can Manage
          </h2>
          <ul className="roadmap-list">
            <li>
              <strong>Artisan Verification:</strong> Inspect artisan applications, review
              private identity and workshop documents, and approve, reject, suspend, or
              reopen profiles.
            </li>
            <li>
              <strong>Product Moderation:</strong> Review submitted artisan products,
              inspect images, variants, and attributes, and publish or reject listings
              with clear feedback.
            </li>
            <li>
              <strong>Marketplace Categories:</strong> Create, update, reorder, activate,
              and softly deactivate product categories.
            </li>
          </ul>
        </section>

        <section className="panel" aria-labelledby="session-summary-heading">
          <h2 id="session-summary-heading" className="panel-title">
            Verified Administrator Session
          </h2>
          <div className="detail-list">
            <div className="detail-row">
              <span className="detail-label">Administrator</span>
              <span className="detail-value">{user.full_name}</span>
            </div>
            <div className="detail-row">
              <span className="detail-label">Email</span>
              <span className="detail-value">{user.email}</span>
            </div>
            <div className="detail-row">
              <span className="detail-label">Role</span>
              <span className="detail-value">
                <span className="pill pill--forest">{user.role}</span>
              </span>
            </div>
            <div className="detail-row">
              <span className="detail-label">Account Status</span>
              <span className="detail-value">
                <span className="pill pill--gold">{user.account_status}</span>
              </span>
            </div>
          </div>
        </section>
      </div>
    </AdminShell>
  );
}
