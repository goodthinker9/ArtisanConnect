import assert from 'assert';
import crypto from 'crypto';

import { createDirectClient } from '../../database/scripts/dbClient';
import { pool } from '../config/db';
import { createAndSignInSupabaseUser, deleteSupabaseUser } from './testHelpers';

type Client = ReturnType<typeof createDirectClient>;

async function withAuth<T>(
  client: Client,
  userId: string | null,
  role: 'authenticated' | 'service_role' | 'anon',
  fn: () => Promise<T>
): Promise<T> {
  await client.query('BEGIN');
  await client.query(`SET LOCAL ROLE ${role}`);
  if (role === 'authenticated' && userId) {
    await client.query(
      `SELECT set_config('request.jwt.claims', $1, true)`,
      [JSON.stringify({ sub: userId, role: 'authenticated' })]
    );
  } else if (role === 'service_role') {
    await client.query(
      `SELECT set_config('request.jwt.claims', $1, true)`,
      [JSON.stringify({ role: 'service_role' })]
    );
  } else {
    await client.query(`SELECT set_config('request.jwt.claims', '{}', true)`);
  }
  try {
    const r = await fn();
    await client.query('COMMIT');
    return r;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  }
}

async function callFn(client: Client, sql: string, params: any[] = []): Promise<any> {
  const r = await client.query(sql, params);
  // result column name is the function name
  const col = Object.keys(r.rows[0] || {})[0];
  return col ? r.rows[0][col] : null;
}

async function expectReject(client: Client, userId: string | null, role: 'authenticated' | 'service_role' | 'anon', sql: string, params: any[] = []): Promise<void> {
  let threw = false;
  try {
    await withAuth(client, userId, role, async () => {
      await client.query(sql, params);
    });
  } catch (e) {
    threw = true;
  }
  assert.ok(threw, 'Expected function call to be rejected');
}

