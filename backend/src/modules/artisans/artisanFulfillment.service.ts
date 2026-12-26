import { PoolClient } from 'pg';

import { withAuthenticatedUser } from '../../config/db';
import { AppError } from '../../utils/errors';
import {
  ArtisanFulfillmentActionInput,
  ArtisanOrdersQuery,
  RejectFulfillmentInput,
} from './artisanFulfillment.schemas';

export interface ArtisanFulfillmentTransitionResult {
  fulfillment_id: string;
  order_id: string;
  order_item_id: string;
  previous_status: string;
  fulfillment_status: string;
  outcome: string;
  event_id: string;
}

export interface ArtisanOrderSummary {
  id: string;
  order_reference: string;
  order_status: string;
  placed_at: string;
  created_at: string;
  updated_at: string;
  delivery_status: string | null;
  own_item_count: number;
  first_own_product_name: string | null;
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
  fulfillment_status: string;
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

export interface ArtisanOrderItemDetail {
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
  order_status: string;
  placed_at: string;
  created_at: string;
  updated_at: string;
  delivery: {
    delivery_status: string;
    tracking_number: string | null;
    dispatched_at: string | null;
    delivered_at: string | null;
    tracking_events: Array<{
      id: string;
      event_status: string;
      location: string | null;
      description: string | null;
      occurred_at: string;
      created_at: string;
    }>;
  } | null;
  delivery_region: string | null;
  delivery_city: string | null;
  items: ArtisanOrderItemDetail[];
}

interface ArtisanProfile {
  id: string;
  verification_status: string;
  is_accepting_orders: boolean;
}

function toNumber(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return Number(value);
  return 0;
}

function escapeLikePattern(value: string): string {
  return value.replace(/[%_\\]/g, '\\$&');
}

async function getApprovedArtisanProfile(
  client: PoolClient,
  userId: string
): Promise<ArtisanProfile> {
  const result = await client.query<ArtisanProfile>(
    `SELECT id, verification_status, is_accepting_orders
     FROM public.artisan_profiles
     WHERE user_id = $1`,
    [userId]
  );

  const profile = result.rows[0];
  if (!profile) {
    throw new AppError(404, 'ARTISAN_PROFILE_NOT_FOUND', 'Artisan profile not found.');
  }
  if (profile.verification_status !== 'approved') {
    throw new AppError(403, 'ARTISAN_PROFILE_NOT_APPROVED', 'Artisan profile must be approved before managing fulfillment.');
  }
  return profile;
}

function mapRpcRow(row: {
  fulfillment_id: string;
  order_id: string;
  order_item_id: string;
  previous_status: string;
  fulfillment_status: string;
  outcome: string;
  event_id: string;
}): ArtisanFulfillmentTransitionResult {
  return {
    fulfillment_id: row.fulfillment_id,
    order_id: row.order_id,
    order_item_id: row.order_item_id,
    previous_status: row.previous_status,
    fulfillment_status: row.fulfillment_status,
    outcome: row.outcome,
    event_id: row.event_id,
  };
}

function mapArtisanFulfillmentRpcError(err: unknown): AppError | null {
  const pgError = err as { code?: string; message?: string; detail?: string };
  const message = `${pgError?.message ?? ''} ${pgError?.detail ?? ''}`.toLowerCase();

  if (pgError?.code === '22P02') {
    return new AppError(400, 'INVALID_UUID', 'A route parameter is not a valid UUID.');
  }
  if (pgError?.code === '42501') {
    return new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action.');
  }
  if (pgError?.code === '23505') {
    return new AppError(409, 'CONFLICT', 'A conflicting record already exists.');
  }
  if (pgError?.code === '23514' || pgError?.code === '23502') {
    return new AppError(400, 'VALIDATION_ERROR', 'A database constraint was violated.');
  }

  if (pgError?.code === 'P0001') {
    if (message.includes('authentication is required') || message.includes('user profile does not exist')) {
      return new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }
    if (message.includes('account is')) {
      return new AppError(403, 'ACCOUNT_NOT_ACTIVE', 'Your account is not active.');
    }
    if (message.includes('only artisan accounts')) {
      return new AppError(403, 'FORBIDDEN', 'Only artisan accounts can manage fulfillment.');
    }
    if (message.includes('artisan profile not found')) {
      return new AppError(404, 'ARTISAN_PROFILE_NOT_FOUND', 'Artisan profile not found.');
    }
    if (message.includes('must be approved')) {
      return new AppError(403, 'ARTISAN_PROFILE_NOT_APPROVED', 'Artisan profile must be approved before managing fulfillment.');
    }
    if (message.includes('order not found')) {
      return new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
    }
    if (message.includes('order item not found')) {
      return new AppError(404, 'ORDER_ITEM_NOT_FOUND', 'Order item not found.');
    }
    if (message.includes('fulfillment not found')) {
      return new AppError(404, 'FULFILLMENT_NOT_FOUND', 'Fulfillment record not found.');
    }
    if (message.includes('order_not_paid')) {
      return new AppError(409, 'ORDER_NOT_PAID', 'This order is not paid and cannot be fulfilled.');
    }
    if (message.includes('order_not_eligible')) {
      return new AppError(409, 'ORDER_NOT_ELIGIBLE', 'This order is not eligible for fulfillment changes.');
    }
    if (message.includes('invalid_fulfillment_transition')) {
      return new AppError(409, 'INVALID_FULFILLMENT_TRANSITION', 'This fulfillment transition is not allowed.');
    }
    if (message.includes('idempotency_conflict')) {
      return new AppError(409, 'IDEMPOTENCY_CONFLICT', 'This idempotency key was already used for a different request.');
    }
    if (message.includes('rejection reason must be')) {
      return new AppError(400, 'VALIDATION_ERROR', 'Rejection reason must be between 3 and 500 characters.');
    }
    if (message.includes('notes cannot exceed')) {
      return new AppError(400, 'VALIDATION_ERROR', 'Notes cannot exceed 500 characters.');
    }
    if (message.includes('idempotency key must be')) {
      return new AppError(400, 'VALIDATION_ERROR', 'Idempotency key must be between 1 and 128 characters.');
    }
    if (message.includes('unsupported fulfillment target status')) {
      return new AppError(400, 'VALIDATION_ERROR', 'Unsupported fulfillment target status.');
    }
    if (message.includes('cannot restore stock') || message.includes('failed to restore stock')) {
      return new AppError(409, 'STOCK_RESTORE_FAILED', 'Stock could not be restored for this rejection.');
    }
    if (message.includes('failed to update fulfillment')) {
      return new AppError(409, 'FULFILLMENT_UPDATE_FAILED', 'The fulfillment record could not be updated.');
    }
    return new AppError(409, 'FULFILLMENT_RPC_ERROR', pgError?.message || 'The fulfillment request could not be completed.');
  }

  return null;
}

export async function listArtisanOrders(
  userId: string,
  query: ArtisanOrdersQuery
): Promise<{ items: ArtisanOrderSummary[]; page: number; limit: number; total: number }> {
  return withAuthenticatedUser(userId, async (client) => {
    const profile = await getApprovedArtisanProfile(client, userId);

    const filters: string[] = ['EXISTS (SELECT 1 FROM public.order_items oi WHERE oi.order_id = o.id AND oi.artisan_profile_id = $1)'];
    const values: unknown[] = [profile.id];
    let parameterIndex = 2;

    if (query.order_status) {
      filters.push(`o.order_status = $${parameterIndex++}`);
      values.push(query.order_status);
    }

    if (query.fulfillment_status) {
      filters.push(
        `EXISTS (
          SELECT 1
          FROM public.order_items oi
          JOIN public.order_item_fulfillments f ON f.order_item_id = oi.id
          WHERE oi.order_id = o.id
            AND oi.artisan_profile_id = $1
            AND f.fulfillment_status = $${parameterIndex++}
        )`
      );
      values.push(query.fulfillment_status);
    }

    if (query.search) {
      filters.push(`o.order_reference ILIKE $${parameterIndex++}`);
      values.push(`%${escapeLikePattern(query.search)}%`);
    }

    const whereClause = filters.join(' AND ');

    const countResult = await client.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM public.orders o
       WHERE ${whereClause}`,
      values
    );
    const total = Number(countResult.rows[0]?.total ?? 0);

    const offset = (query.page - 1) * query.limit;
    const orderValues = [...values, query.limit, offset];
    const limitIndex = parameterIndex++;
    const offsetIndex = parameterIndex++;

    const ordersResult = await client.query<{
      id: string;
      order_reference: string;
      order_status: string;
      placed_at: string;
      created_at: string;
      updated_at: string;
      delivery_status: string | null;
    }>(
      `SELECT o.id,
              o.order_reference,
              o.order_status,
              o.placed_at,
              o.created_at,
              o.updated_at,
              d.delivery_status
       FROM public.orders o
       LEFT JOIN public.deliveries d ON d.order_id = o.id
       WHERE ${whereClause}
       ORDER BY o.placed_at DESC, o.id DESC
       LIMIT $${limitIndex} OFFSET $${offsetIndex}`,
      [...values, query.limit, offset]
    );

    const orderIds = ordersResult.rows.map((row) => row.id);
    const previewByOrder = new Map<string, { count: number; firstProductName: string | null }>();

    if (orderIds.length > 0) {
      const previewResult = await client.query<{
        order_id: string;
        own_item_count: string;
        first_product_name: string | null;
      }>(
        `SELECT order_id,
                COUNT(*)::text AS own_item_count,
                (ARRAY_AGG(product_name_snapshot ORDER BY created_at ASC, id ASC))[1] AS first_product_name
         FROM public.order_items
         WHERE artisan_profile_id = $1
           AND order_id = ANY($2::uuid[])
         GROUP BY order_id`,
        [profile.id, orderIds]
      );

      for (const row of previewResult.rows) {
        previewByOrder.set(row.order_id, {
          count: Number(row.own_item_count),
          firstProductName: row.first_product_name,
        });
      }
    }

    const items = ordersResult.rows.map((row) => {
      const preview = previewByOrder.get(row.id);
      return {
        id: row.id,
        order_reference: row.order_reference,
        order_status: row.order_status,
        placed_at: row.placed_at,
        created_at: row.created_at,
        updated_at: row.updated_at,
        delivery_status: row.delivery_status,
        own_item_count: preview?.count ?? 0,
        first_own_product_name: preview?.firstProductName ?? null,
      };
    });

    return {
      items,
      page: query.page,
      limit: query.limit,
      total,
    };
  });
}

export async function getArtisanOrderDetail(
  userId: string,
  orderId: string
): Promise<ArtisanOrderDetail> {
  return withAuthenticatedUser(userId, async (client) => {
    const profile = await getApprovedArtisanProfile(client, userId);

    const orderResult = await client.query<{
      id: string;
      order_reference: string;
      order_status: string;
      placed_at: string;
      created_at: string;
      updated_at: string;
    }>(
      `SELECT o.id,
              o.order_reference,
              o.order_status,
              o.placed_at,
              o.created_at,
              o.updated_at
       FROM public.orders o
       WHERE o.id = $1
         AND EXISTS (
           SELECT 1
           FROM public.order_items oi
           WHERE oi.order_id = o.id
             AND oi.artisan_profile_id = $2
         )`,
      [orderId, profile.id]
    );

    const orderRow = orderResult.rows[0];
    if (!orderRow) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
    }

    const itemsResult = await client.query<{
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
      fulfillment_id: string;
      fulfillment_status: string;
      accepted_at: string | null;
      preparing_at: string | null;
      ready_at: string | null;
      rejected_at: string | null;
      rejection_reason: string | null;
      cancelled_at: string | null;
      cancellation_reason: string | null;
      fulfilled_at: string | null;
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
              f.id AS fulfillment_id,
              f.fulfillment_status,
              f.accepted_at,
              f.preparing_at,
              f.ready_at,
              f.rejected_at,
              f.rejection_reason,
              f.cancelled_at,
              f.cancellation_reason,
              f.fulfilled_at
       FROM public.order_items oi
       JOIN public.order_item_fulfillments f ON f.order_item_id = oi.id
       WHERE oi.order_id = $1
         AND oi.artisan_profile_id = $2
       ORDER BY oi.created_at ASC, oi.id ASC`,
      [orderId, profile.id]
    );

    const fulfillmentIds = itemsResult.rows.map((row) => row.fulfillment_id);
    const eventsByFulfillment = new Map<string, ArtisanFulfillmentEvent[]>();

    if (fulfillmentIds.length > 0) {
      const eventsResult = await client.query<{
        id: string;
        fulfillment_id: string;
        previous_status: string | null;
        new_status: string;
        action_type: string;
        reason: string | null;
        notes: string | null;
        created_at: string;
      }>(
        `SELECT id,
                fulfillment_id,
                previous_status,
                new_status,
                action_type,
                reason,
                notes,
                created_at
         FROM public.order_item_fulfillment_events
         WHERE fulfillment_id = ANY($1::uuid[])
         ORDER BY created_at ASC, id ASC`,
        [fulfillmentIds]
      );

      for (const row of eventsResult.rows) {
        const event: ArtisanFulfillmentEvent = {
          id: row.id,
          previous_status: row.previous_status,
          new_status: row.new_status,
          action_type: row.action_type,
          reason: row.reason,
          notes: row.notes,
          created_at: row.created_at,
        };
        const events = eventsByFulfillment.get(row.fulfillment_id) ?? [];
        events.push(event);
        eventsByFulfillment.set(row.fulfillment_id, events);
      }
    }

    const deliveryResult = await client.query<{
      delivery_status: string;
      tracking_number: string | null;
      dispatched_at: string | null;
      delivered_at: string | null;
      id: string;
    }>(
      `SELECT id, delivery_status, tracking_number, dispatched_at, delivered_at
       FROM public.deliveries
       WHERE order_id = $1`,
      [orderId]
    );

    const deliveryRow = deliveryResult.rows[0] ?? null;
    let trackingEvents: Array<{
      id: string;
      event_status: string;
      location: string | null;
      description: string | null;
      occurred_at: string;
      created_at: string;
    }> = [];
    if (deliveryRow) {
      const trackingResult = await client.query<{
        id: string;
        event_status: string;
        location: string | null;
        description: string | null;
        occurred_at: string;
        created_at: string;
      }>(
        `SELECT id, event_status, location, description, occurred_at, created_at
         FROM public.delivery_tracking_events
         WHERE delivery_id = $1
         ORDER BY occurred_at ASC, created_at ASC, id ASC`,
        [deliveryRow.id]
      );
      trackingEvents = trackingResult.rows;
    }

    const addressResult = await client.query<{
      region: string | null;
      city: string | null;
    }>(
      `SELECT region, city
       FROM public.order_addresses
       WHERE order_id = $1`,
      [orderId]
    );
    const addressRow = addressResult.rows[0] ?? null;

    const items: ArtisanOrderItemDetail[] = itemsResult.rows.map((row) => ({
      id: row.id,
      product_id: row.product_id,
      product_variant_id: row.product_variant_id,
      artisan_profile_id: row.artisan_profile_id,
      product_name_snapshot: row.product_name_snapshot,
      artisan_name_snapshot: row.artisan_name_snapshot,
      variant_title_snapshot: row.variant_title_snapshot,
      selected_variations_snapshot: row.selected_variations_snapshot,
      image_url_snapshot: row.image_url_snapshot,
      quantity: row.quantity,
      unit_price_etb: toNumber(row.unit_price_etb),
      line_total_etb: toNumber(row.line_total_etb),
      fulfillment: {
        id: row.fulfillment_id,
        fulfillment_status: row.fulfillment_status,
        accepted_at: row.accepted_at,
        preparing_at: row.preparing_at,
        ready_at: row.ready_at,
        rejected_at: row.rejected_at,
        rejection_reason: row.rejection_reason,
        cancelled_at: row.cancelled_at,
        cancellation_reason: row.cancellation_reason,
        fulfilled_at: row.fulfilled_at,
        events: eventsByFulfillment.get(row.fulfillment_id) ?? [],
      },
    }));

    return {
      id: orderRow.id,
      order_reference: orderRow.order_reference,
      order_status: orderRow.order_status,
      placed_at: orderRow.placed_at,
      created_at: orderRow.created_at,
      updated_at: orderRow.updated_at,
      delivery: deliveryRow
        ? {
            delivery_status: deliveryRow.delivery_status,
            tracking_number: deliveryRow.tracking_number,
            dispatched_at: deliveryRow.dispatched_at,
            delivered_at: deliveryRow.delivered_at,
            tracking_events: trackingEvents,
          }
        : null,
      delivery_region: addressRow?.region ?? null,
      delivery_city: addressRow?.city ?? null,
      items,
    };
  });
}

