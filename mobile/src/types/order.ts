import { CustomerReviewRecord } from '@/types/review';

export const ORDER_STATUSES = [
  'pending',
  'confirmed',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export type PaymentStatus =
  | 'initiated'
  | 'pending'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'refunded';

export type DeliveryStatus =
  | 'pending_assignment'
  | 'assigned'
  | 'picked_up'
  | 'in_transit'
  | 'out_for_delivery'
  | 'delivered'
  | 'failed_attempt'
  | 'cancelled';

export type PaymentProvider = 'chapa' | 'manual_planned' | 'other';

export interface InlineDeliveryAddressInput {
  recipient_name: string;
  phone_number: string;
  region: string;
  city: string;
  street_address: string;
  delivery_instructions?: string | null;
}

export interface CreateSavedAddressOrderInput {
  address_id: string;
  idempotency_key?: string;
}

export interface CreateInlineAddressOrderInput {
  delivery_address: InlineDeliveryAddressInput;
  idempotency_key?: string;
}

export type CreateCustomerOrderInput =
  | CreateSavedAddressOrderInput
  | CreateInlineAddressOrderInput;

export interface CustomerOrdersQueryParams {
  status?: OrderStatus;
  search?: string;
  page?: number;
  limit?: number;
}

export interface OrderPagination {
  page: number;
  limit: number;
  total: number;
  total_pages: number;
}

export interface CustomerOrderItemPreview {
  first_product_name: string | null;
  first_image_url: string | null;
  item_count: number;
}

export interface CustomerOrderSummary {
  id: string;
  order_reference: string;
  order_status: OrderStatus | string;
  subtotal_etb: number;
  delivery_fee_etb: number;
  total_etb: number;
  total_quantity: number;
  currency: string;
  delivery_status: DeliveryStatus | string | null;
  payment_status: PaymentStatus | string | null;
  item_preview: CustomerOrderItemPreview;
  placed_at: string;
  created_at: string;
  updated_at: string;
}

export interface CustomerOrderListData {
  orders: CustomerOrderSummary[];
  pagination: OrderPagination;
}

export interface CustomerOrderRecord {
  id: string;
  order_reference: string;
  customer_id: string;
  order_status: OrderStatus | string;
  subtotal_etb: number;
  delivery_fee_etb: number;
  total_etb: number;
  total_quantity: number;
  currency: string;
  idempotency_key: string | null;
  cancellation_reason: string | null;
  cancelled_at: string | null;
  placed_at: string;
  created_at: string;
  updated_at: string;
}

export interface CustomerOrderItem {
  id: string;
  product_id: string;
  product_variant_id: string;
  artisan_profile_id: string;
  product_name_snapshot: string;
  artisan_name_snapshot: string;
  variant_title_snapshot: string;
  selected_variations_snapshot: Record<string, unknown>;
  image_url_snapshot: string | null;
  quantity: number;
  unit_price_etb: number;
  line_total_etb: number;
  review?: CustomerReviewRecord | null;
}

export interface CustomerOrderAddress {
  recipient_name: string;
  phone_number: string;
  region: string;
  city: string;
  street_address: string;
  delivery_instructions: string | null;
}

export interface CustomerOrderPayment {
  id: string;
  provider: PaymentProvider | string;
  tx_ref: string;
  provider_reference: string | null;
  amount_etb: number;
  currency: string;
  payment_status: PaymentStatus | string;
  is_server_verified: boolean;
  verified_at: string | null;
  failure_reason: string | null;
  requires_refund_review?: boolean;
  refund_review_reason?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CustomerOrderDelivery {
  id: string;
  delivery_partner: string | null;
  tracking_number: string | null;
  delivery_status: DeliveryStatus | string;
  estimated_fee_etb: number | null;
  dispatched_at: string | null;
  delivered_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CustomerDeliveryTrackingEvent {
  id: string;
  event_status: DeliveryStatus | string;
  location: string | null;
  description: string;
  occurred_at: string;
  created_at: string;
}

export interface CustomerOrderDetailResult {
  order: CustomerOrderRecord;
  items: CustomerOrderItem[];
  address: CustomerOrderAddress | null;
  payments: CustomerOrderPayment[];
  delivery: CustomerOrderDelivery | null;
  tracking_events: CustomerDeliveryTrackingEvent[];
}
