import { withAuthenticatedUser } from '../../config/db';
import { AppError } from '../../utils/errors';
import { AdminOrdersQuery, OrderStatus } from './adminOrders.schemas';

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
  created_at: string;
  updated_at: string;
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
}

function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, '\\$&');
}

function logDbError(err: unknown): void {
  const dbErr = err as { code?: string; constraint?: string };
  console.error('Database error during admin orders read operation:', {
    code: dbErr?.code ?? null,
    constraint: dbErr?.constraint ?? null,
  });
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

      if (query.search) {
        const escaped = escapeLikePattern(query.search);
        params.push(`%${escaped}%`);
        const p = `$${params.length}`;
        where.push(
          `(o.order_reference ILIKE ${p} ESCAPE '\\' OR u.full_name ILIKE ${p} ESCAPE '\\' OR u.email ILIKE ${p} ESCAPE '\\')`
        );
      }

      const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
      const offset = (query.page - 1) * query.limit;

      const countRes = await client.query<{ total: string }>(
        `SELECT COUNT(*)::text AS total
         FROM public.orders o
         JOIN public.users u ON u.id = o.customer_id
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
                o.placed_at,
                o.created_at,
                o.updated_at
         FROM public.orders o
         JOIN public.users u ON u.id = o.customer_id
         LEFT JOIN public.deliveries d ON d.order_id = o.id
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
      logDbError(err);
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to list orders.');
    }
  });
}

export async function getAdminOrderById(
  adminUserId: string,
  orderId: string
): Promise<AdminOrderDetailResult> {
  return withAuthenticatedUser(adminUserId, async (client) => {
    try {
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

      // Explicit payment allowlist: NEVER select raw_verification_payload.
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
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      logDbError(err);
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to retrieve order details.');
    }
  });
}
