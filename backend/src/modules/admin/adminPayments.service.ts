import { withAuthenticatedUser } from '../../config/db';
import { AppError } from '../../utils/errors';
import {
  PaymentsServiceDeps,
  VerifyPaymentResult,
  reverifyPaymentForAdmin,
} from '../payments/payments.service';
import { AdminPaymentsQuery, RefundPaymentInput } from './adminPayments.schemas';

export interface AdminPaymentSummary {
  id: string;
  order_id: string;
  customer_id: string;
  order_reference: string;
  order_status: string;
  customer_full_name: string;
  customer_email: string;
  provider: string;
  tx_ref: string;
  provider_reference: string | null;
  amount_etb: number;
  currency: string;
  payment_status: string;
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

export interface PaginatedAdminPaymentsResult {
  payments: AdminPaymentSummary[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    total_pages: number;
  };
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
  provider: string;
  tx_ref: string;
  provider_reference: string | null;
  amount_etb: number;
  currency: string;
  payment_status: string;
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

export interface AdminReverifyPaymentResult {
  payment: AdminPaymentDetail;
  verification: VerifyPaymentResult;
}

export interface AdminRefundPaymentResult {
  payment: AdminPaymentDetail;
  history_id: string;
}

function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, '\\$&');
}

function logDbError(operation: string, err: unknown): void {
  const dbErr = err as { code?: string; constraint?: string };
  console.error(`Database error during ${operation}:`, {
    code: dbErr?.code ?? null,
    constraint: dbErr?.constraint ?? null,
  });
}

