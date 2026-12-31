import { PoolClient } from 'pg';

import {
  withAuthenticatedUser,
  withServiceRolePaymentTransaction,
} from '../../config/db';
import { env } from '../../config/env';
import { AppError } from '../../utils/errors';
import { CustomerReviewRecord } from '../reviews/reviews.service';
import {
  CreateCustomerOrderInput,
  CustomerOrdersQuery,
  OrderStatus,
} from './orders.schemas';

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
  delivery_status: string | null;
  payment_status: string | null;
  item_preview: CustomerOrderItemPreview;
  placed_at: string;
  created_at: string;
  updated_at: string;
}

export interface PaginatedCustomerOrdersResult {
  orders: CustomerOrderSummary[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    total_pages: number;
  };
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
  review: CustomerReviewRecord | null;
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
  provider: string;
  tx_ref: string;
  provider_reference: string | null;
  amount_etb: number;
  currency: string;
  payment_status: string;
  is_server_verified: boolean;
  verified_at: string | null;
  failure_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface CustomerOrderDelivery {
  id: string;
  delivery_partner: string | null;
  tracking_number: string | null;
  delivery_status: string;
  estimated_fee_etb: number | null;
  dispatched_at: string | null;
  delivered_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CustomerDeliveryTrackingEvent {
  id: string;
  event_status: string;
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

function getStoragePublicBaseUrl(): string {
  return `${env.SUPABASE_URL.replace(/\/+$/, '')}/storage/v1/object/public`;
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

function mapOrderRpcError(err: unknown): AppError | null {
  const pgErr = err as { code?: string; message?: string; constraint?: string };
  if (!pgErr || typeof pgErr.code !== 'string') {
    return null;
  }

  if (pgErr.code === '23505') {
    if (pgErr.constraint === 'uq_orders_customer_idempotency') {
      return new AppError(
        409,
        'IDEMPOTENCY_CONFLICT',
        'This idempotency key cannot be reused with different checkout details or an earlier cart.'
      );
    }
    return new AppError(409, 'CONFLICT', 'Order creation conflicted with an existing record.');
  }

  if (pgErr.code === '22P02') {
    return new AppError(400, 'INVALID_INPUT_FORMAT', 'Invalid identifier or input format.');
  }

  if (pgErr.code === '23514' || pgErr.code === '23502') {
    if (pgErr.constraint === 'chk_orders_idempotency_key_valid') {
      return new AppError(
        400,
        'VALIDATION_ERROR',
        'Idempotency key must be between 1 and 128 characters.'
      );
    }
    return new AppError(400, 'CONSTRAINT_VIOLATION', 'Invalid order checkout details.');
  }

  if (pgErr.code === '42501') {
    return new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action.');
  }

  if (pgErr.code !== 'P0001') {
    return null;
  }

  const msg = (pgErr.message ?? '').toLowerCase();

  if (
    msg.includes('authentication is required') ||
    msg.includes('user profile does not exist')
  ) {
    return new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  if (msg.includes('cannot place orders') && msg.includes('account is')) {
    return new AppError(
      403,
      'ACCOUNT_INACTIVE',
      'Your account is inactive and cannot place orders.'
    );
  }

  if (msg.includes('only customer accounts can place orders')) {
    return new AppError(
      403,
      'FORBIDDEN_ROLE',
      'You do not have the required role for this operation.'
    );
  }

  if (msg.includes('idempotency key conflict')) {
    return new AppError(
      409,
      'IDEMPOTENCY_CONFLICT',
      'This idempotency key cannot be reused with different checkout details or an earlier cart.'
    );
  }

  if (msg.includes('delivery address not found')) {
    return new AppError(
      404,
      'ADDRESS_NOT_FOUND',
      'Selected delivery address was not found.'
    );
  }

  if (msg.includes('no active cart') || msg.includes('empty cart')) {
    return new AppError(409, 'CART_EMPTY', 'Your shopping cart is empty.');
  }

  if (msg.includes('not currently accepting orders')) {
    return new AppError(
      409,
      'ARTISAN_NOT_ACCEPTING_ORDERS',
      'One or more artisans in your cart are not currently accepting orders.'
    );
  }

  if (msg.includes('insufficient stock') || msg.includes('invalid quantity')) {
    return new AppError(
      409,
      'INSUFFICIENT_STOCK',
      'One or more items in your cart do not have enough stock remaining.'
    );
  }

  if (
    msg.includes('no longer available') ||
    msg.includes('currently inactive') ||
    msg.includes('currently unavailable')
  ) {
    return new AppError(
      409,
      'ITEM_UNAVAILABLE',
      'One or more items in your cart are no longer available for purchase.'
    );
  }

  if (msg.includes('invalid storage public base url')) {
    logDbError('createCustomerOrder:storageConfig', err);
    return new AppError(500, 'INTERNAL_ERROR', 'Failed to create order.');
  }

  if (
    msg.includes('provide either address_id or delivery_address') ||
    msg.includes('either address_id or delivery_address is required') ||
    msg.includes('idempotency key must be') ||
    msg.includes('delivery_address must be') ||
    msg.includes('unsupported field') ||
    msg.includes('must be a string') ||
    msg.includes('recipient name') ||
    msg.includes('phone number') ||
    msg.includes('region must be') ||
    msg.includes('city must be') ||
    msg.includes('street address') ||
    msg.includes('delivery instructions')
  ) {
    return new AppError(400, 'VALIDATION_ERROR', 'Invalid delivery address or checkout request.');
  }

  logDbError('createCustomerOrder:unmappedP0001', err);
  return new AppError(409, 'ORDER_RULE_VIOLATION', 'Unable to place order with the current checkout details.');
}

async function loadCustomerOrderDetail(
  client: PoolClient,
  customerId: string,
  orderId: string
): Promise<CustomerOrderDetailResult> {
  // Explicit customer_id scope guarantees buyer ownership even though
  // orders RLS also permits artisan sellers to view their own order items.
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
    idempotency_key: string | null;
    cancellation_reason: string | null;
    cancelled_at: string | null;
    placed_at: string;
    created_at: string;
    updated_at: string;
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
            o.idempotency_key,
            o.cancellation_reason,
            o.cancelled_at,
            o.placed_at,
            o.created_at,
            o.updated_at
     FROM public.orders o
     WHERE o.id = $1 AND o.customer_id = $2`,
    [orderId, customerId]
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
    image_url_snapshot: string | null;
    quantity: number;
    unit_price_etb: string | number;
    line_total_etb: string | number;
    review_id: string | null;
    review_order_item_id: string | null;
    review_product_id: string | null;
    review_rating: string | number | null;
    review_title: string | null;
    review_comment: string | null;
    review_is_visible: boolean | null;
    review_created_at: string | null;
    review_updated_at: string | null;
  }>(
    `SELECT oi.id,
            oi.product_id,
            oi.product_variant_id,
            oi.artisan_profile_id,
            oi.product_name_snapshot,
            oi.artisan_name_snapshot,
            oi.variant_title_snapshot,
            oi.selected_variations_snapshot,
            oi.image_url_snapshot,
            oi.quantity,
            oi.unit_price_etb,
            oi.line_total_etb,
            r.id AS review_id,
            r.order_item_id AS review_order_item_id,
            r.product_id AS review_product_id,
            r.rating AS review_rating,
            r.title AS review_title,
            r.comment AS review_comment,
            r.is_visible AS review_is_visible,
            r.created_at AS review_created_at,
            r.updated_at AS review_updated_at
     FROM public.order_items oi
     LEFT JOIN public.reviews r
       ON r.order_item_id = oi.id
      AND r.customer_id = $2
     WHERE oi.order_id = $1
     ORDER BY oi.created_at ASC, oi.id ASC`,
    [orderId, customerId]
  );

  const addressRes = await client.query<CustomerOrderAddress>(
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

  // Explicit allowlist: NEVER select raw_verification_payload.
  // Only expose provider_reference after server verification succeeds.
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
            created_at,
            updated_at
     FROM public.payments
     WHERE order_id = $1 AND customer_id = $2
     ORDER BY created_at DESC, id DESC`,
    [orderId, customerId]
  );

  // Exclude internal delivery.notes from customer responses.
  const deliveryRes = await client.query<{
    id: string;
    delivery_partner: string | null;
    tracking_number: string | null;
    delivery_status: string;
    estimated_fee_etb: string | number | null;
    dispatched_at: string | null;
    delivered_at: string | null;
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
            created_at,
            updated_at
     FROM public.deliveries
     WHERE order_id = $1`,
    [orderId]
  );

  const deliveryRow = deliveryRes.rows[0] ?? null;

  let trackingEvents: CustomerDeliveryTrackingEvent[] = [];
  if (deliveryRow) {
    // Exclude internal recorded_by staff/admin user ID from customer responses.
    const eventsRes = await client.query<CustomerDeliveryTrackingEvent>(
      `SELECT id,
              event_status,
              location,
              description,
              occurred_at,
              created_at
       FROM public.delivery_tracking_events
       WHERE delivery_id = $1
       ORDER BY occurred_at ASC, created_at ASC, id ASC`,
      [deliveryRow.id]
    );
    trackingEvents = eventsRes.rows;
  }

  return {
    order: {
      id: orderRow.id,
      order_reference: orderRow.order_reference,
      customer_id: orderRow.customer_id,
      order_status: orderRow.order_status,
      subtotal_etb: Number(orderRow.subtotal_etb),
      delivery_fee_etb: Number(orderRow.delivery_fee_etb),
      total_etb: Number(orderRow.total_etb),
      total_quantity: orderRow.total_quantity,
      currency: orderRow.currency,
      idempotency_key: orderRow.idempotency_key,
      cancellation_reason: orderRow.cancellation_reason,
      cancelled_at: orderRow.cancelled_at,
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
      image_url_snapshot: item.image_url_snapshot ?? null,
      quantity: item.quantity,
      unit_price_etb: Number(item.unit_price_etb),
      line_total_etb: Number(item.line_total_etb),
      review:
        item.review_id &&
        item.review_order_item_id &&
        item.review_product_id &&
        item.review_rating !== null &&
        item.review_created_at !== null &&
        item.review_updated_at !== null
          ? {
              id: item.review_id,
              order_item_id: item.review_order_item_id,
              product_id: item.review_product_id,
              rating: Number(item.review_rating),
              title: item.review_title ?? null,
              comment: item.review_comment ?? null,
              is_visible: Boolean(item.review_is_visible),
              created_at: item.review_created_at,
              updated_at: item.review_updated_at,
            }
          : null,
    })),
    address: addressRes.rows[0] ?? null,
    payments: paymentsRes.rows.map((payment) => ({
      id: payment.id,
      provider: payment.provider,
      tx_ref: payment.tx_ref,
      provider_reference: payment.is_server_verified ? payment.provider_reference : null,
      amount_etb: Number(payment.amount_etb),
      currency: payment.currency,
      payment_status: payment.payment_status,
      is_server_verified: payment.is_server_verified,
      verified_at: payment.verified_at,
      failure_reason: payment.failure_reason,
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
          created_at: deliveryRow.created_at,
          updated_at: deliveryRow.updated_at,
        }
      : null,
    tracking_events: trackingEvents,
  };
}

export async function createCustomerOrder(
  customerId: string,
  input: CreateCustomerOrderInput
): Promise<CustomerOrderDetailResult> {
  return withAuthenticatedUser(customerId, async (client) => {
    try {
      const storagePublicBaseUrl = getStoragePublicBaseUrl();
      const rpcRes = await client.query<{ id: string }>(
        `SELECT id
         FROM public.create_customer_order_from_cart($1::uuid, $2::jsonb, $3::text, $4::text)`,
        [
          input.address_id ?? null,
          input.delivery_address ? JSON.stringify(input.delivery_address) : null,
          input.idempotency_key ?? null,
          storagePublicBaseUrl,
        ]
      );

      const orderId = rpcRes.rows[0]?.id;
      if (!orderId) {
        throw new AppError(500, 'INTERNAL_ERROR', 'Failed to create order.');
      }

      // Best-effort customer notification. A savepoint keeps a notification
      // failure from aborting the already-successful order transaction.
      await client.query('SAVEPOINT sp_notify_order_created');
      try {
        await client.query('SELECT public.notify_order_created($1::uuid)', [orderId]);
        await client.query('RELEASE SAVEPOINT sp_notify_order_created');
      } catch (notifyErr) {
        await client.query('ROLLBACK TO SAVEPOINT sp_notify_order_created').catch(() => {});
        await client.query('RELEASE SAVEPOINT sp_notify_order_created').catch(() => {});
        const dbErr = notifyErr as { code?: string; constraint?: string; message?: string };
        console.error('Notification failed (best-effort) for order:', {
          orderId,
          code: dbErr?.code ?? null,
          constraint: dbErr?.constraint ?? null,
          message: dbErr?.message ?? String(notifyErr),
        });
      }

      return await loadCustomerOrderDetail(client, customerId, orderId);
    } catch (err) {
      if (err instanceof AppError) throw err;
      const mapped = mapOrderRpcError(err);
      if (mapped) throw mapped;
      logDbError('createCustomerOrder', err);
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to create order.');
    }
  });
}

export async function listCustomerOrders(
  customerId: string,
  query: CustomerOrdersQuery
): Promise<PaginatedCustomerOrdersResult> {
  return withAuthenticatedUser(customerId, async (client) => {
    try {
      const params: unknown[] = [customerId];
      const where: string[] = ['o.customer_id = $1'];

      if (query.status) {
        params.push(query.status);
        where.push(`o.order_status = $${params.length}`);
      }

      if (query.search) {
        const escaped = escapeLikePattern(query.search);
        params.push(`%${escaped}%`);
        where.push(`o.order_reference ILIKE $${params.length} ESCAPE '\\'`);
      }

      const whereSql = `WHERE ${where.join(' AND ')}`;
      const offset = (query.page - 1) * query.limit;

      const countRes = await client.query<{ total: string }>(
        `SELECT COUNT(*)::text AS total
         FROM public.orders o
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
        order_status: string;
        subtotal_etb: string | number;
        delivery_fee_etb: string | number;
        total_etb: string | number;
        total_quantity: number;
        currency: string;
        delivery_status: string | null;
        placed_at: string;
        created_at: string;
        updated_at: string;
      }>(
        `SELECT o.id,
                o.order_reference,
                o.order_status,
                o.subtotal_etb,
                o.delivery_fee_etb,
                o.total_etb,
                o.total_quantity,
                o.currency,
                d.delivery_status,
                o.placed_at,
                o.created_at,
                o.updated_at
         FROM public.orders o
         LEFT JOIN public.deliveries d ON d.order_id = o.id
         ${whereSql}
         ORDER BY o.placed_at DESC, o.id DESC
         LIMIT ${limitParam} OFFSET ${offsetParam}`,
        listParams
      );

      const orderIds = rowsRes.rows.map((row) => row.id);
      const latestPaymentByOrder = new Map<string, string>();
      const previewByOrder = new Map<string, CustomerOrderItemPreview>();

      if (orderIds.length > 0) {
        // Sequential queries on the single PoolClient (never Promise.all).
        const paymentsRes = await client.query<{
          order_id: string;
          payment_status: string;
        }>(
          `SELECT DISTINCT ON (order_id)
                  order_id,
                  payment_status
           FROM public.payments
           WHERE order_id = ANY($1::uuid[]) AND customer_id = $2
           ORDER BY order_id ASC, created_at DESC, id DESC`,
          [orderIds, customerId]
        );
        for (const row of paymentsRes.rows) {
          latestPaymentByOrder.set(row.order_id, row.payment_status);
        }

        const itemsRes = await client.query<{
          order_id: string;
          product_name_snapshot: string;
          image_url_snapshot: string | null;
        }>(
          `SELECT order_id,
                  product_name_snapshot,
                  image_url_snapshot
           FROM public.order_items
           WHERE order_id = ANY($1::uuid[])
           ORDER BY order_id ASC, created_at ASC, id ASC`,
          [orderIds]
        );
        for (const row of itemsRes.rows) {
          const existing = previewByOrder.get(row.order_id);
          if (!existing) {
            previewByOrder.set(row.order_id, {
              first_product_name: row.product_name_snapshot,
              first_image_url: row.image_url_snapshot ?? null,
              item_count: 1,
            });
          } else {
            existing.item_count += 1;
          }
        }
      }

      const orders: CustomerOrderSummary[] = rowsRes.rows.map((row) => ({
        id: row.id,
        order_reference: row.order_reference,
        order_status: row.order_status,
        subtotal_etb: Number(row.subtotal_etb),
        delivery_fee_etb: Number(row.delivery_fee_etb),
        total_etb: Number(row.total_etb),
        total_quantity: row.total_quantity,
        currency: row.currency,
        delivery_status: row.delivery_status ?? null,
        payment_status: latestPaymentByOrder.get(row.id) ?? null,
        item_preview: previewByOrder.get(row.id) ?? {
          first_product_name: null,
          first_image_url: null,
          item_count: 0,
        },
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
      logDbError('listCustomerOrders', err);
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to list orders.');
    }
  });
}

export interface OrdersServiceDeps {
  runAsServiceRole?: <T>(fn: (client: PoolClient) => Promise<T>) => Promise<T>;
  runAsAuthenticated?: <T>(
    userId: string,
    fn: (client: PoolClient) => Promise<T>
  ) => Promise<T>;
}

export async function cancelCustomerOrder(
  customerId: string,
  orderId: string,
  reason: string | null = null,
  deps?: OrdersServiceDeps
): Promise<CustomerOrderDetailResult> {
  const runServiceRole = deps?.runAsServiceRole ?? withServiceRolePaymentTransaction;
  const runAuth = deps?.runAsAuthenticated ?? withAuthenticatedUser;
  const normalizedReason =
    typeof reason === 'string' && reason.trim().length > 0 ? reason.trim() : null;

  await runServiceRole(async (client) => {
    // 1. Lock the order row and strictly verify buyer ownership.
    const orderRes = await client.query<{
      id: string;
      customer_id: string;
      order_status: string;
      stock_restored_at: string | null;
    }>(
      `SELECT id, customer_id, order_status, stock_restored_at
       FROM public.orders
       WHERE id = $1 AND customer_id = $2
       FOR UPDATE`,
      [orderId, customerId]
    );

    const order = orderRes.rows[0];
    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
    }

    if (order.order_status !== 'pending') {
      throw new AppError(
        409,
        'ORDER_NOT_CANCELLABLE',
        'Only pending orders can be cancelled by the customer.'
      );
    }

    // 2. Lock payments BEFORE variants (matching migration 019 lock order).
    const paymentsRes = await client.query<{
      id: string;
      payment_status: string;
      is_server_verified: boolean;
    }>(
      `SELECT id, payment_status, is_server_verified
       FROM public.payments
       WHERE order_id = $1
       ORDER BY id ASC
       FOR UPDATE`,
      [orderId]
    );

    const hasPaidPayment = paymentsRes.rows.some(
      (p) => p.payment_status === 'succeeded' || p.is_server_verified === true
    );
    if (hasPaidPayment) {
      throw new AppError(
        409,
        'ORDER_ALREADY_PAID',
        'Paid orders cannot be cancelled directly. Please contact support for assistance.'
      );
    }

    // 3. Restore stock at most once using stock_restored_at idempotency guard.
    if (order.stock_restored_at === null) {
      const itemsRes = await client.query<{
        id: string;
        product_variant_id: string;
        quantity: number;
      }>(
        `SELECT id, product_variant_id, quantity
         FROM public.order_items
         WHERE order_id = $1
         ORDER BY product_variant_id ASC, id ASC`,
        [orderId]
      );

      for (const item of itemsRes.rows) {
        await client.query(
          `SELECT id FROM public.product_variants WHERE id = $1 FOR UPDATE`,
          [item.product_variant_id]
        );
        await client.query(
          `UPDATE public.product_variants
           SET stock_quantity = stock_quantity + $1
           WHERE id = $2`,
          [item.quantity, item.product_variant_id]
        );
      }
    }

    // 4. Transition order to cancelled atomically.
    const updateRes = await client.query(
      `UPDATE public.orders
       SET order_status = 'cancelled',
           cancellation_reason = $1,
           cancelled_at = COALESCE(cancelled_at, timezone('utc', now())),
           stock_restored_at = COALESCE(stock_restored_at, timezone('utc', now())),
           updated_at = timezone('utc', now())
       WHERE id = $2
         AND customer_id = $3
         AND order_status = 'pending'`,
      [normalizedReason, orderId, customerId]
    );

    if ((updateRes.rowCount ?? 0) === 0) {
      throw new AppError(
        409,
        'ORDER_NOT_CANCELLABLE',
        'This order could not be cancelled because its status has changed.'
      );
    }
  });

  // Reload full detail under authenticated customer RLS.
  return runAuth(customerId, async (client) => {
    try {
      return await loadCustomerOrderDetail(client, customerId, orderId);
    } catch (err) {
      if (err instanceof AppError) throw err;
      logDbError('cancelCustomerOrder:reload', err);
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to retrieve updated order details.');
    }
  });
}

export async function getCustomerOrderById(
  customerId: string,
  orderId: string
): Promise<CustomerOrderDetailResult> {
  return withAuthenticatedUser(customerId, async (client) => {
    try {
      return await loadCustomerOrderDetail(client, customerId, orderId);
    } catch (err) {
      if (err instanceof AppError) throw err;
      logDbError('getCustomerOrderById', err);
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to retrieve order details.');
    }
  });
}
