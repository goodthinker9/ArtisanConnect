export const NOTIFICATION_TYPES = [
  'new_order',
  'order_status_changed',
  'payment_succeeded',
  'payment_failed',
  'fulfillment_accepted',
  'fulfillment_preparing',
  'fulfillment_ready_for_shipment',
  'fulfillment_rejected',
  'fulfillment_cancelled',
  'product_approved',
  'product_rejected',
  'artisan_verified',
  'artisan_rejected',
  'artisan_suspended',
  'system',
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const NOTIFICATION_RELATED_ENTITY_TYPES = [
  'order',
  'payment',
  'order_item',
  'product',
  'artisan_profile',
  'delivery',
  'system',
] as const;

export type NotificationRelatedEntityType =
  (typeof NOTIFICATION_RELATED_ENTITY_TYPES)[number];

/**
 * Notification metadata comes from a JSON object built by backend functions.
 * Known keys are typed for convenience. Unknown keys may exist and must be
 * read defensively.
 */
export type NotificationMetadata = {
  order_id?: string;
  order_reference?: string;
  payment_id?: string;
  tx_ref?: string;
  event?: string;
  status?: string;
  delivery_id?: string;
  milestone?: string;
  fulfillment_id?: string;
  order_item_id?: string;
  artisan_profile_id?: string;
  review_id?: string;
  submission_round?: number;
  decision?: string;
  product_id?: string;
  product_name?: string;
} & Record<string, unknown>;

export interface NotificationRecord {
  id: string;
  notification_type: NotificationType | string;
  title: string;
  body: string;
  related_entity_type: NotificationRelatedEntityType | string | null;
  related_entity_id: string | null;
  metadata: NotificationMetadata;
  read_at: string | null;
  created_at: string;
}

export interface NotificationPagination {
  page: number;
  limit: number;
  total: number;
  total_pages: number;
}

export interface NotificationsListData {
  notifications: NotificationRecord[];
  pagination: NotificationPagination;
}

export interface NotificationsListResponse {
  data: NotificationsListData;
}

export interface NotificationUnreadCountData {
  unread_count: number;
}

export interface NotificationUnreadCountResponse {
  data: NotificationUnreadCountData;
}

export interface NotificationMarkReadData {
  notification: NotificationRecord;
}

export interface NotificationMarkReadResponse {
  data: NotificationMarkReadData;
}

export interface NotificationsMarkAllReadData {
  updated_count: number;
}

export interface NotificationsMarkAllReadResponse {
  data: NotificationsMarkAllReadData;
}
