import { ProductModerationStatus } from '../types/product';

interface ProductStatusBadgeProps {
  status: ProductModerationStatus | string;
}

const STATUS_DISPLAY: Record<
  ProductModerationStatus,
  { label: string; className: string }
> = {
  draft: { label: 'Draft', className: 'pill--neutral' },
  pending: { label: 'Pending', className: 'pill--terracotta' },
  published: { label: 'Published', className: 'pill--forest' },
  rejected: { label: 'Rejected', className: 'pill--error' },
  archived: { label: 'Archived', className: 'pill--gold' },
};

export function ProductStatusBadge({ status }: ProductStatusBadgeProps) {
  const config =
    STATUS_DISPLAY[status as ProductModerationStatus] ?? {
      label: status,
      className: 'pill--neutral',
    };

  return <span className={`pill ${config.className}`}>{config.label}</span>;
}
