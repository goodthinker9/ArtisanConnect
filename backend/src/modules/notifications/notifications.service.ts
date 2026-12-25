import { PoolClient } from 'pg';

import { withAuthenticatedUser } from '../../config/db';
import { AppError } from '../../utils/errors';
import { NotificationsQuery } from './notifications.schemas';

export interface NotificationRecord {
  id: string;
  notification_type: string;
  title: string;
  body: string;
  related_entity_type: string | null;
  related_entity_id: string | null;
  metadata: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
}

export interface PaginatedNotificationsResult {
  notifications: NotificationRecord[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    total_pages: number;
  };
}

const NOTIFICATION_COLUMNS = `id, notification_type, title, body, related_entity_type, related_entity_id, metadata, read_at, created_at`;

function mapRow(row: any): NotificationRecord {
  return {
    id: row.id,
    notification_type: row.notification_type,
    title: row.title,
    body: row.body,
    related_entity_type: row.related_entity_type ?? null,
    related_entity_id: row.related_entity_id ?? null,
    metadata: (row.metadata ?? {}) as Record<string, unknown>,
    read_at: row.read_at ?? null,
    created_at: row.created_at,
  };
}

export async function listNotifications(
  userId: string,
  query: NotificationsQuery
): Promise<PaginatedNotificationsResult> {
  return withAuthenticatedUser(userId, async (client: PoolClient) => {
    const params: unknown[] = [userId];
    const where: string[] = ['recipient_user_id = $1'];

    if (query.unread === true) {
      where.push('read_at IS NULL');
    } else if (query.unread === false) {
      where.push('read_at IS NOT NULL');
    }

    const whereSql = `WHERE ${where.join(' AND ')}`;
    const offset = (query.page - 1) * query.limit;

    const countRes = await client.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM public.notifications ${whereSql}`,
      params
    );
    const total = Number(countRes.rows[0]?.total ?? 0);

    const listParams = [...params, query.limit, offset];
    const limitParam = `$${listParams.length - 1}`;
    const offsetParam = `$${listParams.length}`;

    const rowsRes = await client.query(
      `SELECT ${NOTIFICATION_COLUMNS}
       FROM public.notifications
       ${whereSql}
       ORDER BY created_at DESC, id DESC
       LIMIT ${limitParam} OFFSET ${offsetParam}`,
      listParams
    );

    const notifications = rowsRes.rows.map(mapRow);

    return {
      notifications,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        total_pages: total === 0 ? 0 : Math.ceil(total / query.limit),
      },
    };
  });
}

export async function getUnreadCount(userId: string): Promise<number> {
  return withAuthenticatedUser(userId, async (client: PoolClient) => {
    const res = await client.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM public.notifications
       WHERE recipient_user_id = $1 AND read_at IS NULL`,
      [userId]
    );
    return Number(res.rows[0]?.count ?? 0);
  });
}

export async function markNotificationRead(
  userId: string,
  notificationId: string
): Promise<NotificationRecord> {
  return withAuthenticatedUser(userId, async (client: PoolClient) => {
    const existingRes = await client.query(
      `SELECT ${NOTIFICATION_COLUMNS}
       FROM public.notifications
       WHERE id = $1 AND recipient_user_id = $2`,
      [notificationId, userId]
    );
    const existing = existingRes.rows[0];
    if (!existing) {
      throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
    }

    // Idempotent: already-read notifications keep their original read_at.
    if (existing.read_at !== null) {
      return mapRow(existing);
    }

    const updatedRes = await client.query(
      `UPDATE public.notifications
       SET read_at = now()
       WHERE id = $1 AND recipient_user_id = $2 AND read_at IS NULL
       RETURNING ${NOTIFICATION_COLUMNS}`,
      [notificationId, userId]
    );
    const updated = updatedRes.rows[0];
    if (!updated) {
      // Race: another request marked it read first; re-read to return current state.
      const reread = await client.query(
        `SELECT ${NOTIFICATION_COLUMNS}
         FROM public.notifications
         WHERE id = $1 AND recipient_user_id = $2`,
        [notificationId, userId]
      );
      if (!reread.rows[0]) {
        throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
      }
      return mapRow(reread.rows[0]);
    }
    return mapRow(updated);
  });
}

export async function markAllNotificationsRead(userId: string): Promise<number> {
  return withAuthenticatedUser(userId, async (client: PoolClient) => {
    const res = await client.query(
      `UPDATE public.notifications
       SET read_at = now()
       WHERE recipient_user_id = $1 AND read_at IS NULL`,
      [userId]
    );
    return res.rowCount ?? 0;
  });
}