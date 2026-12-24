export type PaymentProvider = 'chapa' | 'manual_planned' | 'other';

// Reuse the canonical payment status union from the order types.
export type { PaymentStatus } from './order';

import type { PaymentStatus } from './order';

export interface AdminPaymentSummary {
  id: string;
  order_id: string;
  customer_id: string;
  order_reference: string;
  order_status: string;
  customer_full_name: string;
  customer_email: string;
  provider: PaymentProvider | string;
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

export interface AdminPaymentOrderSummary {
  id: string;
  order_reference: string;
  order_status: string;
  subtotal_etb: number;
  delivery_fee_etb: number;
  total_etb: number;
  total_quantity: number;
  currency: string;
  cancellation_reason: string | null;
  cancelled_at: string | null;
  stock_restored_at: string | null;
  placed_at: string;
}

export interface AdminPaymentCustomerSummary {
  id: string;
  full_name: string;
  email: string;
  phone_number: string | null;
}

export interface AdminPaymentDetail {
  id: string;
  order_id: string;
  customer_id: string;
  provider: PaymentProvider | string;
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
  order: AdminPaymentOrderSummary;
  customer: AdminPaymentCustomerSummary;
}

export interface AdminPaymentsQuery {
  provider?: PaymentProvider | string;
  payment_status?: PaymentStatus | string;
  is_server_verified?: boolean;
  requires_refund_review?: boolean;
  search?: string;
  page: number;
  limit: number;
}

export interface AdminPaymentsPagination {
  page: number;
  limit: number;
  total: number;
  total_pages: number;
}

export interface AdminPaymentsListResponse {
  payments: AdminPaymentSummary[];
  pagination: AdminPaymentsPagination;
}

export interface AdminPaymentDetailResponse {
  payment: AdminPaymentDetail;
}

export interface VerifyPaymentResult {
  payment_id: string;
  order_id: string;
  order_reference: string;
  order_status: string;
  tx_ref: string;
  provider_reference: string | null;
  amount_etb: number;
  amount_minor: number;
  currency: string;
  payment_status: PaymentStatus | string;
  is_server_verified: boolean;
  verified_at: string | null;
  requires_refund_review: boolean;
  refund_review_reason: string | null;
  outcome: string;
}

export interface AdminReverifyPaymentResult {
  payment: AdminPaymentDetail;
  verification: VerifyPaymentResult;
}

export interface RefundPaymentInput {
  refund_reference: string;
  refund_notes: string;
}

export interface AdminRefundPaymentResult {
  payment: AdminPaymentDetail;
  history_id: string;
}