async function runFulfillmentNotificationSavepoint(
  client: PoolClient,
  fulfillmentId: string,
  orderItemId: string,
  savepointName: string
): Promise<void> {
  await client.query(`SAVEPOINT ${savepointName}`);
  try {
    // notify_fulfillment_transition takes the fulfillment row UUID, not the order item UUID.
    await client.query('SELECT public.notify_fulfillment_transition($1::uuid)', [fulfillmentId]);
    await client.query(`RELEASE SAVEPOINT ${savepointName}`);
  } catch (err) {
    await client.query(`ROLLBACK TO SAVEPOINT ${savepointName}`).catch(() => {});
    await client.query(`RELEASE SAVEPOINT ${savepointName}`).catch(() => {});
    const dbErr = err as { code?: string };
    console.error('Fulfillment notification failed (best-effort):', {
      orderItemId,
      fulfillmentId,
      function: 'notify_fulfillment_transition',
      code: dbErr?.code ?? null,
    });
  }
}

async function runFulfillmentTransition(
  userId: string,
  orderId: string,
  orderItemId: string,
  targetStatus: string,
  reason: string | null,
  notes: string | null,
  idempotencyKey: string | undefined
): Promise<ArtisanFulfillmentTransitionResult> {
  return withAuthenticatedUser(userId, async (client) => {
    await getApprovedArtisanProfile(client, userId);

    try {
      const lookupIdempotencyKey = idempotencyKey?.trim() || null;
      let hadExistingIdempotencyEvent = false;
      if (lookupIdempotencyKey) {
        // The RPC returns outcome 'transitioned' for an idempotent replay too.
        // Check for an existing event before the call so only a genuine change notifies.
        const existingEventRes = await client.query<{ id: string }>(
          `SELECT e.id
           FROM public.order_item_fulfillment_events e
           JOIN public.order_item_fulfillments f ON f.id = e.fulfillment_id
           WHERE f.order_item_id = $1
             AND e.idempotency_key = $2
           LIMIT 1`,
          [orderItemId, lookupIdempotencyKey]
        );
        hadExistingIdempotencyEvent = existingEventRes.rows.length > 0;
      }

      const result = await client.query<{
        fulfillment_id: string;
        order_id: string;
        order_item_id: string;
        previous_status: string;
        fulfillment_status: string;
        outcome: string;
        event_id: string;
      }>(
        `SELECT fulfillment_id,
                order_id,
                order_item_id,
                previous_status,
                fulfillment_status,
                outcome,
                event_id
         FROM public.artisan_transition_order_item_fulfillment(
           $1::uuid,
           $2::uuid,
           $3::text,
           $4::text,
           $5::text,
           $6::text
         )`,
        [orderId, orderItemId, targetStatus, reason, notes, idempotencyKey ?? null]
      );

      const row = result.rows[0];
      if (!row) {
        throw new AppError(500, 'FULFILLMENT_RPC_ERROR', 'The fulfillment RPC returned no result.');
      }

      const isGenuineTransition =
        row.outcome === 'transitioned' &&
        row.previous_status !== row.fulfillment_status &&
        !(lookupIdempotencyKey !== null && hadExistingIdempotencyEvent);

      if (isGenuineTransition) {
        await runFulfillmentNotificationSavepoint(
          client,
          row.fulfillment_id,
          row.order_item_id,
          'sp_notify_fulfillment_transition'
        );
      }

      return mapRpcRow(row);
    } catch (err) {
      const mapped = mapArtisanFulfillmentRpcError(err);
      if (mapped) throw mapped;
      throw err;
    }
  });
}

