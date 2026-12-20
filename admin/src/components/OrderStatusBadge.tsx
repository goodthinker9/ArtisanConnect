import { OrderStatus } from '../types/order';

interface OrderStatusBadgeProps {
  status: OrderStatus | string | null | undefined;
}

const STATUS_DISPLAY: Record<OrderStatus, { label: string; className: string }> = {
  pending: { label: 'Pending', className: 'pill--terracotta' },
  confirmed: { label: 'Confirmed', className: 'pill--gold' },
  processing: { label: 'Processing', className: 'pill--gold' },
  shipped: { label: 'Shipped', className: 'pill--forest' },
  delivered: { label: 'Delivered', className: 'pill--forest' },
  cancelled: { label: 'Cancelled', className: 'pill--error' },
};

export function OrderStatusBadge({ status }: OrderStatusBadgeProps) {
  const normalized = typeof status === 'string' ? status.trim() : '';
  const config = STATUS_DISPLAY[normalized as OrderStatus] ?? {
    label: normalized || 'Unknown',
    className: 'pill--neutral',
  };

  return <span className={`pill ${config.className}`}>{config.label}</span>;
}
