import { VerificationStatus } from '../types/verification';

interface VerificationStatusBadgeProps {
  status: VerificationStatus;
}

const STATUS_DISPLAY: Record<
  VerificationStatus,
  { label: string; className: string }
> = {
  not_submitted: { label: 'Not Submitted', className: 'pill--neutral' },
  pending: { label: 'Pending', className: 'pill--terracotta' },
  approved: { label: 'Approved', className: 'pill--forest' },
  rejected: { label: 'Rejected', className: 'pill--error' },
  suspended: { label: 'Suspended', className: 'pill--gold' },
};

export function VerificationStatusBadge({ status }: VerificationStatusBadgeProps) {
  const config = STATUS_DISPLAY[status] ?? {
    label: status,
    className: 'pill--neutral',
  };

  return <span className={`pill ${config.className}`}>{config.label}</span>;
}
