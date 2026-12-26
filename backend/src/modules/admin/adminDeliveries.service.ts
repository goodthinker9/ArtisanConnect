import { PoolClient } from 'pg';

import { withAuthenticatedUser } from '../../config/db';
import { AppError } from '../../utils/errors';
import {
  AssignDeliveryInput,
  CancelDeliveryInput,
  CompleteDeliveryInput,
  ReopenDeliveryInput,
  RecordDeliveryEventInput,
} from './adminDeliveries.schemas';

export interface AdminDeliveryAssignResult {
  delivery_id: string;
  order_id: string;
  order_reference: string;
  delivery_status: string;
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
  event_status: string;
  delivery_status: string;
  occurred_at: string;
  is_replay: boolean;
}

export interface AdminDeliveryCompleteResult {
  delivery_id: string;
  order_id: string;
  order_reference: string;
  delivery_status: string;
  order_status: string;
  event_id: string | null;
  is_replay: boolean;
}

export interface AdminDeliveryCancelResult {
  delivery_id: string;
  order_id: string;
  order_reference: string;
  delivery_status: string;
  order_status: string;
  event_id: string | null;
}

export interface AdminDeliveryReopenResult {
  delivery_id: string;
  order_id: string;
  order_reference: string;
  delivery_status: string;
  order_status: string;
  event_id: string | null;
}

function logDbError(operation: string, err: unknown): void {
  const dbErr = err as { code?: string; constraint?: string };
  console.error(`Database error during ${operation}:`, {
    code: dbErr?.code ?? null,
    constraint: dbErr?.constraint ?? null,
  });
}