export async function listAdminPayments(
  adminUserId: string,
  query: AdminPaymentsQuery
): Promise<PaginatedAdminPaymentsResult> {
  return withAuthenticatedUser(adminUserId, async (client) => {
    try {
      const params: unknown[] = [];
      const where: string[] = [];

      if (query.provider) {
        params.push(query.provider);
        where.push(`p.provider = $${params.length}`);
      }

      if (query.payment_status) {
        params.push(query.payment_status);
        where.push(`p.payment_status = $${params.length}`);
      }

      if (query.is_server_verified !== undefined) {
        params.push(query.is_server_verified);
        where.push(`p.is_server_verified = $${params.length}`);
      }

      if (query.requires_refund_review !== undefined) {
        params.push(query.requires_refund_review);
        where.push(`p.requires_refund_review = $${params.length}`);
      }

      if (query.search) {
        const escaped = escapeLikePattern(query.search);
        params.push(`%${escaped}%`);
        const p = `$${params.length}`;
        where.push(
          `(o.order_reference ILIKE ${p} ESCAPE '\\' OR p.tx_ref ILIKE ${p} ESCAPE '\\' OR COALESCE(p.provider_reference, '') ILIKE ${p} ESCAPE '\\' OR u.full_name ILIKE ${p} ESCAPE '\\' OR u.email ILIKE ${p} ESCAPE '\\')`
        );
      }

      const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
      const offset = (query.page - 1) * query.limit;

      // Sequential queries on single PoolClient (never Promise.all).
      // Joins are strictly many-to-one so payment rows are never duplicated.
      const countRes = await client.query<{ total: string }>(
        `SELECT COUNT(*)::text AS total
         FROM public.payments p
         JOIN public.orders o ON o.id = p.order_id
         JOIN public.users u ON u.id = p.customer_id
         ${whereSql}`,
        params
      );
      const total = Number(countRes.rows[0]?.total ?? 0);

      const listParams = [...params, query.limit, offset];
      const limitParam = `$${listParams.length - 1}`;
      const offsetParam = `$${listParams.length}`;

      // Explicit allowlist: NEVER select raw_verification_payload or idempotency_key.
      const rowsRes = await client.query<{
        id: string;
        order_id: string;
        customer_id: string;
        order_reference: string;
        order_status: string;
        customer_full_name: string;
        customer_email: string;
        provider: string;
        tx_ref: string;
        provider_reference: string | null;
        amount_etb: string | number;
        currency: string;
        payment_status: string;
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
      }>(
        `SELECT p.id,
                p.order_id,
                p.customer_id,
                o.order_reference,
                o.order_status,
                u.full_name AS customer_full_name,
                u.email AS customer_email,
                p.provider,
                p.tx_ref,
                p.provider_reference,
                p.amount_etb,
                p.currency,
                p.payment_status,
                p.is_server_verified,
                p.verified_at,
                p.failure_reason,
                p.requires_refund_review,
                p.refund_review_reason,
                p.refund_review_flagged_at,
                p.refunded_at,
                p.refunded_by,
                p.refund_reference,
                p.refund_notes,
                p.created_at,
                p.updated_at
         FROM public.payments p
         JOIN public.orders o ON o.id = p.order_id
         JOIN public.users u ON u.id = p.customer_id
         ${whereSql}
         ORDER BY p.created_at DESC, p.id DESC
         LIMIT ${limitParam} OFFSET ${offsetParam}`,
        listParams
      );

      const payments: AdminPaymentSummary[] = rowsRes.rows.map((row) => ({
        id: row.id,
        order_id: row.order_id,
        customer_id: row.customer_id,
        order_reference: row.order_reference,
        order_status: row.order_status,
        customer_full_name: row.customer_full_name,
        customer_email: row.customer_email,
        provider: row.provider,
        tx_ref: row.tx_ref,
        provider_reference: row.provider_reference,
        amount_etb: Number(row.amount_etb),
        currency: row.currency.trim(),
        payment_status: row.payment_status,
        is_server_verified: row.is_server_verified,
        verified_at: row.verified_at,
        failure_reason: row.failure_reason,
        requires_refund_review: Boolean(row.requires_refund_review),
        refund_review_reason: row.refund_review_reason,
        refund_review_flagged_at: row.refund_review_flagged_at,
        refunded_at: row.refunded_at,
        refunded_by: row.refunded_by,
        refund_reference: row.refund_reference,
        refund_notes: row.refund_notes,
        created_at: row.created_at,
        updated_at: row.updated_at,
      }));

      return {
        payments,
        pagination: {
          page: query.page,
          limit: query.limit,
          total,
          total_pages: total === 0 ? 0 : Math.ceil(total / query.limit),
        },
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      logDbError('listAdminPayments', err);
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to list payments.');
    }
  });
}

export async function getAdminPaymentById(
  adminUserId: string,
  paymentId: string
): Promise<AdminPaymentDetail> {
  return withAuthenticatedUser(adminUserId, async (client) => {
    try {
      // Explicit allowlist: NEVER select raw_verification_payload or idempotency_key.
      const res = await client.query<{
        id: string;
        order_id: string;
        customer_id: string;
        provider: string;
        tx_ref: string;
        provider_reference: string | null;
        amount_etb: string | number;
        currency: string;
        payment_status: string;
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
        order_reference: string;
        order_status: string;
        subtotal_etb: string | number;
        delivery_fee_etb: string | number;
        total_etb: string | number;
        total_quantity: number;
        order_currency: string;
        cancellation_reason: string | null;
        cancelled_at: string | null;
        stock_restored_at: string | null;
        placed_at: string;
        customer_full_name: string;
        customer_email: string;
        customer_phone_number: string | null;
      }>(
        `SELECT p.id,
                p.order_id,
                p.customer_id,
                p.provider,
                p.tx_ref,
                p.provider_reference,
                p.amount_etb,
                p.currency,
                p.payment_status,
                p.is_server_verified,
                p.verified_at,
                p.failure_reason,
                p.requires_refund_review,
                p.refund_review_reason,
                p.refund_review_flagged_at,
                p.refunded_at,
                p.refunded_by,
                p.refund_reference,
                p.refund_notes,
                p.created_at,
                p.updated_at,
                o.order_reference,
                o.order_status,
                o.subtotal_etb,
                o.delivery_fee_etb,
                o.total_etb,
                o.total_quantity,
                o.currency AS order_currency,
                o.cancellation_reason,
                o.cancelled_at,
                o.stock_restored_at,
                o.placed_at,
                u.full_name AS customer_full_name,
                u.email AS customer_email,
                u.phone_number AS customer_phone_number
         FROM public.payments p
         JOIN public.orders o ON o.id = p.order_id
         JOIN public.users u ON u.id = p.customer_id
         WHERE p.id = $1`,
        [paymentId]
      );

      const row = res.rows[0];
      if (!row) {
        throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Payment transaction not found.');
      }

      return {
        id: row.id,
        order_id: row.order_id,
        customer_id: row.customer_id,
        provider: row.provider,
        tx_ref: row.tx_ref,
        provider_reference: row.provider_reference,
        amount_etb: Number(row.amount_etb),
        currency: row.currency.trim(),
        payment_status: row.payment_status,
        is_server_verified: row.is_server_verified,
        verified_at: row.verified_at,
        failure_reason: row.failure_reason,
        requires_refund_review: Boolean(row.requires_refund_review),
        refund_review_reason: row.refund_review_reason,
        refund_review_flagged_at: row.refund_review_flagged_at,
        refunded_at: row.refunded_at,
        refunded_by: row.refunded_by,
        refund_reference: row.refund_reference,
        refund_notes: row.refund_notes,
        created_at: row.created_at,
        updated_at: row.updated_at,
        order: {
          id: row.order_id,
          order_reference: row.order_reference,
          order_status: row.order_status,
          subtotal_etb: Number(row.subtotal_etb),
          delivery_fee_etb: Number(row.delivery_fee_etb),
          total_etb: Number(row.total_etb),
          total_quantity: row.total_quantity,
          currency: row.order_currency.trim(),
          cancellation_reason: row.cancellation_reason,
          cancelled_at: row.cancelled_at,
          stock_restored_at: row.stock_restored_at,
          placed_at: row.placed_at,
        },
        customer: {
          id: row.customer_id,
          full_name: row.customer_full_name,
          email: row.customer_email,
          phone_number: row.customer_phone_number,
        },
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      logDbError('getAdminPaymentById', err);
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to retrieve payment details.');
    }
  });
}

export async function adminReverifyPayment(
  adminUserId: string,
  paymentId: string,
  deps?: PaymentsServiceDeps
): Promise<AdminReverifyPaymentResult> {
  const verification = await reverifyPaymentForAdmin(adminUserId, paymentId, deps);
  // Reload through authenticated allowlisted read so raw_verification_payload stays inaccessible.
  const payment = await getAdminPaymentById(adminUserId, paymentId);
  return { payment, verification };
}

function mapAdminPaymentRefundRpcError(err: unknown): AppError | null {
  const pgErr = err as { code?: string; message?: string };
  if (!pgErr || typeof pgErr.code !== 'string') {
    return null;
  }

  if (pgErr.code === '22P02') {
    return new AppError(400, 'INVALID_INPUT_FORMAT', 'Invalid identifier or input format.');
  }

  if (pgErr.code === '42501') {
    return new AppError(403, 'FORBIDDEN', 'You do not have permission to record payment refunds.');
  }

  if (pgErr.code !== 'P0001') {
    return null;
  }

  const msg = pgErr.message ?? '';

  if (msg.includes('Authentication is required')) {
    return new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
  if (msg.includes('Authenticated administrator profile does not exist')) {
    return new AppError(401, 'UNAUTHORIZED', 'Authenticated user profile does not exist.');
  }
  if (msg.includes('Account is ')) {
    return new AppError(403, 'ACCOUNT_INACTIVE', msg);
  }
  if (msg.includes('Only administrator accounts')) {
    return new AppError(
      403,
      'FORBIDDEN_ROLE',
      'Only active administrator accounts can record payment refunds.'
    );
  }
  if (msg.includes('Payment ID is required')) {
    return new AppError(400, 'VALIDATION_ERROR', 'Payment ID is required.');
  }
  if (msg.includes('Refund reference must be between')) {
    return new AppError(400, 'VALIDATION_ERROR', msg);
  }
  if (msg.includes('Refund notes must be between')) {
    return new AppError(400, 'VALIDATION_ERROR', msg);
  }
  if (msg.includes('Payment not found')) {
    return new AppError(404, 'PAYMENT_NOT_FOUND', 'Payment transaction not found.');
  }
  if (msg.includes('Order not found for payment')) {
    return new AppError(404, 'ORDER_NOT_FOUND', 'Associated order not found.');
  }
  if (msg.includes('has already been refunded')) {
    return new AppError(409, 'PAYMENT_ALREADY_REFUNDED', 'Payment has already been refunded.');
  }
  if (msg.includes('Only server-verified succeeded payments can be refunded')) {
    return new AppError(409, 'PAYMENT_NOT_REFUNDABLE', msg);
  }
  if (msg.includes('Unverified payment')) {
    return new AppError(409, 'PAYMENT_NOT_VERIFIED', msg);
  }
  if (msg.includes('must be cancelled before recording a payment refund')) {
    return new AppError(409, 'ORDER_NOT_CANCELLED', msg);
  }
  if (msg.includes('could not be locked')) {
    return new AppError(409, 'PAYMENT_STATE_CONFLICT', 'Payment state changed during processing.');
  }

  return null;
}

export async function adminRecordPaymentRefund(
  adminUserId: string,
  paymentId: string,
  input: RefundPaymentInput
): Promise<AdminRefundPaymentResult> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(adminUserId) ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(paymentId)) {
    throw new AppError(400, 'INVALID_INPUT_FORMAT', 'Invalid identifier format.');
  }

  const historyId = await withAuthenticatedUser(adminUserId, async (client) => {
    try {
      const rpcRes = await client.query<{ history_id: string }>(
        `SELECT history_id
         FROM public.admin_record_payment_refund($1::uuid, $2::text, $3::text)`,
        [paymentId, input.refund_reference, input.refund_notes]
      );
      const row = rpcRes.rows[0];
      if (!row) {
        throw new AppError(500, 'INTERNAL_ERROR', 'Failed to record payment refund.');
      }
      return row.history_id;
    } catch (err) {
      if (err instanceof AppError) throw err;
      const mapped = mapAdminPaymentRefundRpcError(err);
      if (mapped) throw mapped;
      const dbErr = err as { code?: string; constraint?: string };
      console.error('Database error during adminRecordPaymentRefund:', {
        code: dbErr?.code ?? null,
        constraint: dbErr?.constraint ?? null,
      });
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to record payment refund.');
    }
  });

  const payment = await getAdminPaymentById(adminUserId, paymentId);
  return { payment, history_id: historyId };
}
