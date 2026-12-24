export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'processing'
  | 'shipped'
  | 'delivered'
  | 'cancelled';

export type OrderQueueFilter = 'all' | OrderStatus;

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

export interface AdminOrder {
  id: string;
  order_reference: string;
  customer_id: string;
  customer_full_name: string;
  customer_email: string;
  order_status: OrderStatus | string;
  subtotal_etb: number;
  delivery_fee_etb: number;
  total_etb: number;
  total_quantity: number;
  currency: string;
  delivery_status: DeliveryStatus | string | null;
  payment_status: PaymentStatus | string | null;
  requires_refund_review: boolean;
  placed_at: string;
  created_at: string;
  updated_at: string;
}

export interface AdminOrderCustomer {
  id: string;
  full_name: string;
  email: string;
  phone_number: string | null;
}

export interface AdminOrderDetailHeader {
  id: string;
  order_reference: string;
  customer_id: string;
  customer: AdminOrderCustomer;
  order_status: OrderStatus | string;
  subtotal_etb: number;
  delivery_fee_etb: number;
  total_etb: number;
  total_quantity: number;
  currency: string;
  cancellation_reason: string | null;
  cancelled_at: string | null;
  stock_restored_at: string | null;
  placed_at: string;
  created_at: string;
  updated_at: string;
}

export interface AdminOrderItem {
  id: string;
  product_id: string;
  product_variant_id: string;
  artisan_profile_id: string;
  product_name_snapshot: string;
  artisan_name_snapshot: string;
  variant_title_snapshot: string;
  selected_variations_snapshot: Record<string, unknown>;
  quantity: number;
  unit_price_etb: number;
  line_total_etb: number;
}

export interface AdminOrderAddress {
  recipient_name: string;
  phone_number: string;
  region: string;
  city: string;
  street_address: string;
  delivery_instructions: string | null;
}

export interface AdminOrderPayment {
  id: string;
  provider: string;
  tx_ref: string;
  provider_reference: string | null;
  amount_etb: number;
  currency: string;
  payment_status: PaymentStatus | string;
  is_server_verified: boolean;
  verified_at: string | null;
  failure_reason: string | null;
  requires_refund_review: boolean;
  refund_review_reason: string | null;
  refund_review_flagged_at: string | null;
  refunded_at: string | null;
  refunded_by: string | null;
  refund_reference: string | null;
  refund_notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminDelivery {
  id: string;
  delivery_partner: string | null;
  tracking_number: string | null;
  delivery_status: DeliveryStatus | string;
  estimated_fee_etb: number | null;
  dispatched_at: string | null;
  delivered_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminDeliveryTrackingEvent {
  id: string;
  event_status: DeliveryStatus | string;
  location: string | null;
  description: string;
  recorded_by: string | null;
  occurred_at: string;
  created_at: string;
}

export interface AdminOrderStatusHistoryEntry {
  id: string;
  previous_status: OrderStatus | string | null;
  new_status: OrderStatus | string;
  action_type: string;
  reason: string | null;
  notes: string | null;
  admin_id: string;
  admin_full_name: string | null;
  admin_email: string | null;
  created_at: string;
}

export interface AdminOrderDetails {
  order: AdminOrderDetailHeader;
  items: AdminOrderItem[];
  address: AdminOrderAddress | null;
  payments: AdminOrderPayment[];
  delivery: AdminDelivery | null;
  tracking_events: AdminDeliveryTrackingEvent[];
  status_history: AdminOrderStatusHistoryEntry[];
}

export interface AdminOrdersPagination {
  page: number;
  limit: number;
  total: number;
  total_pages: number;
}

export interface AdminOrdersQueueResponse {
  orders: AdminOrder[];
  pagination: AdminOrdersPagination;
}

export interface AdminOrdersQuery {
  status?: OrderStatus;
  payment_status?: PaymentStatus;
  requires_refund_review?: boolean;
  search?: string;
  page: number;
  limit: number;
}

export type AdminTargetOrderStatus = 'processing' | 'shipped' | 'delivered';

export interface TransitionOrderStatusInput {
  target_status: AdminTargetOrderStatus;
  notes?: string | null;
}

export interface CancelOrderInput {
  reason: string;
  notes?: string | null;
}

export interface AdminOrderTransitionSummary {
  previous_status: OrderStatus | string;
  order_status: OrderStatus | string;
  stock_restored_at: string | null;
  cancellation_reason: string | null;
  cancelled_at: string | null;
  refund_review_flagged: boolean;
  history_id: string;
  updated_at: string;
}

export interface AdminOrderTransitionResult extends AdminOrderDetails {
  transition: AdminOrderTransitionSummary;
}

export interface AdminDeliveryAssignResult {
  delivery_id: string;
  order_id: string;
  order_reference: string;
  delivery_status: DeliveryStatus | string;
  delivery_partner: string | null;
  assigned_admin_id: string | null;
  assigned_at: string | null;
  assignment_notes: string | null;
  event_id: string | null;
  is_replay: boolean;
}

export interface AdminDeliveryEventResult {
  event_id: string;
  delivery_id: string;
  order_id: string;
  order_reference: string;
  event_status: DeliveryStatus | string;
  delivery_status: DeliveryStatus | string;
  occurred_at: string;
  is_replay: boolean;
}

export interface AdminDeliveryCompleteResult {
  delivery_id: string;
  order_id: string;
  order_reference: string;
  delivery_status: DeliveryStatus | string;
  order_status: OrderStatus | string;
  event_id: string | null;
  is_replay: boolean;
}

export interface AdminDeliveryCancelResult {
  delivery_id: string;
  order_id: string;
  order_reference: string;
  delivery_status: DeliveryStatus | string;
  order_status: OrderStatus | string;
  event_id: string | null;
}

export interface AdminDeliveryReopenResult {
  delivery_id: string;
  order_id: string;
  order_reference: string;
  delivery_status: DeliveryStatus | string;
  order_status: OrderStatus | string;
  event_id: string | null;
}

export interface AssignDeliveryInput {
  delivery_partner?: string | null;
  assignment_notes?: string | null;
  idempotency_key?: string;
}

export type DeliveryEventStatus =
  | 'pending_assignment'
  | 'assigned'
  | 'picked_up'
  | 'in_transit'
  | 'out_for_delivery'
  | 'failed_attempt';

export interface RecordDeliveryEventInput {
  event_status: DeliveryEventStatus;
  location?: string | null;
  description?: string | null;
  occurred_at?: string;
  idempotency_key?: string;
}

export interface CompleteDeliveryInput {
  notes?: string | null;
  idempotency_key?: string;
}

export interface CancelDeliveryInput {
  reason: string;
  notes?: string | null;
}

export interface ReopenDeliveryInput {
  reason: string;
  notes?: string | null;
}
