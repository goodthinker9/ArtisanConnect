import { UserRole } from '@/types/auth';
import { NotificationMetadata, NotificationRecord } from '@/types/notification';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type NotificationNavigationFallbackReason =
  | 'unknown_notification'
  | 'unsupported_role'
  | 'missing_metadata'
  | 'invalid_uuid'
  | 'missing_order_reference';

export type NotificationRouteDestination =
  | { type: 'route'; pathname: '/order/[id]'; params: { id: string } }
  | { type: 'route'; pathname: '/artisan/orders/[id]'; params: { id: string } }
  | { type: 'route'; pathname: '/artisan/verification' }
  | { type: 'route'; pathname: '/artisan/products/[id]'; params: { id: string } };

export type NotificationDeliveryLookupDestination = {
  type: 'delivery_order_lookup';
  orderReference: string;
};

export type NotificationNoneDestination = {
  type: 'none';
  reason: NotificationNavigationFallbackReason;
};

export type NotificationDestination =
  | NotificationRouteDestination
  | NotificationDeliveryLookupDestination
  | NotificationNoneDestination;

const CUSTOMER_FULFILLMENT_TYPES = new Set([
  'fulfillment_accepted',
  'fulfillment_preparing',
  'fulfillment_ready_for_shipment',
  'fulfillment_rejected',
  'fulfillment_cancelled',
]);

const ARTISAN_VERIFICATION_TYPES = new Set([
  'artisan_verified',
  'artisan_rejected',
  'artisan_suspended',
]);

const ARTISAN_PRODUCT_TYPES = new Set(['product_approved', 'product_rejected']);

function none(reason: NotificationNavigationFallbackReason): NotificationNoneDestination {
  return { type: 'none', reason };
}

function normalizeText(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function safeMetadata(raw: unknown): NotificationMetadata {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  return raw as NotificationMetadata;
}

function readUuid(
  metadata: NotificationMetadata,
  key: keyof NotificationMetadata
): { ok: true; value: string } | { ok: false; reason: 'missing_metadata' | 'invalid_uuid' } {
  const raw = metadata[key];
  if (raw === null || raw === undefined) {
    return { ok: false, reason: 'missing_metadata' };
  }
  if (typeof raw !== 'string') {
    return { ok: false, reason: 'invalid_uuid' };
  }
  const value = raw.trim();
  if (value.length === 0) {
    return { ok: false, reason: 'missing_metadata' };
  }
  if (!UUID_REGEX.test(value)) {
    return { ok: false, reason: 'invalid_uuid' };
  }
  return { ok: true, value };
}

function customerOrderRoute(
  metadata: NotificationMetadata
): NotificationDestination {
  const orderId = readUuid(metadata, 'order_id');
  if (!orderId.ok) {
    return none(orderId.reason);
  }
  return { type: 'route', pathname: '/order/[id]', params: { id: orderId.value } };
}

function artisanOrderRoute(
  metadata: NotificationMetadata
): NotificationDestination {
  const orderId = readUuid(metadata, 'order_id');
  if (!orderId.ok) {
    return none(orderId.reason);
  }
  return {
    type: 'route',
    pathname: '/artisan/orders/[id]',
    params: { id: orderId.value },
  };
}

function artisanVerificationRoute(
  metadata: NotificationMetadata
): NotificationDestination {
  const profileId = readUuid(metadata, 'artisan_profile_id');
  if (!profileId.ok) {
    return none(profileId.reason);
  }
  return { type: 'route', pathname: '/artisan/verification' };
}

function artisanProductRoute(
  metadata: NotificationMetadata
): NotificationDestination {
  const productId = readUuid(metadata, 'product_id');
  if (!productId.ok) {
    return none(productId.reason);
  }
  return {
    type: 'route',
    pathname: '/artisan/products/[id]',
    params: { id: productId.value },
  };
}

/**
 * Resolves a notification to a safe destination using the account role,
 * notification type, related entity type, and metadata. It does not perform
 * navigation and never uses title or body text.
 */
export function resolveNotificationDestination(
  notification: NotificationRecord,
  role: UserRole
): NotificationDestination {
  if (!notification || typeof notification !== 'object') {
    return none('unknown_notification');
  }

  const type = normalizeText(notification.notification_type);
  const entityType = normalizeText(notification.related_entity_type);
  const metadata = safeMetadata(notification.metadata);
  const isCustomer = role === 'customer';
  const isArtisan = role === 'artisan';

  if (type === 'new_order') {
    if (entityType !== 'order') {
      return none('unknown_notification');
    }
    if (isCustomer) {
      return customerOrderRoute(metadata);
    }
    if (isArtisan) {
      return artisanOrderRoute(metadata);
    }
    return none('unsupported_role');
  }

  if (type === 'order_status_changed') {
    if (entityType !== 'order') {
      return none('unknown_notification');
    }
    if (!isCustomer) {
      return none('unsupported_role');
    }
    return customerOrderRoute(metadata);
  }

  if (type === 'payment_succeeded' || type === 'payment_failed') {
    if (entityType !== 'payment') {
      return none('unknown_notification');
    }
    if (!isCustomer) {
      return none('unsupported_role');
    }
    return customerOrderRoute(metadata);
  }

  if (CUSTOMER_FULFILLMENT_TYPES.has(type)) {
    if (entityType !== 'order_item') {
      return none('unknown_notification');
    }
    if (!isCustomer) {
      return none('unsupported_role');
    }
    return customerOrderRoute(metadata);
  }

  if (ARTISAN_VERIFICATION_TYPES.has(type)) {
    if (entityType !== 'artisan_profile') {
      return none('unknown_notification');
    }
    if (!isArtisan) {
      return none('unsupported_role');
    }
    return artisanVerificationRoute(metadata);
  }

  if (ARTISAN_PRODUCT_TYPES.has(type)) {
    if (entityType !== 'product') {
      return none('unknown_notification');
    }
    if (!isArtisan) {
      return none('unsupported_role');
    }
    return artisanProductRoute(metadata);
  }

  if (type === 'system') {
    if (entityType === 'payment' && normalizeText(metadata.event) === 'refund_review') {
      if (!isCustomer) {
        return none('unsupported_role');
      }
      return customerOrderRoute(metadata);
    }

    if (
      entityType === 'artisan_profile' &&
      normalizeText(metadata.decision) === 'reopened_pending'
    ) {
      if (!isArtisan) {
        return none('unsupported_role');
      }
      return artisanVerificationRoute(metadata);
    }

    if (entityType === 'delivery') {
      if (!isCustomer) {
        return none('unsupported_role');
      }
      const orderReference =
        typeof metadata.order_reference === 'string'
          ? metadata.order_reference.trim()
          : '';
      if (orderReference.length === 0) {
        return none('missing_order_reference');
      }
      return { type: 'delivery_order_lookup', orderReference };
    }

    return none('unknown_notification');
  }

  return none('unknown_notification');
}
