import { Ionicons } from '@expo/vector-icons';

import { Palette } from '@/constants/theme';
import { CustomerOrderSummary, OrderStatus } from '@/types/order';

export type OrderStatusFilter = 'all' | OrderStatus;

export const ORDER_STATUS_FILTERS: ReadonlyArray<{
  key: OrderStatusFilter;
  label: string;
}> = [
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'confirmed', label: 'Confirmed' },
  { key: 'processing', label: 'Processing' },
  { key: 'shipped', label: 'Shipped' },
  { key: 'delivered', label: 'Delivered' },
  { key: 'cancelled', label: 'Cancelled' },
];

export interface StatusStyleMeta {
  label: string;
  bg: string;
  text: string;
  icon: keyof typeof Ionicons.glyphMap;
}

const ORDER_STATUS_META: Record<OrderStatus, StatusStyleMeta> = {
  pending: {
    label: 'Pending',
    bg: Palette.terracottaSoft,
    text: Palette.terracottaDark,
    icon: 'time-outline',
  },
  confirmed: {
    label: 'Confirmed',
    bg: Palette.forestGreenSoft,
    text: Palette.forestGreen,
    icon: 'checkmark-circle-outline',
  },
  processing: {
    label: 'Processing',
    bg: '#F7EEDB',
    text: '#8A5B14',
    icon: 'construct-outline',
  },
  shipped: {
    label: 'Shipped',
    bg: Palette.forestGreenSoft,
    text: Palette.forestGreenDark,
    icon: 'car-outline',
  },
  delivered: {
    label: 'Delivered',
    bg: Palette.forestGreen,
    text: Palette.surface,
    icon: 'checkmark-done-circle-outline',
  },
  cancelled: {
    label: 'Cancelled',
    bg: '#FBEAEA',
    text: Palette.error,
    icon: 'close-circle-outline',
  },
};

export function humanizeCodeLabel(raw: string): string {
  return raw
    .trim()
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ');
}

export function getOrderStatusMeta(status: string): StatusStyleMeta {
  const normalized = status.trim().toLowerCase() as OrderStatus;
  if (normalized in ORDER_STATUS_META) {
    return ORDER_STATUS_META[normalized];
  }
  return {
    label: status ? humanizeCodeLabel(status) : 'Unknown',
    bg: Palette.surfaceMuted,
    text: Palette.textSecondary,
    icon: 'help-circle-outline',
  };
}

export interface OrderStatusThemeColors {
  backgroundSelected: string;
  textSecondary: string;
  accent: string;
  secondaryAccent: string;
  error?: string;
}

export function getOrderStatusBadgeMeta(
  status: string,
  resolvedTheme: 'light' | 'dark',
  colors: OrderStatusThemeColors
): StatusStyleMeta {
  const base = getOrderStatusMeta(status);
  if (resolvedTheme !== 'dark') {
    return base;
  }

  const normalized = status.trim().toLowerCase() as OrderStatus;
  const errorColor = colors.error ?? Palette.error;

  switch (normalized) {
    case 'pending':
    case 'processing':
      return { ...base, bg: colors.backgroundSelected, text: colors.accent };
    case 'confirmed':
    case 'shipped':
      return { ...base, bg: colors.backgroundSelected, text: colors.secondaryAccent };
    case 'delivered':
      return { ...base, bg: colors.secondaryAccent, text: Palette.surface };
    case 'cancelled':
      return { ...base, bg: colors.backgroundSelected, text: errorColor };
    default:
      return { ...base, bg: colors.backgroundSelected, text: colors.textSecondary };
  }
}

export type PaymentTone = 'paid' | 'pending' | 'error' | 'neutral';

export interface PaymentStatusMeta {
  label: string;
  tone: PaymentTone;
  bg: string;
  text: string;
}

export function getPaymentStatusMeta(
  paymentStatus: string | null | undefined,
  isServerVerified?: boolean
): PaymentStatusMeta {
  const normalized = paymentStatus?.trim().toLowerCase() ?? '';

  if (!normalized || normalized === 'initiated' || normalized === 'pending') {
    return {
      label: 'Payment Pending',
      tone: 'pending',
      bg: '#F7EEDB',
      text: '#8A5B14',
    };
  }

  if (normalized === 'succeeded') {
    if (isServerVerified === false) {
      return {
        label: 'Awaiting Verification',
        tone: 'pending',
        bg: '#F7EEDB',
        text: '#8A5B14',
      };
    }
    return {
      label: 'Paid',
      tone: 'paid',
      bg: Palette.forestGreenSoft,
      text: Palette.forestGreen,
    };
  }

  if (normalized === 'failed') {
    return {
      label: 'Payment Failed',
      tone: 'error',
      bg: '#FBEAEA',
      text: Palette.error,
    };
  }

  if (normalized === 'cancelled') {
    return {
      label: 'Payment Cancelled',
      tone: 'error',
      bg: '#FBEAEA',
      text: Palette.error,
    };
  }

  if (normalized === 'refunded') {
    return {
      label: 'Refunded',
      tone: 'neutral',
      bg: Palette.surfaceMuted,
      text: Palette.textSecondary,
    };
  }

  return {
    label: humanizeCodeLabel(normalized),
    tone: 'neutral',
    bg: Palette.surfaceMuted,
    text: Palette.textSecondary,
  };
}

export function formatDeliveryStatusLabel(status: string | null | undefined): string {
  if (!status || !status.trim()) return 'Not Assigned';
  return humanizeCodeLabel(status);
}

export function formatOrderDate(
  isoString: string | null | undefined,
  includeTime = false
): string {
  if (!isoString) return 'Not available';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return 'Not available';
  try {
    if (includeTime) {
      return date.toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
    }
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return date.toDateString();
  }
}

export function formatVariationEntries(
  snapshot: Record<string, unknown> | null | undefined
): Array<[string, string]> {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    return [];
  }
  const entries: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(snapshot)) {
    if (value === null || value === undefined) continue;
    const text = String(value).trim();
    if (!key.trim() || !text) continue;
    entries.push([key.trim(), text]);
  }
  return entries;
}

export function mergeOrdersPage(
  existing: CustomerOrderSummary[],
  incoming: CustomerOrderSummary[],
  append: boolean
): CustomerOrderSummary[] {
  if (!append) {
    const seen = new Set<string>();
    const deduped: CustomerOrderSummary[] = [];
    for (const order of incoming) {
      if (!seen.has(order.id)) {
        seen.add(order.id);
        deduped.push(order);
      }
    }
    return deduped;
  }

  const indexById = new Map<string, number>();
  const merged = [...existing];
  merged.forEach((order, idx) => indexById.set(order.id, idx));

  for (const order of incoming) {
    const existingIdx = indexById.get(order.id);
    if (existingIdx !== undefined) {
      merged[existingIdx] = order;
    } else {
      indexById.set(order.id, merged.length);
      merged.push(order);
    }
  }

  return merged;
}