export async function acceptArtisanFulfillment(
  userId: string,
  orderId: string,
  orderItemId: string,
  input: ArtisanFulfillmentActionInput
): Promise<ArtisanFulfillmentTransitionResult> {
  return runFulfillmentTransition(userId, orderId, orderItemId, 'accepted', null, input.notes ?? null, input.idempotency_key);
}

export async function prepareArtisanFulfillment(
  userId: string,
  orderId: string,
  orderItemId: string,
  input: ArtisanFulfillmentActionInput
): Promise<ArtisanFulfillmentTransitionResult> {
  return runFulfillmentTransition(userId, orderId, orderItemId, 'preparing', null, input.notes ?? null, input.idempotency_key);
}

export async function markArtisanFulfillmentReady(
  userId: string,
  orderId: string,
  orderItemId: string,
  input: ArtisanFulfillmentActionInput
): Promise<ArtisanFulfillmentTransitionResult> {
  return runFulfillmentTransition(userId, orderId, orderItemId, 'ready_for_shipment', null, input.notes ?? null, input.idempotency_key);
}

export async function rejectArtisanFulfillment(
  userId: string,
  orderId: string,
  orderItemId: string,
  input: RejectFulfillmentInput
): Promise<ArtisanFulfillmentTransitionResult> {
  return runFulfillmentTransition(userId, orderId, orderItemId, 'rejected', input.reason, input.notes ?? null, input.idempotency_key);
}