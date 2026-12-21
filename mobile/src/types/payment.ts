import { OrderStatus, PaymentProvider, PaymentStatus } from '@/types/order';

export type PaymentVerificationOutcome =
  | 'confirmed'
  | 'already_verified'
  | 'already_verified_refund_review'
  | 'flagged_for_refund_review'
  | 'already_refunded'
  | 'preserved_existing_success'
  | 'preserved_terminal_status'
  | 'pending'
  | 'already_pending'
  | 'failed'
  | 'already_failed'
  | 'cancelled'
  | 'already_cancelled';

export interface InitiatePaymentRequest {
  order_id: string;
  idempotency_key?: string;
  return_url?: string;
}

export interface InitiatePaymentResult {
  payment_id: string;
  order_id: string;
  order_reference: string;
  tx_ref: string;
  provider: PaymentProvider | string;
  amount_etb: number;
  amount_minor: number;
  currency: string;
  payment_status: PaymentStatus | string;
  checkout_url: string;
  is_replay: boolean;
  created_at: string;
}

export interface VerifyPaymentResult {
  payment_id: string;
  order_id: string;
  order_reference: string;
  order_status: OrderStatus | string;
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
  outcome: PaymentVerificationOutcome | string;
}
