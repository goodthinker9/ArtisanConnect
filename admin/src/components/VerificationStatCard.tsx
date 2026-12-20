import { StatCardState, VerificationOverviewStatus } from '../types/verification';

interface VerificationStatCardProps {
  status: VerificationOverviewStatus;
  label: string;
  caption: string;
  pillLabel: string;
  state: StatCardState;
  onRetry: (status: VerificationOverviewStatus) => void;
}

const PILL_CLASS: Record<VerificationOverviewStatus, string> = {
  pending: 'pill--terracotta',
  approved: 'pill--forest',
  rejected: 'pill--terracotta',
  suspended: 'pill--gold',
};

export function VerificationStatCard({
  status,
  label,
  caption,
  pillLabel,
  state,
  onRetry,
}: VerificationStatCardProps) {
  return (
    <article
      className={`stat-card stat-card--${status}`}
      aria-label={`${label} verification summary`}>
      <div className="stat-card-top">
        <span className="stat-card-label">{label}</span>
        <span className={`pill ${PILL_CLASS[status]}`}>{pillLabel}</span>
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
