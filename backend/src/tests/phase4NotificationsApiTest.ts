import assert from 'assert';
import crypto from 'crypto';
import http from 'http';
import { AddressInfo } from 'net';

import { createDirectClient } from '../../database/scripts/dbClient';
import { createApp } from '../app';
import { pool } from '../config/db';
import {
  apiRequest,
  createAndSignInSupabaseUser,
  deleteSupabaseUser,
} from './testHelpers';

export async function runPhase4NotificationsTests(closePool = false): Promise<void> {
  const suffix = crypto.randomBytes(4).toString('hex');
  const createdUserIds: string[] = [];
  const createdNotificationIds: string[] = [];
  const directClient = createDirectClient();
  let server: http.Server | null = null;

  const pass = (label: string) => console.log(`[PASS] ${label}`);

  try {
    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    await directClient.connect();

    // Seed users
    const customerA = await createAndSignInSupabaseUser(
      `phase4-notif-custa-${suffix}@example.com`,
      `Notif Customer A ${suffix}`
    );
    createdUserIds.push(customerA.id);

    const customerB = await createAndSignInSupabaseUser(
      `phase4-notif-custb-${suffix}@example.com`,
      `Notif Customer B ${suffix}`
    );
    createdUserIds.push(customerB.id);

    const suspendedCustomer = await createAndSignInSupabaseUser(
      `phase4-notif-susp-${suffix}@example.com`,
      `Notif Suspended ${suffix}`
    );
    createdUserIds.push(suspendedCustomer.id);
    await directClient.query(
      `UPDATE public.users SET account_status = 'suspended' WHERE id = $1`,
      [suspendedCustomer.id]
    );

    const adminUser = await createAndSignInSupabaseUser(
      `phase4-notif-admin-${suffix}@example.com`,
      `Notif Admin ${suffix}`
    );
    createdUserIds.push(adminUser.id);
    await directClient.query(`UPDATE public.users SET role = 'admin' WHERE id = $1`, [
      adminUser.id,
    ]);

    const artisanUser = await createAndSignInSupabaseUser(
      `phase4-notif-artisan-${suffix}@example.com`,
      `Notif Artisan ${suffix}`
    );
    createdUserIds.push(artisanUser.id);
    await directClient.query(`UPDATE public.users SET role = 'artisan' WHERE id = $1`, [
      artisanUser.id,
    ]);

    // Seed notifications for customerA (3: two unread, one read), explicit timestamps for ordering.
    const n1 = await directClient.query<{ id: string }>(
      `INSERT INTO public.notifications (recipient_user_id, notification_type, title, body, metadata, read_at, created_at)
       VALUES ($1, 'new_order', 'Order placed', 'Your order was placed.', '{"order_id":"o1"}'::jsonb, NULL, now() - interval '3 minutes')
       RETURNING id`,
      [customerA.id]
    );
    const notifA1 = n1.rows[0].id;
    createdNotificationIds.push(notifA1);

    const n2 = await directClient.query<{ id: string }>(
      `INSERT INTO public.notifications (recipient_user_id, notification_type, title, body, related_entity_type, related_entity_id, read_at, created_at)
       VALUES ($1, 'payment_succeeded', 'Payment ok', 'Payment succeeded.', 'order', $2, NULL, now() - interval '2 minutes')
       RETURNING id`,
      [customerA.id, crypto.randomUUID()]
    );
    const notifA2 = n2.rows[0].id;
    createdNotificationIds.push(notifA2);

    const n3 = await directClient.query<{ id: string }>(
      `INSERT INTO public.notifications (recipient_user_id, notification_type, title, body, read_at, created_at)
       VALUES ($1, 'system', 'Welcome', 'Welcome to ArtisanConnect.', now() - interval '10 minutes', now() - interval '10 minutes')
       RETURNING id`,
      [customerA.id]
    );
    const notifA3 = n3.rows[0].id;
    createdNotificationIds.push(notifA3);

    // Seed for customerB
    const nB = await directClient.query<{ id: string }>(
      `INSERT INTO public.notifications (recipient_user_id, notification_type, title, body, created_at)
       VALUES ($1, 'system', 'Hi B', 'Hello B.', now())
       RETURNING id`,
      [customerB.id]
    );
    const notifB1 = nB.rows[0].id;
    createdNotificationIds.push(notifB1);

    // Seed for artisan
    const nArt = await directClient.query<{ id: string }>(
      `INSERT INTO public.notifications (recipient_user_id, notification_type, title, body, created_at)
       VALUES ($1, 'artisan_verified', 'Verified', 'You are verified.', now())
       RETURNING id`,
      [artisanUser.id]
    );
    createdNotificationIds.push(nArt.rows[0].id);

    // Seed for admin
    const nAdm = await directClient.query<{ id: string }>(
      `INSERT INTO public.notifications (recipient_user_id, notification_type, title, body, created_at)
       VALUES ($1, 'system', 'Admin note', 'Admin notification.', now())
       RETURNING id`,
      [adminUser.id]
    );
    createdNotificationIds.push(nAdm.rows[0].id);

    // =========================================================
    // 1. Unauthenticated access
    // =========================================================
    for (const [method, path] of [
      ['GET', '/api/v1/notifications'],
      ['GET', '/api/v1/notifications/unread-count'],
      ['PATCH', `/api/v1/notifications/${notifA1}/read`],
      ['PATCH', '/api/v1/notifications/read-all'],
    ] as const) {
      const unauth = await apiRequest(baseUrl, method, path);
      assert.strictEqual(unauth.status, 401, `Expected 401 for ${method} ${path}`);
    }
    pass('Unauthenticated requests rejected with 401');

    // =========================================================
    // 2. Suspended account
    // =========================================================
    const suspGet = await apiRequest(baseUrl, 'GET', '/api/v1/notifications', {
      token: suspendedCustomer.accessToken,
    });
    assert.strictEqual(suspGet.status, 403);
    pass('Suspended account rejected with 403');

    // =========================================================
    // 3. Customer A list, newest first, pagination
    // =========================================================
    const listA = await apiRequest(baseUrl, 'GET', '/api/v1/notifications?page=1&limit=2', {
      token: customerA.accessToken,
    });
    assert.strictEqual(listA.status, 200);
    assert.strictEqual(listA.json.data.notifications.length, 2);
    assert.strictEqual(listA.json.data.pagination.total, 3);
    assert.strictEqual(listA.json.data.pagination.page, 1);
    assert.strictEqual(listA.json.data.pagination.limit, 2);
    // newest first: notifA2 (2 min ago) before notifA1 (3 min ago)
    assert.strictEqual(listA.json.data.notifications[0].id, notifA2);
    assert.strictEqual(listA.json.data.notifications[1].id, notifA1);
    pass('Customer A list newest-first with pagination');

    // page 2
    const listA2 = await apiRequest(baseUrl, 'GET', '/api/v1/notifications?page=2&limit=2', {
      token: customerA.accessToken,
    });
    assert.strictEqual(listA2.status, 200);
    assert.strictEqual(listA2.json.data.notifications.length, 1);
    assert.strictEqual(listA2.json.data.notifications[0].id, notifA3);
    pass('Customer A page 2 returns remaining notification');

    // =========================================================
    // 4. Unread filter
    // =========================================================
    const unreadList = await apiRequest(
      baseUrl,
      'GET',
      '/api/v1/notifications?unread=true',
      { token: customerA.accessToken }
    );
    assert.strictEqual(unreadList.status, 200);
    assert.strictEqual(unreadList.json.data.notifications.length, 2);
    for (const n of unreadList.json.data.notifications) {
      assert.strictEqual(n.read_at, null);
    }
    pass('Unread filter returns only unread notifications');

    const readList = await apiRequest(
      baseUrl,
      'GET',
      '/api/v1/notifications?unread=false',
      { token: customerA.accessToken }
    );
    assert.strictEqual(readList.status, 200);
    assert.strictEqual(readList.json.data.notifications.length, 1);
    assert.strictEqual(readList.json.data.notifications[0].id, notifA3);
    pass('Read filter returns only read notifications');

    // =========================================================
    // 5. Unread count
    // =========================================================
    const countA = await apiRequest(baseUrl, 'GET', '/api/v1/notifications/unread-count', {
      token: customerA.accessToken,
    });
    assert.strictEqual(countA.status, 200);
    assert.strictEqual(countA.json.data.unread_count, 2);
    pass('Unread count correct');

    // =========================================================
    // 6. Cross-user isolation
    // =========================================================
    const listB = await apiRequest(baseUrl, 'GET', '/api/v1/notifications', {
      token: customerB.accessToken,
    });
    assert.strictEqual(listB.status, 200);
    assert.strictEqual(listB.json.data.notifications.length, 1);
    assert.strictEqual(listB.json.data.notifications[0].id, notifB1);
    pass('Customer B sees only own notification');

    const countB = await apiRequest(baseUrl, 'GET', '/api/v1/notifications/unread-count', {
      token: customerB.accessToken,
    });
    assert.strictEqual(countB.json.data.unread_count, 1);
    pass('Customer B unread count correct');

    // =========================================================
    // 7. Safe fields only
    // =========================================================
    const safe = listA.json.data.notifications[0];
    const allowed = new Set([
      'id', 'notification_type', 'title', 'body', 'related_entity_type',
      'related_entity_id', 'metadata', 'read_at', 'created_at',
    ]);
    for (const key of Object.keys(safe)) {
      assert.ok(allowed.has(key), `Unexpected field exposed: ${key}`);
    }
    const withMeta = listA.json.data.notifications.find((n: any) => n.id === notifA1);
    assert.ok(withMeta, 'notification with metadata not found');
    assert.strictEqual(withMeta.metadata.order_id, 'o1');
    pass('Only safe notification fields exposed');

    // =========================================================
    // 8. Cross-user mark-read returns 404
    // =========================================================
    const crossRead = await apiRequest(
      baseUrl,
      'PATCH',
      `/api/v1/notifications/${notifA1}/read`,
      { token: customerB.accessToken }
    );
    assert.strictEqual(crossRead.status, 404);
    pass('Cross-user mark-read returns 404');

    // =========================================================
    // 9. Invalid UUID
    // =========================================================
    const badUuid = await apiRequest(
      baseUrl,
      'PATCH',
      '/api/v1/notifications/not-a-uuid/read',
      { token: customerA.accessToken }
    );
    assert.strictEqual(badUuid.status, 400);
    pass('Invalid UUID returns 400');

    // =========================================================
    // 10. Nonexistent notification
    // =========================================================
    const nonexist = await apiRequest(
      baseUrl,
      'PATCH',
      `/api/v1/notifications/${crypto.randomUUID()}/read`,
      { token: customerA.accessToken }
    );
    assert.strictEqual(nonexist.status, 404);
    pass('Nonexistent notification returns 404');

    // =========================================================
    // 11. Mark one read + idempotency + read_at preservation
    // =========================================================
    const beforeMark = await directClient.query<{ read_at: string | null; title: string; body: string; recipient_user_id: string }>(
      `SELECT read_at, title, body, recipient_user_id FROM public.notifications WHERE id = $1`,
      [notifA1]
    );
    assert.strictEqual(beforeMark.rows[0].read_at, null);

    const mark1 = await apiRequest(
      baseUrl,
      'PATCH',
      `/api/v1/notifications/${notifA1}/read`,
      { token: customerA.accessToken }
    );
    assert.strictEqual(mark1.status, 200);
    assert.ok(mark1.json.data.notification.read_at !== null);
    const firstReadAt = mark1.json.data.notification.read_at;

    // content/recipient unchanged
    const afterMark = await directClient.query<{ read_at: string; title: string; body: string; recipient_user_id: string }>(
      `SELECT read_at, title, body, recipient_user_id FROM public.notifications WHERE id = $1`,
      [notifA1]
    );
    assert.strictEqual(afterMark.rows[0].title, beforeMark.rows[0].title);
    assert.strictEqual(afterMark.rows[0].body, beforeMark.rows[0].body);
    assert.strictEqual(afterMark.rows[0].recipient_user_id, customerA.id);

    // idempotent repeat preserves original read_at
    const mark2 = await apiRequest(
      baseUrl,
      'PATCH',
      `/api/v1/notifications/${notifA1}/read`,
      { token: customerA.accessToken }
    );
    assert.strictEqual(mark2.status, 200);
    assert.strictEqual(mark2.json.data.notification.read_at, firstReadAt);
    const afterMark2 = await directClient.query<{ read_at: any }>(
      `SELECT read_at FROM public.notifications WHERE id = $1`,
      [notifA1]
    );
    assert.strictEqual(
      afterMark2.rows[0].read_at instanceof Date
        ? afterMark2.rows[0].read_at.toISOString()
        : String(afterMark2.rows[0].read_at),
      firstReadAt
    );
    pass('Mark one read, idempotent, original read_at preserved, content unchanged');

    // unread count now 1
    const countAfter = await apiRequest(baseUrl, 'GET', '/api/v1/notifications/unread-count', {
      token: customerA.accessToken,
    });
    assert.strictEqual(countAfter.json.data.unread_count, 1);
    pass('Unread count updated after mark one');

    // =========================================================
    // 12. Mark all read
    // =========================================================
    const markAll = await apiRequest(baseUrl, 'PATCH', '/api/v1/notifications/read-all', {
      token: customerA.accessToken,
    });
    assert.strictEqual(markAll.status, 200);
    assert.strictEqual(markAll.json.data.updated_count, 1);

    const countZero = await apiRequest(baseUrl, 'GET', '/api/v1/notifications/unread-count', {
      token: customerA.accessToken,
    });
    assert.strictEqual(countZero.json.data.unread_count, 0);

    // repeated mark-all returns zero
    const markAll2 = await apiRequest(baseUrl, 'PATCH', '/api/v1/notifications/read-all', {
      token: customerA.accessToken,
    });
    assert.strictEqual(markAll2.status, 200);
    assert.strictEqual(markAll2.json.data.updated_count, 0);
    pass('Mark all read, count correct, repeated returns zero');

    // =========================================================
    // 13. Artisan and admin can access own notifications
    // =========================================================
    const artList = await apiRequest(baseUrl, 'GET', '/api/v1/notifications', {
      token: artisanUser.accessToken,
    });
    assert.strictEqual(artList.status, 200);
    assert.strictEqual(artList.json.data.notifications.length, 1);

    const admList = await apiRequest(baseUrl, 'GET', '/api/v1/notifications', {
      token: adminUser.accessToken,
    });
    assert.strictEqual(admList.status, 200);
    assert.strictEqual(admList.json.data.notifications.length, 1);
    pass('Artisan and admin access own notifications');

    console.log('\nAll Phase 4 Notification API tests passed cleanly!');
  } finally {
    for (const userId of createdUserIds) {
      await directClient
        .query(`DELETE FROM public.notifications WHERE recipient_user_id = $1`, [userId])
        .catch(() => {});
      await directClient
        .query(`DELETE FROM public.artisan_profiles WHERE user_id = $1`, [userId])
        .catch(() => {});
      await directClient
        .query(`DELETE FROM public.users WHERE id = $1`, [userId])
        .catch(() => {});
      await deleteSupabaseUser(userId);
    }

    await directClient.end().catch(() => {});
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    if (closePool) await pool.end().catch(() => {});
  }
}

if (require.main === module) {
  runPhase4NotificationsTests(true).catch((err) => {
    console.error(
      'Phase 4 Notification API test suite failed:',
      err instanceof Error ? err.message : err
    );
    process.exit(1);
  });
}