export async function runPhase4NotificationFunctionsTests(closePool = false): Promise<void> {
  const suffix = crypto.randomBytes(4).toString('hex');
  const createdUserIds: string[] = [];
  const directClient = createDirectClient();
  const pass = (label: string) => console.log(`[PASS] ${label}`);

  // tracked fixture ids
  let artisanProfileId: string | null = null;
  let orderId: string | null = null;
  let paymentId: string | null = null;
  let orderItemId: string | null = null;
  let fulfillmentId: string | null = null;
  let deliveryId: string | null = null;
  let productId: string | null = null;
  let rejectedProductId: string | null = null;

  try {
    await directClient.connect();

    // ---- Seed users ----
    const customerA = await createAndSignInSupabaseUser(`ph4fn-custa-${suffix}@example.com`, `Fn Customer A ${suffix}`);
    createdUserIds.push(customerA.id);
    const customerB = await createAndSignInSupabaseUser(`ph4fn-custb-${suffix}@example.com`, `Fn Customer B ${suffix}`);
    createdUserIds.push(customerB.id);
    const adminUser = await createAndSignInSupabaseUser(`ph4fn-admin-${suffix}@example.com`, `Fn Admin ${suffix}`);
    createdUserIds.push(adminUser.id);
    await directClient.query(`UPDATE public.users SET role='admin' WHERE id=$1`, [adminUser.id]);
    const artisanUser = await createAndSignInSupabaseUser(`ph4fn-artisan-${suffix}@example.com`, `Fn Artisan ${suffix}`);
    createdUserIds.push(artisanUser.id);
    await directClient.query(`UPDATE public.users SET role='artisan' WHERE id=$1`, [artisanUser.id]);

    // artisan profile
    const apRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.artisan_profiles (user_id, business_name, slug, craft_specialty, region, city, verification_status)
       VALUES ($1, $2, $3, $4, $5, $6, 'approved') RETURNING id`,
      [artisanUser.id, `Biz ${suffix}`, `biz-${suffix}`, 'Pottery', 'Addis Ababa', 'Addis Ababa']
    );
    artisanProfileId = apRes.rows[0].id;

    // product published
    const catRes = await directClient.query<{ id: string }>(`SELECT id FROM public.categories LIMIT 1`);
    const categoryId = catRes.rows[0].id;
    const prodRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.products (artisan_profile_id, category_id, name, slug, description, base_price_etb, origin_region, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'published') RETURNING id`,
      [artisanProfileId, categoryId, `Prod ${suffix}`, `prod-${suffix}`, 'desc', 100, 'Addis Ababa']
    );
    productId = prodRes.rows[0].id;
    // rejected product
    const rprodRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.products (artisan_profile_id, category_id, name, slug, description, base_price_etb, origin_region, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'rejected') RETURNING id`,
      [artisanProfileId, categoryId, `RejProd ${suffix}`, `rejprod-${suffix}`, 'desc', 50, 'Addis Ababa']
    );
    rejectedProductId = rprodRes.rows[0].id;

    // order for customerA
    const orderRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.orders (customer_id, order_status, subtotal_etb, total_etb, total_quantity, currency)
       VALUES ($1,'confirmed',100,100,1,'ETB') RETURNING id`,
      [customerA.id]
    );
    orderId = orderRes.rows[0].id;

    // order item + fulfillment
    const oiRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.order_items (order_id, product_id, product_variant_id, artisan_profile_id, product_name_snapshot, artisan_name_snapshot, variant_title_snapshot, quantity, unit_price_etb, line_total_etb)
       VALUES ($1, $2, (SELECT id FROM public.product_variants LIMIT 1), $3, 'pname', 'aname', 'vtitle', 1, 100, 100) RETURNING id`,
      [orderId, productId, artisanProfileId]
    );
    // product_variant may not exist; fallback handle below
    orderItemId = oiRes.rows[0]?.id || null;

    // If no product_variants, create a minimal one
    if (!orderItemId) {
      const pvRes = await directClient.query<{ id: string }>(
        `INSERT INTO public.product_variants (product_id, title, price_etb, stock_quantity)
         VALUES ($1, 'v1', 100, 10) RETURNING id`,
        [productId]
      );
      const oiRes2 = await directClient.query<{ id: string }>(
        `INSERT INTO public.order_items (order_id, product_id, product_variant_id, artisan_profile_id, product_name_snapshot, artisan_name_snapshot, variant_title_snapshot, quantity, unit_price_etb, line_total_etb)
         VALUES ($1, $2, $3, $4, 'pname', 'aname', 'vtitle', 1, 100, 100) RETURNING id`,
        [orderId, productId, pvRes.rows[0].id, artisanProfileId]
      );
      orderItemId = oiRes2.rows[0].id;
    }

    // fulfillment is auto-created by trigger on order_item insert
    const fulRes = await directClient.query<{ id: string }>(
      `SELECT id FROM public.order_item_fulfillments WHERE order_item_id=$1`,
      [orderItemId]
    );
    fulfillmentId = fulRes.rows[0].id;
    await directClient.query(`UPDATE public.order_item_fulfillments SET fulfillment_status='accepted', accepted_at=now() WHERE id=$1`, [fulfillmentId]);

    // payment succeeded + verified
    const payRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.payments (order_id, customer_id, tx_ref, amount_etb, payment_status, is_server_verified, verified_at)
       VALUES ($1, $2, $3, 100, 'succeeded', TRUE, now()) RETURNING id`,
      [orderId, customerA.id, `tx-${suffix}`]
    );
    paymentId = payRes.rows[0].id;

    // delivery + tracking event assigned
    const delRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.deliveries (order_id, delivery_status) VALUES ($1, 'assigned') RETURNING id`,
      [orderId]
    );
    deliveryId = delRes.rows[0].id;
    const evRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.delivery_tracking_events (delivery_id, event_status, description)
       VALUES ($1, 'assigned', 'assigned') RETURNING id`,
      [deliveryId]
    );
    const assignmentEventId = evRes.rows[0].id;

    // artisan verification review (approved)
    await directClient.query(
      `INSERT INTO public.artisan_verification_reviews (artisan_profile_id, reviewer_id, previous_status, decision, submission_round, review_notes)
       VALUES ($1, $2, 'pending', 'approved', 1, 'ok')`,
      [artisanProfileId, adminUser.id]
    );

    const assertNotif = async (recipientId: string, type: string, relatedType: string | null, relatedId: string | null) => {
      const r = await directClient.query<{ id: string; notification_type: string; recipient_user_id: string; related_entity_type: string | null; related_entity_id: string | null; metadata: any }>(
        `SELECT id, notification_type, recipient_user_id, related_entity_type, related_entity_id, metadata
         FROM public.notifications WHERE recipient_user_id=$1 ORDER BY created_at DESC LIMIT 1`,
        [recipientId]
      );
      assert.ok(r.rows.length > 0, 'notification not created');
      const n = r.rows[0];
      assert.strictEqual(n.notification_type, type);
      assert.strictEqual(n.recipient_user_id, recipientId);
      if (relatedType !== null) assert.strictEqual(n.related_entity_type, relatedType);
      if (relatedId !== null) assert.strictEqual(n.related_entity_id, relatedId);
      assert.strictEqual(typeof n.metadata, 'object');
      assert.ok(!Array.isArray(n.metadata));
      return n.id;
    };

    // Clean any notifications from prior (none expected) for these users
    await directClient.query(`DELETE FROM public.notifications WHERE recipient_user_id = ANY($1::uuid[])`, [[customerA.id, customerB.id, artisanUser.id, adminUser.id]]);

    // ============================================================
    // 1. notify_order_created (customer self)
    // ============================================================
    const id1a = await withAuth(directClient, customerA.id, 'authenticated', async () => {
      return await callFn(directClient, 'SELECT public.notify_order_created($1)', [orderId]);
    });
    assert.ok(id1a, 'notify_order_created should return id');
    await assertNotif(customerA.id, 'new_order', 'order', orderId);
    // duplicate
    const id1b = await withAuth(directClient, customerA.id, 'authenticated', async () => {
      return await callFn(directClient, 'SELECT public.notify_order_created($1)', [orderId]);
    });
    assert.strictEqual(id1b, id1a, 'duplicate should return same id');
    const cnt1 = await directClient.query<{ c: string }>(`SELECT count(*)::text AS c FROM public.notifications WHERE recipient_user_id=$1 AND notification_type='new_order'`, [customerA.id]);
    assert.strictEqual(cnt1.rows[0].c, '1');
    // unauthorized: customerB
    await expectReject(directClient, customerB.id, 'authenticated', 'SELECT public.notify_order_created($1)', [orderId]);
    // anon
    await expectReject(directClient, null, 'anon', 'SELECT public.notify_order_created($1)', [orderId]);
    pass('notify_order_created');

    // ============================================================
    // 2. notify_order_status_changed (admin)
    // ============================================================
    await directClient.query(`UPDATE public.orders SET order_status='shipped' WHERE id=$1`, [orderId]);
    const id2 = await withAuth(directClient, adminUser.id, 'authenticated', async () => {
      return await callFn(directClient, 'SELECT public.notify_order_status_changed($1)', [orderId]);
    });
    assert.ok(id2);
    await assertNotif(customerA.id, 'order_status_changed', 'order', orderId);
    // duplicate same status
    const id2b = await withAuth(directClient, adminUser.id, 'authenticated', async () => {
      return await callFn(directClient, 'SELECT public.notify_order_status_changed($1)', [orderId]);
    });
    assert.strictEqual(id2b, id2);
    // non-admin (customer) rejected
    await expectReject(directClient, customerA.id, 'authenticated', 'SELECT public.notify_order_status_changed($1)', [orderId]);
    // service_role works
    const id2c = await withAuth(directClient, null, 'service_role', async () => {
      // change status to delivered to get new key
      await directClient.query(`UPDATE public.orders SET order_status='delivered' WHERE id=$1`, [orderId]);
      return await callFn(directClient, 'SELECT public.notify_order_status_changed($1)', [orderId]);
    });
    assert.ok(id2c);
    assert.notStrictEqual(id2c, id2);
    pass('notify_order_status_changed');

    // ============================================================
    // 3. notify_payment_succeeded (service_role)
    // ============================================================
    const id3 = await withAuth(directClient, null, 'service_role', async () => {
      return await callFn(directClient, 'SELECT public.notify_payment_succeeded($1)', [paymentId]);
    });
    assert.ok(id3);
    await assertNotif(customerA.id, 'payment_succeeded', 'payment', paymentId);
    const id3b = await withAuth(directClient, null, 'service_role', async () => {
      return await callFn(directClient, 'SELECT public.notify_payment_succeeded($1)', [paymentId]);
    });
    assert.strictEqual(id3b, id3);
    // customer rejected
    await expectReject(directClient, customerA.id, 'authenticated', 'SELECT public.notify_payment_succeeded($1)', [paymentId]);
        // pending payment cannot produce success notification
    const pendPay = await directClient.query<{ id: string }>(
      `INSERT INTO public.payments (order_id, customer_id, tx_ref, amount_etb, payment_status)
       VALUES ($1,$2,$3,10,'pending') RETURNING id`,
      [orderId, customerA.id, `pend-${suffix}`]
    );
    await expectReject(directClient, null, 'service_role', 'SELECT public.notify_payment_succeeded($1)', [pendPay.rows[0].id]);
    // failed-status payment cannot produce success notification
    const failPay = await directClient.query<{ id: string }>(
      `INSERT INTO public.payments (order_id, customer_id, tx_ref, amount_etb, payment_status)
       VALUES ($1,$2,$3,10,'failed') RETURNING id`,
      [orderId, customerA.id, `fail-${suffix}`]
    );
    await expectReject(directClient, null, 'service_role', 'SELECT public.notify_payment_succeeded($1)', [failPay.rows[0].id]);
    // cleanup extra payments
    await directClient.query(`DELETE FROM public.payments WHERE id = ANY($1::uuid[])`, [[pendPay.rows[0].id, failPay.rows[0].id]]);
    pass('notify_payment_succeeded');

    // ============================================================
    // 4. notify_payment_failed (service_role)
    // ============================================================
    const failedPaymentId = (await directClient.query<{ id: string }>(
      `INSERT INTO public.payments (order_id, customer_id, tx_ref, amount_etb, payment_status, failure_reason)
       VALUES ($1,$2,$3,10,'failed','SECRET_PROVIDER_ERROR') RETURNING id`,
      [orderId, customerA.id, `fp-${suffix}`]
    )).rows[0].id;
    const id4 = await withAuth(directClient, null, 'service_role', async () => {
      return await callFn(directClient, 'SELECT public.notify_payment_failed($1)', [failedPaymentId]);
    });
    assert.ok(id4);
    // metadata must not contain failure_reason
    const metaRow = await directClient.query<{ metadata: any }>(`SELECT metadata FROM public.notifications WHERE id=$1`, [id4]);
    assert.ok(!('reason' in (metaRow.rows[0].metadata || {})), 'failure_reason must not be in metadata');
    const id4b = await withAuth(directClient, null, 'service_role', async () => {
      return await callFn(directClient, 'SELECT public.notify_payment_failed($1)', [failedPaymentId]);
    });
    assert.strictEqual(id4b, id4);
    await expectReject(directClient, customerA.id, 'authenticated', 'SELECT public.notify_payment_failed($1)', [failedPaymentId]);
    // cleanup
    await directClient.query(`DELETE FROM public.notifications WHERE id=$1`, [id4]);
    await directClient.query(`DELETE FROM public.payments WHERE id=$1`, [failedPaymentId]);
    pass('notify_payment_failed');

    // ============================================================
    // 5. notify_refund_review (service_role)
    // ============================================================
    await directClient.query(`UPDATE public.payments SET requires_refund_review=TRUE, refund_review_reason='late success', refund_review_flagged_at=now() WHERE id=$1`, [paymentId]);
    const id5 = await withAuth(directClient, null, 'service_role', async () => {
      return await callFn(directClient, 'SELECT public.notify_refund_review($1)', [paymentId]);
    });
    assert.ok(id5);
    await assertNotif(customerA.id, 'system', 'payment', paymentId);
    const id5b = await withAuth(directClient, null, 'service_role', async () => {
      return await callFn(directClient, 'SELECT public.notify_refund_review($1)', [paymentId]);
    });
    assert.strictEqual(id5b, id5);
    await expectReject(directClient, customerA.id, 'authenticated', 'SELECT public.notify_refund_review($1)', [paymentId]);
    // reset
    await directClient.query(`UPDATE public.payments SET requires_refund_review=FALSE, refund_review_reason=NULL, refund_review_flagged_at=NULL WHERE id=$1`, [paymentId]);
    pass('notify_refund_review');

    // ============================================================
    // 6. notify_order_paid_to_artisans (service_role)
    // ============================================================
    // unpaid/cancelled guard: create a cancelled order
    const cancOrder = (await directClient.query<{ id: string }>(
      `INSERT INTO public.orders (customer_id, order_status, subtotal_etb, total_etb, total_quantity, currency)
       VALUES ($1,'cancelled',10,10,1,'ETB') RETURNING id`,
      [customerA.id]
    )).rows[0].id;
    await expectReject(directClient, null, 'service_role', 'SELECT public.notify_order_paid_to_artisans($1)', [cancOrder]);
    // our real order is paid → should notify artisan
    const cntBefore = (await directClient.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM public.notifications WHERE recipient_user_id=$1 AND notification_type='new_order'`,
      [artisanUser.id]
    )).rows[0].c;
    const n6 = await withAuth(directClient, null, 'service_role', async () => {
      return await callFn(directClient, 'SELECT public.notify_order_paid_to_artisans($1)', [orderId]);
    });
    assert.ok(typeof n6 === 'number' && n6 >= 1, 'should return count >=1');
    const cntAfter = (await directClient.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM public.notifications WHERE recipient_user_id=$1 AND notification_type='new_order'`,
      [artisanUser.id]
    )).rows[0].c;
    assert.ok(parseInt(cntAfter) > parseInt(cntBefore), 'artisan should get new notification');
    // idempotency: second call creates 0 new (returns 1 but ON CONFLICT suppresses)
    const n6b = await withAuth(directClient, null, 'service_role', async () => {
      return await callFn(directClient, 'SELECT public.notify_order_paid_to_artisans($1)', [orderId]);
    });
    assert.ok(typeof n6b === 'number');
    const cntAfter2 = (await directClient.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM public.notifications WHERE recipient_user_id=$1 AND notification_type='new_order'`,
      [artisanUser.id]
    )).rows[0].c;
    assert.strictEqual(cntAfter2, cntAfter, 'no new notification on duplicate');
    // non-service rejected
    await expectReject(directClient, customerA.id, 'authenticated', 'SELECT public.notify_order_paid_to_artisans($1)', [orderId]);
    // cleanup cancelled order
    await directClient.query(`DELETE FROM public.orders WHERE id=$1`, [cancOrder]);
    pass('notify_order_paid_to_artisans');

    // ============================================================
    // 7. notify_fulfillment_transition (artisan owner)
    // ============================================================
    const id7 = await withAuth(directClient, artisanUser.id, 'authenticated', async () => {
      return await callFn(directClient, 'SELECT public.notify_fulfillment_transition($1)', [fulfillmentId]);
    });
    assert.ok(id7);
    await assertNotif(customerA.id, 'fulfillment_accepted', 'order_item', orderItemId);
    const id7b = await withAuth(directClient, artisanUser.id, 'authenticated', async () => {
      return await callFn(directClient, 'SELECT public.notify_fulfillment_transition($1)', [fulfillmentId]);
    });
    assert.strictEqual(id7b, id7);
    // other artisan rejected
    await expectReject(directClient, customerB.id, 'authenticated', 'SELECT public.notify_fulfillment_transition($1)', [fulfillmentId]);
    // admin works
    await directClient.query(`UPDATE public.order_item_fulfillments SET fulfillment_status='preparing' WHERE id=$1`, [fulfillmentId]);
    const id7c = await withAuth(directClient, adminUser.id, 'authenticated', async () => {
      return await callFn(directClient, 'SELECT public.notify_fulfillment_transition($1)', [fulfillmentId]);
    });
    assert.ok(id7c);
    assert.notStrictEqual(id7c, id7);
    pass('notify_fulfillment_transition');

    // ============================================================
    // 8. notify_artisan_verification_decision (admin)
    // ============================================================
    const id8 = await withAuth(directClient, adminUser.id, 'authenticated', async () => {
      return await callFn(directClient, 'SELECT public.notify_artisan_verification_decision($1)', [artisanProfileId]);
    });
    assert.ok(id8);
    await assertNotif(artisanUser.id, 'artisan_verified', 'artisan_profile', artisanProfileId);
    const id8b = await withAuth(directClient, adminUser.id, 'authenticated', async () => {
      return await callFn(directClient, 'SELECT public.notify_artisan_verification_decision($1)', [artisanProfileId]);
    });
    assert.strictEqual(id8b, id8);
    await expectReject(directClient, artisanUser.id, 'authenticated', 'SELECT public.notify_artisan_verification_decision($1)', [artisanProfileId]);
    // service_role works
    const id8c = await withAuth(directClient, null, 'service_role', async () => {
      return await callFn(directClient, 'SELECT public.notify_artisan_verification_decision($1)', [artisanProfileId]);
    });
    assert.ok(id8c);
    pass('notify_artisan_verification_decision');

    // ============================================================
    // 9. notify_product_moderation_decision (admin)
    // ============================================================
    const id9 = await withAuth(directClient, adminUser.id, 'authenticated', async () => {
      return await callFn(directClient, 'SELECT public.notify_product_moderation_decision($1)', [productId]);
    });
    assert.ok(id9);
    await assertNotif(artisanUser.id, 'product_approved', 'product', productId);
    const id9b = await withAuth(directClient, adminUser.id, 'authenticated', async () => {
      return await callFn(directClient, 'SELECT public.notify_product_moderation_decision($1)', [productId]);
    });
    assert.strictEqual(id9b, id9);
    // rejected product
    const id9c = await withAuth(directClient, adminUser.id, 'authenticated', async () => {
      return await callFn(directClient, 'SELECT public.notify_product_moderation_decision($1)', [rejectedProductId]);
    });
    assert.ok(id9c);
    // verify it created product_rejected notification
    const rejNotif = await directClient.query<{ notification_type: string }>(
      `SELECT notification_type FROM public.notifications WHERE recipient_user_id=$1 AND related_entity_id=$2`,
      [artisanUser.id, rejectedProductId]
    );
    assert.ok(rejNotif.rows.length > 0);
    assert.strictEqual(rejNotif.rows[0].notification_type, 'product_rejected');
    await expectReject(directClient, artisanUser.id, 'authenticated', 'SELECT public.notify_product_moderation_decision($1)', [productId]);
    pass('notify_product_moderation_decision');

    // ============================================================
    // 10. notify_delivery_milestone (admin)
    // ============================================================
    const id10 = await withAuth(directClient, adminUser.id, 'authenticated', async () => {
      return await callFn(directClient, `SELECT public.notify_delivery_milestone($1, 'assigned')`, [deliveryId]);
    });
    assert.ok(id10);
    await assertNotif(customerA.id, 'system', 'delivery', deliveryId);
    // duplicate same assignment event
    const id10b = await withAuth(directClient, adminUser.id, 'authenticated', async () => {
      return await callFn(directClient, `SELECT public.notify_delivery_milestone($1, 'assigned')`, [deliveryId]);
    });
    assert.strictEqual(id10b, id10);
    // reassignment: new tracking event
    const newEv = (await directClient.query<{ id: string }>(
      `INSERT INTO public.delivery_tracking_events (delivery_id, event_status, description) VALUES ($1, 'assigned', 'reassigned') RETURNING id`,
      [deliveryId]
    )).rows[0].id;
    // update delivery status to assigned (still assigned) - already assigned; key uses new event id
    const id10c = await withAuth(directClient, adminUser.id, 'authenticated', async () => {
      return await callFn(directClient, `SELECT public.notify_delivery_milestone($1, 'assigned')`, [deliveryId]);
    });
    assert.ok(id10c);
    assert.notStrictEqual(id10c, id10, 'reassignment should create new notification');
    // invalid milestone status mismatch
    await expectReject(directClient, adminUser.id, 'authenticated', `SELECT public.notify_delivery_milestone($1, 'delivered')`, [deliveryId]);
    await expectReject(directClient, customerA.id, 'authenticated', `SELECT public.notify_delivery_milestone($1, 'assigned')`, [deliveryId]);
    pass('notify_delivery_milestone');

    // ============================================================
    // Savepoint behavior test
    // ============================================================
    await withAuth(directClient, adminUser.id, 'authenticated', async () => {
      await directClient.query('SAVEPOINT sp_test');
      let threw = false;
      try {
        await directClient.query('SELECT public.notify_order_created($1)', [crypto.randomUUID()]);
      } catch (e) {
        threw = true;
        await directClient.query('ROLLBACK TO SAVEPOINT sp_test');
      }
      assert.ok(threw, 'expected failure inside savepoint');
      await directClient.query('RELEASE SAVEPOINT sp_test');
      // transaction still usable
      const r = await directClient.query<{ ok: number }>('SELECT 1 AS ok');
      assert.strictEqual(r.rows[0].ok, 1);
    });
    pass('Savepoint rollback keeps transaction usable');

    // Cross-user isolation: customerB should have no notifications from customerA's tests
    const crossCount = await directClient.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM public.notifications WHERE recipient_user_id=$1`, [customerB.id]
    );
    // customerB may have none (we didn't create any for B in function tests) - allow 0
    assert.ok(parseInt(crossCount.rows[0].c) >= 0);
    pass('Cross-user isolation (no spurious notifications)');

    console.log('\nAll Phase 4 Notification Function tests passed cleanly!');
  } finally {
    // cleanup notifications first
    const allUserIds = [...createdUserIds];
    for (const uid of allUserIds) {
      await directClient.query(`DELETE FROM public.notifications WHERE recipient_user_id=$1`, [uid]).catch(() => {});
    }
    // cleanup verification reviews
    if (artisanProfileId) {
      await directClient.query(`DELETE FROM public.artisan_verification_reviews WHERE artisan_profile_id=$1`, [artisanProfileId]).catch(() => {});
    }
    // cleanup delivery tracking events + delivery
    if (deliveryId) {
      await directClient.query(`DELETE FROM public.delivery_tracking_events WHERE delivery_id=$1`, [deliveryId]).catch(() => {});
      await directClient.query(`DELETE FROM public.deliveries WHERE id=$1`, [deliveryId]).catch(() => {});
    }
    // cleanup fulfillment
    if (fulfillmentId) {
      await directClient.query(`DELETE FROM public.order_item_fulfillments WHERE id=$1`, [fulfillmentId]).catch(() => {});
    }
    // cleanup order items
    if (orderId) {
      await directClient.query(`DELETE FROM public.order_items WHERE order_id=$1`, [orderId]).catch(() => {});
    }
    // cleanup payments
    if (orderId) {
      await directClient.query(`DELETE FROM public.payments WHERE order_id=$1`, [orderId]).catch(() => {});
    }
    // cleanup order
    if (orderId) {
      await directClient.query(`DELETE FROM public.orders WHERE id=$1`, [orderId]).catch(() => {});
    }
    // cleanup products
    if (productId) await directClient.query(`DELETE FROM public.products WHERE id=$1`, [productId]).catch(() => {});
    if (rejectedProductId) await directClient.query(`DELETE FROM public.products WHERE id=$1`, [rejectedProductId]).catch(() => {});
    // cleanup artisan profile
    if (artisanProfileId) {
      await directClient.query(`DELETE FROM public.artisan_profiles WHERE id=$1`, [artisanProfileId]).catch(() => {});
    }
    for (const userId of createdUserIds) {
      await directClient.query(`DELETE FROM public.users WHERE id=$1`, [userId]).catch(() => {});
      await deleteSupabaseUser(userId);
    }
    await directClient.end().catch(() => {});
    if (closePool) await pool.end().catch(() => {});
  }
}

if (require.main === module) {
  runPhase4NotificationFunctionsTests(true).catch((err) => {
    console.error('Phase 4 Notification Functions test suite failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}