function mapAdminDeliveryRpcError(err: unknown): AppError | null {
  const pgErr = err as { code?: string; message?: string };
  if (!pgErr || typeof pgErr.code !== 'string') {
    return null;
  }

  if (pgErr.code === '22P02') {
    return new AppError(400, 'INVALID_INPUT_FORMAT', 'Invalid identifier or input format.');
  }

  if (pgErr.code === '42501') {
    return new AppError(403, 'FORBIDDEN', 'You do not have permission to manage deliveries.');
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
  if (msg.includes('Only administrator accounts can manage deliveries')) {
    return new AppError(
      403,
      'FORBIDDEN_ROLE',
      'Only active administrator accounts can manage deliveries.'
    );
  }

  if (msg.includes('Delivery not found') || msg.includes('Order not found')) {
    return new AppError(404, 'DELIVERY_NOT_FOUND', 'Delivery not found.');
  }

  if (
    msg.includes('Idempotency key conflict') ||
    msg.includes('Delivered delivery cannot be reassigned') ||
    msg.includes('Cancelled delivery must be reopened') ||
    msg.includes('cannot be assigned for delivery') ||
    msg.includes('cannot be assigned for delivery without') ||
    msg.includes('cannot be completed') ||
    msg.includes('cannot be cancelled') ||
    msg.includes('cannot be reopened') ||
    msg.includes('Cannot record delivery events for a') ||
    msg.includes('Cannot cancel delivery for a') ||
    msg.includes('Cannot reopen delivery for a') ||
    msg.includes('Only cancelled deliveries can be reopened') ||
    msg.includes('Invalid delivery transition') ||
    msg.includes('Order must be shipped before delivery completion')
  ) {
    return new AppError(409, 'INVALID_DELIVERY_TRANSITION', msg);
  }

  if (
    msg.includes('Delivery ID is required') ||
    msg.includes('Order ID is required') ||
    msg.includes('Assignment notes cannot exceed') ||
    msg.includes('Idempotency key must be between') ||
    msg.includes('Event description cannot exceed') ||
    msg.includes('Unsupported delivery event status') ||
    msg.includes('A cancellation reason') ||
    msg.includes('Cancellation reason cannot exceed') ||
    msg.includes('A reopen reason') ||
    msg.includes('Reopen reason cannot exceed') ||
    msg.includes('Notes cannot exceed')
  ) {
    return new AppError(400, 'VALIDATION_ERROR', msg);
  }

  return null;
}

type DeliveryNotificationMilestone =
  | 'assigned'
  | 'dispatched'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled'
  | 'reopened';

async function runDeliveryNotificationSavepoint(
  client: PoolClient,
  deliveryId: string,
  milestone: DeliveryNotificationMilestone
): Promise<void> {
  const savepointName = `sp_notify_delivery_${milestone}`;
  await client.query(`SAVEPOINT ${savepointName}`);
  try {
    await client.query(
      'SELECT public.notify_delivery_milestone($1::uuid, $2::text)',
      [deliveryId, milestone]
    );
    await client.query(`RELEASE SAVEPOINT ${savepointName}`);
  } catch (err) {
    await client.query(`ROLLBACK TO SAVEPOINT ${savepointName}`).catch(() => {});
    await client.query(`RELEASE SAVEPOINT ${savepointName}`).catch(() => {});
    const dbErr = err as { code?: string };
    console.error('Delivery notification failed (best-effort):', {
      deliveryId,
      milestone,
      function: 'notify_delivery_milestone',
      code: dbErr?.code ?? null,
    });
  }
}

export async function assignAdminDelivery(
  adminUserId: string,
  deliveryId: string,
  input: AssignDeliveryInput
): Promise<AdminDeliveryAssignResult> {
  return withAuthenticatedUser(adminUserId, async (client: PoolClient) => {
    try {
      const rpcRes = await client.query<{
        delivery_id: string;
        order_id: string;
        order_reference: string;
        delivery_status: string;
        delivery_partner: string | null;
        assigned_admin_id: string | null;
        assigned_at: string | null;
        assignment_notes: string | null;
        event_id: string | null;
        is_replay: boolean;
      }>(
        `SELECT delivery_id, order_id, order_reference, delivery_status, delivery_partner,
                assigned_admin_id, assigned_at, assignment_notes, event_id, is_replay
         FROM public.admin_assign_delivery($1::uuid, $2::text, $3::text, $4::text)`,
        [
          deliveryId,
          input.delivery_partner ?? null,
          input.assignment_notes ?? null,
          input.idempotency_key ?? null,
        ]
      );

      const row = rpcRes.rows[0];
      if (!row) {
        throw new AppError(500, 'INTERNAL_ERROR', 'Failed to assign delivery.');
      }

      if (!Boolean(row.is_replay) && row.delivery_status === 'assigned') {
        await runDeliveryNotificationSavepoint(client, row.delivery_id, 'assigned');
      }

      return {
        delivery_id: row.delivery_id,
        order_id: row.order_id,
        order_reference: row.order_reference,
        delivery_status: row.delivery_status,
        delivery_partner: row.delivery_partner,
        assigned_admin_id: row.assigned_admin_id,
        assigned_at: row.assigned_at,
        assignment_notes: row.assignment_notes,
        event_id: row.event_id,
        is_replay: Boolean(row.is_replay),
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      const mapped = mapAdminDeliveryRpcError(err);
      if (mapped) throw mapped;
      logDbError('admin assign delivery', err);
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to assign delivery.');
    }
  });
}

export async function recordAdminDeliveryEvent(
  adminUserId: string,
  deliveryId: string,
  input: RecordDeliveryEventInput
): Promise<AdminDeliveryEventResult> {
  return withAuthenticatedUser(adminUserId, async (client: PoolClient) => {
    try {
      const rpcRes = await client.query<{
        event_id: string;
        delivery_id: string;
        order_id: string;
        order_reference: string;
        event_status: string;
        delivery_status: string;
        occurred_at: string;
        is_replay: boolean;
      }>(
        `SELECT event_id, delivery_id, order_id, order_reference, event_status, delivery_status,
                occurred_at, is_replay
         FROM public.admin_record_delivery_event($1::uuid, $2::text, $3::text, $4::text, $5::timestamptz, $6::text)`,
        [
          deliveryId,
          input.event_status,
          input.location ?? null,
          input.description ?? null,
          input.occurred_at ?? null,
          input.idempotency_key ?? null,
        ]
      );

      const row = rpcRes.rows[0];
      if (!row) {
        throw new AppError(500, 'INTERNAL_ERROR', 'Failed to record delivery event.');
      }

      if (!Boolean(row.is_replay)) {
        if (row.event_status === 'picked_up' || row.event_status === 'in_transit') {
          await runDeliveryNotificationSavepoint(client, row.delivery_id, 'dispatched');
        } else if (row.event_status === 'out_for_delivery') {
          await runDeliveryNotificationSavepoint(client, row.delivery_id, 'out_for_delivery');
        }
      }

      return {
        event_id: row.event_id,
        delivery_id: row.delivery_id,
        order_id: row.order_id,
        order_reference: row.order_reference,
        event_status: row.event_status,
        delivery_status: row.delivery_status,
        occurred_at: row.occurred_at,
        is_replay: Boolean(row.is_replay),
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      const mapped = mapAdminDeliveryRpcError(err);
      if (mapped) throw mapped;
      logDbError('admin record delivery event', err);
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to record delivery event.');
    }
  });
}

export async function completeAdminDelivery(
  adminUserId: string,
  deliveryId: string,
  input: CompleteDeliveryInput
): Promise<AdminDeliveryCompleteResult> {
  return withAuthenticatedUser(adminUserId, async (client: PoolClient) => {
    try {
      const rpcRes = await client.query<{
        delivery_id: string;
        order_id: string;
        order_reference: string;
        delivery_status: string;
        order_status: string;
        event_id: string | null;
        is_replay: boolean;
      }>(
        `SELECT delivery_id, order_id, order_reference, delivery_status, order_status, event_id, is_replay
         FROM public.admin_complete_delivery($1::uuid, $2::text, $3::text)`,
        [deliveryId, input.notes ?? null, input.idempotency_key ?? null]
      );

      const row = rpcRes.rows[0];
      if (!row) {
        throw new AppError(500, 'INTERNAL_ERROR', 'Failed to complete delivery.');
      }

      if (!Boolean(row.is_replay)) {
        await runDeliveryNotificationSavepoint(client, row.delivery_id, 'delivered');
      }

      return {
        delivery_id: row.delivery_id,
        order_id: row.order_id,
        order_reference: row.order_reference,
        delivery_status: row.delivery_status,
        order_status: row.order_status,
        event_id: row.event_id,
        is_replay: Boolean(row.is_replay),
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      const mapped = mapAdminDeliveryRpcError(err);
      if (mapped) throw mapped;
      logDbError('admin complete delivery', err);
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to complete delivery.');
    }
  });
}

export async function cancelAdminDelivery(
  adminUserId: string,
  deliveryId: string,
  input: CancelDeliveryInput
): Promise<AdminDeliveryCancelResult> {
  return withAuthenticatedUser(adminUserId, async (client: PoolClient) => {
    try {
      const rpcRes = await client.query<{
        delivery_id: string;
        order_id: string;
        order_reference: string;
        delivery_status: string;
        order_status: string;
        event_id: string | null;
      }>(
        `SELECT delivery_id, order_id, order_reference, delivery_status, order_status, event_id
         FROM public.admin_cancel_delivery($1::uuid, $2::text, $3::text)`,
        [deliveryId, input.reason, input.notes ?? null]
      );

      const row = rpcRes.rows[0];
      if (!row) {
        throw new AppError(500, 'INTERNAL_ERROR', 'Failed to cancel delivery.');
      }

      await runDeliveryNotificationSavepoint(client, row.delivery_id, 'cancelled');

      return {
        delivery_id: row.delivery_id,
        order_id: row.order_id,
        order_reference: row.order_reference,
        delivery_status: row.delivery_status,
        order_status: row.order_status,
        event_id: row.event_id,
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      const mapped = mapAdminDeliveryRpcError(err);
      if (mapped) throw mapped;
      logDbError('admin cancel delivery', err);
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to cancel delivery.');
    }
  });
}

export async function reopenAdminDelivery(
  adminUserId: string,
  deliveryId: string,
  input: ReopenDeliveryInput
): Promise<AdminDeliveryReopenResult> {
  return withAuthenticatedUser(adminUserId, async (client: PoolClient) => {
    try {
      const rpcRes = await client.query<{
        delivery_id: string;
        order_id: string;
        order_reference: string;
        delivery_status: string;
        order_status: string;
        event_id: string | null;
      }>(
        `SELECT delivery_id, order_id, order_reference, delivery_status, order_status, event_id
         FROM public.admin_reopen_delivery($1::uuid, $2::text, $3::text)`,
        [deliveryId, input.reason, input.notes ?? null]
      );

      const row = rpcRes.rows[0];
      if (!row) {
        throw new AppError(500, 'INTERNAL_ERROR', 'Failed to reopen delivery.');
      }

      await runDeliveryNotificationSavepoint(client, row.delivery_id, 'reopened');

      return {
        delivery_id: row.delivery_id,
        order_id: row.order_id,
        order_reference: row.order_reference,
        delivery_status: row.delivery_status,
        order_status: row.order_status,
        event_id: row.event_id,
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      const mapped = mapAdminDeliveryRpcError(err);
      if (mapped) throw mapped;
      logDbError('admin reopen delivery', err);
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to reopen delivery.');
    }
  });
}