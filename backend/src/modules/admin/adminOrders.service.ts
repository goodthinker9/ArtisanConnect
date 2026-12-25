import { PoolClient } from 'pg';

import { withAuthenticatedUser } from '../../config/db';
import { AppError } from '../../utils/errors';
import {
  AdminOrdersQuery,
  CancelOrderInput,
  OrderStatus,
  PaymentStatus,
  TransitionOrderStatusInput,
} from './adminOrders.schemas';

export interface AdminOrderSummary {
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
  delivery_status: string | null;
  payment_status: PaymentStatus | string | null;
  requires_refund_review: boolean;
  placed_at: string;
  created_at: string;
  updated_at: string;
}

export interface PaginatedAdminOrdersResult {
  orders: AdminOrderSummary[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    total_pages: number;
  };
}

export interface AdminOrderCustomer {
  id: string;
  full_name: string;
  email: string;
  phone_number: string | null;
}

export interface AdminOrderRecord {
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

export interface AdminOrderDelivery {
  id: string;
  delivery_partner: string | null;
  tracking_number: string | null;
  delivery_status: string;
  estimated_fee_etb: number | null;
  dispatched_at: string | null;
  delivered_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminDeliveryTrackingEvent {
  id: string;
  event_status: string;
  location: string | null;
  description: string;
  recorded_by: string | null;
  occurred_at: string;
  created_at: string;
}

export interface AdminOrderDetailResult {
  order: AdminOrderRecord;
  items: AdminOrderItem[];
  address: AdminOrderAddress | null;
  payments: AdminOrderPayment[];
  delivery: AdminOrderDelivery | null;
  tracking_events: AdminDeliveryTrackingEvent[];
  status_history: AdminOrderStatusHistoryEntry[];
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

export interface AdminOrderTransitionResult extends AdminOrderDetailResult {
  transition: AdminOrderTransitionSummary;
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

async function runAdminNotificationSavepoint(
  client: PoolClient,
  context: { orderId: string } | { paymentId: string } | { orderItemId: string; fulfillmentId: string },
  fnName: 'notify_order_status_changed' | 'notify_refund_review' | 'notify_fulfillment_transition',
  savepointName: string
): Promise<void> {
  await client.query(`SAVEPOINT ${savepointName}`);
  try {
    const id =
      'orderId' in context
        ? context.orderId
        : 'paymentId' in context
          ? context.paymentId
          : context.fulfillmentId;
    await client.query(`SELECT public.${fnName}($1::uuid)`, [id]);
    await client.query(`RELEASE SAVEPOINT ${savepointName}`);
  } catch (err) {
    await client.query(`ROLLBACK TO SAVEPOINT ${savepointName}`).catch(() => {});
    await client.query(`RELEASE SAVEPOINT ${savepointName}`).catch(() => {});
    const dbErr = err as { code?: string };
    console.error('Order notification failed (best-effort):', {
      ...context,
      function: fnName,
      code: dbErr?.code ?? null,
    });
  }
}

function mapAdminOrderRpcError(err: unknown): AppError | null {
  const pgErr = err as { code?: string; message?: string };
  if (!pgErr || typeof pgErr.code !== 'string') {
    return null;
  }

  if (pgErr.code === '22P02') {
    return new AppError(400, 'INVALID_INPUT_FORMAT', 'Invalid identifier or input format.');
  }

  if (pgErr.code === '42501') {
    return new AppError(403, 'FORBIDDEN', 'You do not have permission to manage orders.');
  }

  if (pgErr.code !== 'P0001') {
    return null;
  }

  const msg = pgErr.message ?? '';

  if (
    msg.includes('Authentication is required') ||
    msg.includes('Authenticated administrator profile does not exist')
  ) {
    return new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
  if (msg.includes('Account is ')) {
    return new AppError(403, 'ACCOUNT_INACTIVE', msg);
  }
  if (msg.includes('Only administrator accounts')) {
    return new AppError(
      403,
      'FORBIDDEN_ROLE',
      'Only active administrator accounts can manage orders.'
    );
  }
  if (msg.includes('Order not found')) {
    return new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
  }
  if (
    msg.includes('Order ID is required') ||
    msg.includes('Unsupported admin target order status') ||
    msg.includes('Order status notes cannot exceed') ||
    msg.includes('A cancellation reason') ||
    msg.includes('Cancellation reason cannot exceed')
  ) {
    return new AppError(400, 'VALIDATION_ERROR', msg);
  }
  if (
    msg.includes('cannot transition further') ||
    msg.includes('Shipped orders cannot be cancelled') ||
    msg.includes('cannot be cancelled') ||
    msg.includes('Stock has already been restored') ||
    msg.includes('Unpaid pending orders cannot enter fulfillment') ||
    msg.includes('without a server-verified succeeded payment') ||
    msg.includes('Invalid order status transition')
  ) {
    return new AppError(409, 'INVALID_ORDER_TRANSITION', msg);
  }
  if (
    msg.includes('Cannot restore stock:') ||
    msg.includes('Failed to restore stock') ||
    msg.includes('Inconsistent succeeded payment')
  ) {
    return new AppError(
      409,
      'ORDER_STATE_CONFLICT',
      'Order state or inventory integrity prevented this operation.'
    );
  }

  return null;
}

export async function listAdminOrders(
  adminUserId: string,
  query: AdminOrdersQuery
): Promise<PaginatedAdminOrdersResult> {
  return withAuthenticatedUser(adminUserId, async (client) => {
    try {
      const params: unknown[] = [];
      const where: string[] = [];

      if (query.status) {
        params.push(query.status);
        where.push(`o.order_status = $${params.length}`);
      }

      if (query.payment_status) {
        params.push(query.payment_status);
        where.push(`lp.payment_status = $${params.length}`);
      }

      if (query.requires_refund_review !== undefined) {
        if (query.requires_refund_review) {
          where.push(
            `EXISTS (SELECT 1 FROM public.payments rp WHERE rp.order_id = o.id AND rp.requires_refund_review = TRUE)`
          );
        } else {
          where.push(
            `NOT EXISTS (SELECT 1 FROM public.payments rp WHERE rp.order_id = o.id AND rp.requires_refund_review = TRUE)`
          );
        }
      }

      if (query.search) {
        const escaped = escapeLikePattern(query.search);
        params.push(`%${escaped}%`);
        const p = `$${params.length}`;
        where.push(
          `(o.order_reference ILIKE ${p} ESCAPE '\\' OR u.full_name ILIKE ${p} ESCAPE '\\' OR u.email ILIKE ${p} ESCAPE '\\')`
        );
      }

      const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
      const latestPaymentJoin = `
        LEFT JOIN LATERAL (
          SELECT p.payment_status
          FROM public.payments p
          WHERE p.order_id = o.id
          ORDER BY p.created_at DESC, p.id DESC
          LIMIT 1
        ) lp ON TRUE`;
      const offset = (query.page - 1) * query.limit;

      const countRes = await client.query<{ total: string }>(
        `SELECT COUNT(*)::text AS total
         FROM public.orders o
         JOIN public.users u ON u.id = o.customer_id
         ${latestPaymentJoin}
         ${whereSql}`,
        params
      );
      const total = Number(countRes.rows[0]?.total ?? 0);

      const listParams = [...params, query.limit, offset];
      const limitParam = `$${listParams.length - 1}`;
      const offsetParam = `$${listParams.length}`;

      const rowsRes = await client.query<{
        id: string;
        order_reference: string;
        customer_id: string;
        customer_full_name: string;
        customer_email: string;
        order_status: string;
        subtotal_etb: string | number;
        delivery_fee_etb: string | number;
        total_etb: string | number;
        total_quantity: number;
        currency: string;
        delivery_status: string | null;
        payment_status: string | null;
        requires_refund_review: boolean;
        placed_at: string;
        created_at: string;
        updated_at: string;
      }>(
        `SELECT o.id,
                o.order_reference,
                o.customer_id,
                u.full_name AS customer_full_name,
                u.email AS customer_email,
                o.order_status,
                o.subtotal_etb,
                o.delivery_fee_etb,
                o.total_etb,
                o.total_quantity,
                o.currency,
                d.delivery_status,
                lp.payment_status,
                EXISTS (
                  SELECT 1
                  FROM public.payments rp
                  WHERE rp.order_id = o.id
                    AND rp.requires_refund_review = TRUE
                ) AS requires_refund_review,
                o.placed_at,
                o.created_at,
                o.updated_at
         FROM public.orders o
         JOIN public.users u ON u.id = o.customer_id
         LEFT JOIN public.deliveries d ON d.order_id = o.id
         ${latestPaymentJoin}
         ${whereSql}
         ORDER BY o.placed_at DESC, o.id DESC
         LIMIT ${limitParam} OFFSET ${offsetParam}`,
        listParams
      );

      const orders: AdminOrderSummary[] = rowsRes.rows.map((row) => ({
        id: row.id,
        order_reference: row.order_reference,
        customer_id: row.customer_id,
        customer_full_name: row.customer_full_name,
        customer_email: row.customer_email,
        order_status: row.order_status,
        subtotal_etb: Number(row.subtotal_etb),
        delivery_fee_etb: Number(row.delivery_fee_etb),
        total_etb: Number(row.total_etb),
        total_quantity: row.total_quantity,
        currency: row.currency,
        delivery_status: row.delivery_status ?? null,
        payment_status: row.payment_status ?? null,
        requires_refund_review: Boolean(row.requires_refund_review),
        placed_at: row.placed_at,
        created_at: row.created_at,
        updated_at: row.updated_at,
      }));

      return {
        orders,
        pagination: {
          page: query.page,
          limit: query.limit,
          total,
          total_pages: total === 0 ? 0 : Math.ceil(total / query.limit),
        },
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      logDbError('admin orders read operation', err);
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to list orders.');
    }
  });
}

async function loadAdminOrderDetail(
  client: PoolClient,
  orderId: string
): Promise<AdminOrderDetailResult> {
  const orderRes = await client.query<{
    id: string;
    order_reference: string;
    customer_id: string;
    order_status: string;
    subtotal_etb: string | number;
    delivery_fee_etb: string | number;
    total_etb: string | number;
    total_quantity: number;
    currency: string;
    cancellation_reason: string | null;
    cancelled_at: string | null;
    stock_restored_at: string | null;
    placed_at: string;
    created_at: string;
    updated_at: string;
    customer_full_name: string;
    customer_email: string;
    customer_phone_number: string | null;
  }>(
    `SELECT o.id,
            o.order_reference,
            o.customer_id,
            o.order_status,
            o.subtotal_etb,
            o.delivery_fee_etb,
            o.total_etb,
            o.total_quantity,
            o.currency,
            o.cancellation_reason,
            o.cancelled_at,
            o.stock_restored_at,
            o.placed_at,
            o.created_at,
            o.updated_at,
            u.full_name AS customer_full_name,
            u.email AS customer_email,
            u.phone_number AS customer_phone_number
     FROM public.orders o
     JOIN public.users u ON u.id = o.customer_id
     WHERE o.id = $1`,
    [orderId]
  );

  const orderRow = orderRes.rows[0];
  if (!orderRow) {
    throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
  }

  const itemsRes = await client.query<{
    id: string;
    product_id: string;
    product_variant_id: string;
    artisan_profile_id: string;
    product_name_snapshot: string;
    artisan_name_snapshot: string;
    variant_title_snapshot: string;
    selected_variations_snapshot: Record<string, unknown> | null;
    quantity: number;
    unit_price_etb: string | number;
    line_total_etb: string | number;
  }>(
    `SELECT id,
            product_id,
            product_variant_id,
            artisan_profile_id,
            product_name_snapshot,
            artisan_name_snapshot,
            variant_title_snapshot,
            selected_variations_snapshot,
            quantity,
            unit_price_etb,
            line_total_etb
     FROM public.order_items
     WHERE order_id = $1
     ORDER BY created_at ASC, id ASC`,
    [orderId]
  );

  const addressRes = await client.query<AdminOrderAddress>(
    `SELECT recipient_name,
            phone_number,
            region,
            city,
            street_address,
            delivery_instructions
     FROM public.order_addresses
     WHERE order_id = $1`,
    [orderId]
  );

  // Explicit payment allowlist: NEVER select raw_verification_payload or idempotency_key.
  const paymentsRes = await client.query<{
    id: string;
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
    `SELECT id,
            provider,
            tx_ref,
            provider_reference,
            amount_etb,
            currency,
            payment_status,
            is_server_verified,
            verified_at,
            failure_reason,
            requires_refund_review,
            refund_review_reason,
            refund_review_flagged_at,
            refunded_at,
            refunded_by,
            refund_reference,
            refund_notes,
            created_at,
            updated_at
     FROM public.payments
     WHERE order_id = $1
     ORDER BY created_at DESC, id DESC`,
    [orderId]
  );

  const deliveryRes = await client.query<{
    id: string;
    delivery_partner: string | null;
    tracking_number: string | null;
    delivery_status: string;
    estimated_fee_etb: string | number | null;
    dispatched_at: string | null;
    delivered_at: string | null;
    notes: string | null;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT id,
            delivery_partner,
            tracking_number,
            delivery_status,
            estimated_fee_etb,
            dispatched_at,
            delivered_at,
            notes,
            created_at,
            updated_at
     FROM public.deliveries
     WHERE order_id = $1`,
    [orderId]
  );

  const deliveryRow = deliveryRes.rows[0] ?? null;

  let trackingEvents: AdminDeliveryTrackingEvent[] = [];
  if (deliveryRow) {
    const eventsRes = await client.query<AdminDeliveryTrackingEvent>(
      `SELECT id,
              event_status,
              location,
              description,
              recorded_by,
              occurred_at,
              created_at
       FROM public.delivery_tracking_events
       WHERE delivery_id = $1
       ORDER BY occurred_at ASC, created_at ASC, id ASC`,
      [deliveryRow.id]
    );
    trackingEvents = eventsRes.rows;
  }

  const historyRes = await client.query<AdminOrderStatusHistoryEntry>(
    `SELECT h.id,
            h.previous_status,
            h.new_status,
            h.action_type,
            h.reason,
            h.notes,
            h.admin_id,
            au.full_name AS admin_full_name,
            au.email AS admin_email,
            h.created_at
     FROM public.order_status_history h
     LEFT JOIN public.users au ON au.id = h.admin_id
     WHERE h.order_id = $1
     ORDER BY h.created_at ASC, h.id ASC`,
    [orderId]
  );

  return {
    order: {
      id: orderRow.id,
      order_reference: orderRow.order_reference,
      customer_id: orderRow.customer_id,
      customer: {
        id: orderRow.customer_id,
        full_name: orderRow.customer_full_name,
        email: orderRow.customer_email,
        phone_number: orderRow.customer_phone_number,
      },
      order_status: orderRow.order_status,
      subtotal_etb: Number(orderRow.subtotal_etb),
      delivery_fee_etb: Number(orderRow.delivery_fee_etb),
      total_etb: Number(orderRow.total_etb),
      total_quantity: orderRow.total_quantity,
      currency: orderRow.currency,
      cancellation_reason: orderRow.cancellation_reason,
      cancelled_at: orderRow.cancelled_at,
      stock_restored_at: orderRow.stock_restored_at,
      placed_at: orderRow.placed_at,
      created_at: orderRow.created_at,
      updated_at: orderRow.updated_at,
    },
    items: itemsRes.rows.map((item) => ({
      id: item.id,
      product_id: item.product_id,
      product_variant_id: item.product_variant_id,
      artisan_profile_id: item.artisan_profile_id,
      product_name_snapshot: item.product_name_snapshot,
      artisan_name_snapshot: item.artisan_name_snapshot,
      variant_title_snapshot: item.variant_title_snapshot,
      selected_variations_snapshot: item.selected_variations_snapshot ?? {},
      quantity: item.quantity,
      unit_price_etb: Number(item.unit_price_etb),
      line_total_etb: Number(item.line_total_etb),
    })),
    address: addressRes.rows[0] ?? null,
    payments: paymentsRes.rows.map((payment) => ({
      id: payment.id,
      provider: payment.provider,
      tx_ref: payment.tx_ref,
      provider_reference: payment.provider_reference,
      amount_etb: Number(payment.amount_etb),
      currency: payment.currency,
      payment_status: payment.payment_status,
      is_server_verified: payment.is_server_verified,
      verified_at: payment.verified_at,
      failure_reason: payment.failure_reason,
      requires_refund_review: Boolean(payment.requires_refund_review),
      refund_review_reason: payment.refund_review_reason,
      refund_review_flagged_at: payment.refund_review_flagged_at,
      refunded_at: payment.refunded_at,
      refunded_by: payment.refunded_by,
      refund_reference: payment.refund_reference,
      refund_notes: payment.refund_notes,
      created_at: payment.created_at,
      updated_at: payment.updated_at,
    })),
    delivery: deliveryRow
      ? {
          id: deliveryRow.id,
          delivery_partner: deliveryRow.delivery_partner,
          tracking_number: deliveryRow.tracking_number,
          delivery_status: deliveryRow.delivery_status,
          estimated_fee_etb:
            deliveryRow.estimated_fee_etb === null
              ? null
              : Number(deliveryRow.estimated_fee_etb),
          dispatched_at: deliveryRow.dispatched_at,
          delivered_at: deliveryRow.delivered_at,
          notes: deliveryRow.notes,
          created_at: deliveryRow.created_at,
          updated_at: deliveryRow.updated_at,
        }
      : null,
    tracking_events: trackingEvents,
    status_history: historyRes.rows.map((entry) => ({
      id: entry.id,
      previous_status: entry.previous_status,
      new_status: entry.new_status,
      action_type: entry.action_type,
      reason: entry.reason,
      notes: entry.notes,
      admin_id: entry.admin_id,
      admin_full_name: entry.admin_full_name ?? null,
      admin_email: entry.admin_email ?? null,
      created_at: entry.created_at,
    })),
  };
}

export async function getAdminOrderById(
  adminUserId: string,
  orderId: string
): Promise<AdminOrderDetailResult> {
  return withAuthenticatedUser(adminUserId, async (client) => {
    try {
      return await loadAdminOrderDetail(client, orderId);
    } catch (err) {
      if (err instanceof AppError) throw err;
      logDbError('admin orders read operation', err);
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to retrieve order details.');
    }
  });
}

async function runAdminOrderTransitionRpc(
  adminUserId: string,
  orderId: string,
  targetStatus: 'processing' | 'shipped' | 'delivered' | 'cancelled',
  reason: string | null,
  notes: string | null
): Promise<AdminOrderTransitionResult> {
  return withAuthenticatedUser(adminUserId, async (client) => {
    try {
      const rpcRes = await client.query<{
        order_id: string;
        order_reference: string;
        previous_status: string;
        order_status: string;
        stock_restored_at: string | null;
        cancellation_reason: string | null;
        cancelled_at: string | null;
        refund_review_flagged: boolean;
        history_id: string;
        updated_at: string;
      }>(
        `SELECT order_id,
                order_reference,
                previous_status,
                order_status,
                stock_restored_at,
                cancellation_reason,
                cancelled_at,
                refund_review_flagged,
                history_id,
                updated_at
         FROM public.admin_transition_order_status($1::uuid, $2::text, $3::text, $4::text)`,
        [orderId, targetStatus, reason, notes]
      );

      const transitionRow = rpcRes.rows[0];
      if (!transitionRow) {
        throw new AppError(500, 'INTERNAL_ERROR', 'Failed to update order status.');
      }

      const statusChanged = transitionRow.previous_status !== transitionRow.order_status;
      if (statusChanged) {
        await runAdminNotificationSavepoint(
          client,
          { orderId: transitionRow.order_id },
          'notify_order_status_changed',
          'sp_notify_order_status_changed'
        );
      }

      if (Boolean(transitionRow.refund_review_flagged)) {
        const refundPaymentRes = await client.query<{ id: string }>(
          `SELECT p.id
           FROM public.payments p
           WHERE p.order_id = $1
             AND p.requires_refund_review = TRUE
             AND p.payment_status = 'succeeded'
             AND p.is_server_verified = TRUE
           ORDER BY p.refund_review_flagged_at DESC NULLS LAST, p.created_at DESC, p.id DESC
           LIMIT 1`,
          [transitionRow.order_id]
        );
        const refundPaymentId = refundPaymentRes.rows[0]?.id;
        if (refundPaymentId) {
          await runAdminNotificationSavepoint(
            client,
            { paymentId: refundPaymentId },
            'notify_refund_review',
            'sp_notify_refund_review'
          );
        } else {
          console.error('Refund review notification skipped: flagged payment not found', {
            orderId: transitionRow.order_id,
            function: 'notify_refund_review',
            code: null,
          });
        }
      }

      if (statusChanged && transitionRow.order_status === 'cancelled') {
        const cancelledFulfillmentsRes = await client.query<{
          fulfillment_id: string;
          order_item_id: string;
        }>(
          `SELECT f.id AS fulfillment_id, f.order_item_id
           FROM public.order_item_fulfillments f
           WHERE f.order_id = $1
             AND f.fulfillment_status = 'cancelled'
           ORDER BY f.id ASC`,
          [transitionRow.order_id]
        );
        for (let i = 0; i < cancelledFulfillmentsRes.rows.length; i += 1) {
          const fulfillment = cancelledFulfillmentsRes.rows[i];
          await runAdminNotificationSavepoint(
            client,
            {
              orderItemId: fulfillment.order_item_id,
              fulfillmentId: fulfillment.fulfillment_id,
            },
            'notify_fulfillment_transition',
            `sp_notify_fulfillment_cancelled_${i + 1}`
          );
        }
      }

      const detail = await loadAdminOrderDetail(client, transitionRow.order_id);

      return {
        ...detail,
        transition: {
          previous_status: transitionRow.previous_status,
          order_status: transitionRow.order_status,
          stock_restored_at: transitionRow.stock_restored_at,
          cancellation_reason: transitionRow.cancellation_reason,
          cancelled_at: transitionRow.cancelled_at,
          refund_review_flagged: Boolean(transitionRow.refund_review_flagged),
          history_id: transitionRow.history_id,
          updated_at: transitionRow.updated_at,
        },
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      const mapped = mapAdminOrderRpcError(err);
      if (mapped) throw mapped;
      logDbError('admin order status transition', err);
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to update order status.');
    }
  });
}

export async function transitionAdminOrderStatus(
  adminUserId: string,
  orderId: string,
  input: TransitionOrderStatusInput
): Promise<AdminOrderTransitionResult> {
  return runAdminOrderTransitionRpc(
    adminUserId,
    orderId,
    input.target_status,
    null,
    input.notes ?? null
  );
}

export async function cancelAdminOrder(
  adminUserId: string,
  orderId: string,
  input: CancelOrderInput
): Promise<AdminOrderTransitionResult> {
  return runAdminOrderTransitionRpc(
    adminUserId,
    orderId,
    'cancelled',
    input.reason,
    input.notes ?? null
  );
}
