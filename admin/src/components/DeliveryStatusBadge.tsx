import { DeliveryStatus } from '../types/order';

interface DeliveryStatusBadgeProps {
  status: DeliveryStatus | string | null | undefined;
}

const STATUS_DISPLAY: Record<
  DeliveryStatus,
  { label: string; className: string }
> = {
  pending_assignment: { label: 'Pending Assignment', className: 'pill--neutral' },
  assigned: { label: 'Assigned', className: 'pill--gold' },
  picked_up: { label: 'Picked Up', className: 'pill--gold' },
  in_transit: { label: 'In Transit', className: 'pill--terracotta' },
  out_for_delivery: { label: 'Out for Delivery', className: 'pill--terracotta' },
  delivered: { label: 'Delivered', className: 'pill--forest' },
  failed_attempt: { label: 'Failed Attempt', className: 'pill--error' },
  cancelled: { label: 'Cancelled', className: 'pill--error' },
};

export function DeliveryStatusBadge({ status }: DeliveryStatusBadgeProps) {
  const normalized = typeof status === 'string' ? status.trim() : '';
  const config = STATUS_DISPLAY[normalized as DeliveryStatus] ?? {
    label: normalized || 'Unknown',
    className: 'pill--neutral',
  };

  return <span className={`pill ${config.className}`}>{config.label}</span>;
}
