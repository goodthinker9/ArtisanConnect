import { PaymentStatus } from '../types/order';

interface PaymentStatusBadgeProps {
  status: PaymentStatus | string | null | undefined;
}

const STATUS_DISPLAY: Record<
  PaymentStatus,
  { label: string; className: string }
> = {
  initiated: { label: 'Initiated', className: 'pill--neutral' },
  pending: { label: 'Pending', className: 'pill--gold' },
  succeeded: { label: 'Succeeded', className: 'pill--forest' },
  failed: { label: 'Failed', className: 'pill--error' },
  cancelled: { label: 'Cancelled', className: 'pill--neutral' },
  refunded: { label: 'Refunded', className: 'pill--terracotta' },
};

export function PaymentStatusBadge({ status }: PaymentStatusBadgeProps) {
  const normalized = typeof status === 'string' ? status.trim() : '';
  const config = STATUS_DISPLAY[normalized as PaymentStatus] ?? {
    label: normalized || 'Unknown',
    className: 'pill--neutral',
  };

  return <span className={`pill ${config.className}`}>{config.label}</span>;
}
