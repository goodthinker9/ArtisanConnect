export const ARTISAN_FULFILLMENT_STATUSES = [
  'pending',
  'accepted',
  'preparing',
  'ready_for_shipment',
  'rejected',
  'cancelled',
  'fulfilled',
] as const;

export type ArtisanFulfillmentStatus =
  (typeof ARTISAN_FULFILLMENT_STATUSES)[number];

export const ARTISAN_ORDER_STATUSES = [
  'pending',
  'confirmed',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
] as const;

export type ArtisanOrderStatus = (typeof ARTISAN_ORDER_STATUSES)[number];

export interface ArtisanOrderPagination {
  page: number;
  limit: number;
  total: number;
}

export interface ArtisanOrderSummary {
  id: string;
  order_reference: string;
  order_status: ArtisanOrderStatus | string;
  placed_at: string;
  created_at: string;
  updated_at: string;
  delivery_status: string | null;
  own_item_count: number;
  first_own_product_name: string | null;
}

export interface ArtisanOrderListData {
  items: ArtisanOrderSummary[];
  page: number;
  limit: number;
  total: number;
}

export interface ArtisanDeliveryTrackingEvent {
  id: string;
  event_status: string;
  location: string | null;
  description: string | null;
  occurred_at: string;
  created_at: string;
}

export interface ArtisanOrderDelivery {
  delivery_status: string;
  tracking_number: string | null;
  dispatched_at: string | null;
  delivered_at: string | null;
  tracking_events: ArtisanDeliveryTrackingEvent[];
}

export interface ArtisanFulfillmentEvent {
  id: string;
  previous_status: string | null;
  new_status: string;
  action_type: string;
  reason: string | null;
  notes: string | null;
  created_at: string;
}

export interface ArtisanFulfillmentDetail {
  id: string;
  fulfillment_status: ArtisanFulfillmentStatus | string;
  accepted_at: string | null;
  preparing_at: string | null;
  ready_at: string | null;
  rejected_at: string | null;
  rejection_reason: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  fulfilled_at: string | null;
  events: ArtisanFulfillmentEvent[];
}

export interface ArtisanOrderItem {
  id: string;
  product_id: string;
  product_variant_id: string;
  artisan_profile_id: string;
  product_name_snapshot: string;
  artisan_name_snapshot: string;
  variant_title_snapshot: string;
  selected_variations_snapshot: Record<string, unknown> | null;
  image_url_snapshot: string | null;
  quantity: number;
  unit_price_etb: number;
  line_total_etb: number;
  fulfillment: ArtisanFulfillmentDetail;
}

export interface ArtisanOrderDetail {
  id: string;
  order_reference: string;
  order_status: ArtisanOrderStatus | string;
  placed_at: string;
  created_at: string;
  updated_at: string;
  delivery: ArtisanOrderDelivery | null;
  delivery_region: string | null;
  delivery_city: string | null;
  items: ArtisanOrderItem[];
}

// Query parameters supported by the backend.
export interface ArtisanOrdersQueryParams {
  order_status?: ArtisanOrderStatus;
  fulfillment_status?: ArtisanFulfillmentStatus;
  search?: string;
  page?: number;
  limit?: number;
}

// Transition request bodies.
export interface ArtisanFulfillmentActionInput {
  notes?: string | null;
  idempotency_key?: string;
}

export interface RejectFulfillmentInput extends ArtisanFulfillmentActionInput {
  reason: string;
}

// Transition result.
export interface ArtisanFulfillmentTransitionResult {
  fulfillment_id: string;
  order_id: string;
  order_item_id: string;
  previous_status: string;
  fulfillment_status: ArtisanFulfillmentStatus | string;
  outcome: string;
  event_id: string;
}
