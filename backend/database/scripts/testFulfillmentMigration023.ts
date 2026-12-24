import assert from 'assert';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Client } from 'pg';

import { createDirectClient } from './dbClient';

const migrationFile = '023_artisan_order_item_fulfillment.sql';

async function expectSqlError(
  client: Client,
  label: string,
  expectedPattern: RegExp | null,
  fn: () => Promise<unknown>
): Promise<void> {
  await client.query('SAVEPOINT sp_expect_err_023');
  try {
    await fn();
  } catch (err) {
    await client.query('ROLLBACK TO SAVEPOINT sp_expect_err_023');
    await client.query('RELEASE SAVEPOINT sp_expect_err_023');
    if (expectedPattern) {
      const msg = err instanceof Error ? err.message : String(err);
      assert.match(msg, expectedPattern, `[${label}] unexpected error: ${msg}`);
    }
    return;
  }
  await client.query('RELEASE SAVEPOINT sp_expect_err_023');
  throw new Error(`Expected SQL error for [${label}], but query succeeded.`);
}

async function setAuthActor(client: Client, userId: string | null): Promise<void> {
  const claims = userId
    ? JSON.stringify({ sub: userId, role: 'authenticated' })
    : JSON.stringify({ role: 'authenticated' });
  await client.query(`SET LOCAL ROLE authenticated`);
  await client.query(`SELECT set_config('request.jwt.claims', $1, true)`, [claims]);
}

async function resetActor(client: Client): Promise<void> {
  await client.query(`RESET ROLE`);
  await client.query(`SELECT set_config('request.jwt.claims', '', true)`);
}

async function runTests(): Promise<void> {
  const migrationPath = path.resolve(__dirname, '../migrations', migrationFile);
  const migrationSql = fs.readFileSync(migrationPath, 'utf8');

  const client = createDirectClient();
  await client.connect();
  const pass = (label: string) => console.log(`[PASS] ${label}`);

  let isPermanentlyApplied = false;

  try {
    const migCheck = await client.query<{ version: string }>(
      `SELECT version FROM public.schema_migrations WHERE version = $1`,
      [migrationFile]
    );
    isPermanentlyApplied = migCheck.rows.length > 0;

    await client.query('BEGIN');

    if (!isPermanentlyApplied) {
      // Seed representative orders before applying the migration so backfill can be tested.
      const suffix = crypto.randomBytes(4).toString('hex');
      const customerId = crypto.randomUUID();
      const artisanUserId = crypto.randomUUID();

      await client.query(
        `INSERT INTO auth.users (id, email, raw_user_meta_data, aud, role)
         VALUES ($1, $2, jsonb_build_object('full_name', $3::text), 'authenticated', 'authenticated')`,
        [customerId, `ful023-cust-${suffix}@local.test`, 'Fulfillment Customer']
      );
      await client.query(
        `INSERT INTO auth.users (id, email, raw_user_meta_data, aud, role)
         VALUES ($1, $2, jsonb_build_object('full_name', $3::text), 'authenticated', 'authenticated')`,
        [artisanUserId, `ful023-art-${suffix}@local.test`, 'Fulfillment Artisan']
      );
      await client.query(`UPDATE public.users SET role = 'artisan' WHERE id = $1`, [artisanUserId]);

      const apRes = await client.query<{ id: string }>(
        `INSERT INTO public.artisan_profiles (
           user_id, business_name, slug, craft_specialty, region, city,
           verification_status, is_accepting_orders, verified_at
         )
         VALUES ($1, $2, $3, 'Weaving', 'Addis Ababa', 'Bole', 'approved', TRUE, now())
         RETURNING id`,
        [artisanUserId, `Fulfillment Shop ${suffix}`, `fulfillment-shop-${suffix}`]
      );
      const artisanProfileId = apRes.rows[0].id;

      const catRes = await client.query<{ id: string }>(
        `INSERT INTO public.categories (name, slug, is_active, display_order)
         VALUES ($1, $2, TRUE, 999) RETURNING id`,
        [`Fulfillment Cat ${suffix}`, `fulfillment-cat-${suffix}`]
      );
      const categoryId = catRes.rows[0].id;

      const prodRes = await client.query<{ id: string }>(
        `INSERT INTO public.products (
           artisan_profile_id, category_id, name, slug, description,
           base_price_etb, origin_region, status, published_at
         )
         VALUES ($1, $2, $3, $4, 'Fulfillment item', 1000.00, 'Addis Ababa', 'published', now())
         RETURNING id`,
        [artisanProfileId, categoryId, `Fulfillment Product ${suffix}`, `fulfillment-product-${suffix}`]
      );
      const productId = prodRes.rows[0].id;

      const varRes = await client.query<{ id: string }>(
        `UPDATE public.product_variants
         SET price_etb = 1000.00, stock_quantity = 10, is_available = TRUE
         WHERE product_id = $1 AND is_default = TRUE
         RETURNING id`,
        [productId]
      );
      const variantId = varRes.rows[0].id;

      const statuses = ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'];
      const orderIds: string[] = [];
      for (const status of statuses) {
        const orderRes = await client.query<{ id: string }>(
          `INSERT INTO public.orders (
             customer_id, order_status, subtotal_etb, delivery_fee_etb, total_etb,
             total_quantity, currency, cancelled_at, stock_restored_at, placed_at
           )
           VALUES ($1, $2, 1000.00, 0, 1000.00, 1, 'ETB', $3, $4, now())
           RETURNING id`,
          [
            customerId,
            status,
            status === 'cancelled' ? new Date().toISOString() : null,
            status === 'cancelled' ? new Date().toISOString() : null,
          ]
        );
        const orderId = orderRes.rows[0].id;
        orderIds.push(orderId);

        await client.query(
          `INSERT INTO public.order_items (
             order_id, product_id, product_variant_id, artisan_profile_id,
             product_name_snapshot, artisan_name_snapshot, variant_title_snapshot,
             selected_variations_snapshot, quantity, unit_price_etb, line_total_etb
           )
           VALUES ($1, $2, $3, $4, 'Snapshot Product', 'Snapshot Artisan', 'Standard', '{}'::jsonb, 1, 1000.00, 1000.00)`,
          [orderId, productId, variantId, artisanProfileId]
        );
      }

      await client.query(migrationSql);
      pass('Migration 023 SQL executes cleanly inside validation transaction');

      const expected = new Map<string, string>([
        ['pending', 'pending'],
        ['confirmed', 'pending'],
        ['processing', 'accepted'],
        ['shipped', 'ready_for_shipment'],
        ['delivered', 'fulfilled'],
        ['cancelled', 'cancelled'],
      ]);

      for (let i = 0; i < statuses.length; i++) {
        const status = statuses[i];
        const orderId = orderIds[i];
        const row = await client.query<{ fulfillment_status: string }>(
          `SELECT f.fulfillment_status
           FROM public.order_item_fulfillments f
           JOIN public.order_items oi ON oi.id = f.order_item_id
           WHERE oi.order_id = $1`,
          [orderId]
        );
        assert.strictEqual(row.rows.length, 1);
        assert.strictEqual(row.rows[0].fulfillment_status, expected.get(status));
      }
      pass('Historical backfill mapping verified for all global order statuses');
    } else {
      pass('Migration 023 already applied in schema_migrations');
    }

    // Verify tables and RLS.
    for (const table of ['order_item_fulfillments', 'order_item_fulfillment_events']) {
      const rls = await client.query<{ rowsecurity: boolean }>(
        `SELECT rowsecurity FROM pg_tables WHERE schemaname = 'public' AND tablename = $1`,
        [table]
      );
      assert.strictEqual(rls.rows.length, 1);
      assert.strictEqual(rls.rows[0].rowsecurity, true);
    }
    pass('Fulfillment tables exist with RLS enabled');

    // Verify grants.
    for (const table of ['order_item_fulfillments', 'order_item_fulfillment_events']) {
      const priv = await client.query<{ can_select: boolean }>(
        `SELECT has_table_privilege('authenticated', 'public.' || $1, 'SELECT') AS can_select`,
        [table]
      );
      assert.strictEqual(priv.rows[0].can_select, true);
    }
    pass('Authenticated SELECT grants verified');

    // Verify append-only trigger metadata.
    const trigger = await client.query<{ tgname: string }>(
      `SELECT tgname FROM pg_trigger
       WHERE tgrelid = 'public.order_item_fulfillment_events'::regclass
         AND tgname = 'trg_prevent_order_item_fulfillment_events_mutation'`
    );
    assert.strictEqual(trigger.rows.length, 1);
    pass('Append-only event trigger verified');

    // Seed isolated context for relationship, RLS, and cancellation tests.
    const suffix = crypto.randomBytes(4).toString('hex');
    const adminId = crypto.randomUUID();
    const artisanAUserId = crypto.randomUUID();
    const artisanBUserId = crypto.randomUUID();
    const customerId = crypto.randomUUID();

    for (const [id, email, name] of [
      [adminId, `ful023-admin-${suffix}@local.test`, 'Fulfillment Admin'],
      [artisanAUserId, `ful023-arta-${suffix}@local.test`, 'Fulfillment Artisan A'],
      [artisanBUserId, `ful023-artb-${suffix}@local.test`, 'Fulfillment Artisan B'],
      [customerId, `ful023-cust-${suffix}@local.test`, 'Fulfillment Customer'],
    ]) {
      await client.query(
        `INSERT INTO auth.users (id, email, raw_user_meta_data, aud, role)
         VALUES ($1, $2, jsonb_build_object('full_name', $3::text), 'authenticated', 'authenticated')`,
        [id, email, name]
      );
    }

    await client.query(`UPDATE public.users SET role = 'admin' WHERE id = $1`, [adminId]);
    await client.query(`UPDATE public.users SET role = 'artisan' WHERE id = ANY($1::uuid[])`, [
      [artisanAUserId, artisanBUserId],
    ]);

    const apARes = await client.query<{ id: string }>(
      `INSERT INTO public.artisan_profiles (
         user_id, business_name, slug, craft_specialty, region, city,
         verification_status, is_accepting_orders, verified_at
       )
       VALUES ($1, $2, $3, 'Weaving', 'Addis Ababa', 'Bole', 'approved', TRUE, now())
       RETURNING id`,
      [artisanAUserId, `Shop A ${suffix}`, `shop-a-${suffix}`]
    );
    const artisanAProfileId = apARes.rows[0].id;

    const apBRes = await client.query<{ id: string }>(
      `INSERT INTO public.artisan_profiles (
         user_id, business_name, slug, craft_specialty, region, city,
         verification_status, is_accepting_orders, verified_at
       )
       VALUES ($1, $2, $3, 'Pottery', 'Amhara', 'Gondar', 'approved', TRUE, now())
       RETURNING id`,
      [artisanBUserId, `Shop B ${suffix}`, `shop-b-${suffix}`]
    );
    const artisanBProfileId = apBRes.rows[0].id;

    const catRes = await client.query<{ id: string }>(
      `INSERT INTO public.categories (name, slug, is_active, display_order)
       VALUES ($1, $2, TRUE, 999) RETURNING id`,
      [`Fulfillment Cat ${suffix}`, `fulfillment-cat-${suffix}`]
    );
    const categoryId = catRes.rows[0].id;

    const prodARes = await client.query<{ id: string }>(
      `INSERT INTO public.products (
         artisan_profile_id, category_id, name, slug, description,
         base_price_etb, origin_region, status, published_at
       )
       VALUES ($1, $2, $3, $4, 'Item A', 1000.00, 'Addis Ababa', 'published', now())
       RETURNING id`,
      [artisanAProfileId, categoryId, `Product A ${suffix}`, `product-a-${suffix}`]
    );
    const productAId = prodARes.rows[0].id;

    const prodBRes = await client.query<{ id: string }>(
      `INSERT INTO public.products (
         artisan_profile_id, category_id, name, slug, description,
         base_price_etb, origin_region, status, published_at
       )
       VALUES ($1, $2, $3, $4, 'Item B', 500.00, 'Gondar', 'published', now())
       RETURNING id`,
      [artisanBProfileId, categoryId, `Product B ${suffix}`, `product-b-${suffix}`]
    );
    const productBId = prodBRes.rows[0].id;

    const varARes = await client.query<{ id: string }>(
      `UPDATE public.product_variants
       SET price_etb = 1000.00, stock_quantity = 10, is_available = TRUE
       WHERE product_id = $1 AND is_default = TRUE
       RETURNING id`,
      [productAId]
    );
    const variantAId = varARes.rows[0].id;

    const varBRes = await client.query<{ id: string }>(
      `UPDATE public.product_variants
       SET price_etb = 500.00, stock_quantity = 10, is_available = TRUE
       WHERE product_id = $1 AND is_default = TRUE
       RETURNING id`,
      [productBId]
    );
    const variantBId = varBRes.rows[0].id;

    // Create a paid order with one item from each artisan.
    const cartRes = await client.query<{ id: string }>(
      `INSERT INTO public.carts (customer_id, status) VALUES ($1, 'active') RETURNING id`,
      [customerId]
    );
    await client.query(
      `INSERT INTO public.cart_items (cart_id, product_variant_id, quantity)
       VALUES ($1, $2, 1), ($1, $3, 1)`,
      [cartRes.rows[0].id, variantAId, variantBId]
    );

    await setAuthActor(client, customerId);
    const orderRes = await client.query<{ id: string; total_etb: string }>(
      `SELECT id, total_etb::text
       FROM public.create_customer_order_from_cart(NULL, $1::jsonb, $2, NULL)`,
      [
        JSON.stringify({
          recipient_name: 'Order Buyer',
          phone_number: '+251911223344',
          region: 'Addis Ababa',
          city: 'Bole',
          street_address: 'Bole Atlas 12',
        }),
        `ful023-order-${suffix}`,
      ]
    );
    await resetActor(client);
    const orderId = orderRes.rows[0].id;

    // Initiate and verify payment.
    await setAuthActor(client, customerId);
    const initRes = await client.query<{ payment_id: string; tx_ref: string }>(
      `SELECT payment_id, tx_ref FROM public.initiate_order_payment($1, $2)`,
      [orderId, `ful023-pay-${suffix}`]
    );
    await resetActor(client);

    await client.query(`SET LOCAL ROLE service_role`);
    await client.query(
      `SELECT *
       FROM public.record_verified_payment_result(
         $1, 'succeeded', $2, 'ETB', $3, TRUE, now(), NULL, '{}'::jsonb, $4
       )`,
      [initRes.rows[0].tx_ref, 150000, `CHAPA-ful023-${suffix}`, orderId]
    );
    await resetActor(client);

    await client.query(
      `UPDATE public.orders SET order_status = 'confirmed' WHERE id = $1`,
      [orderId]
    );

    // Automatic trigger created two fulfillments.
    const fulfillmentRows = await client.query<{
      id: string;
      order_item_id: string;
      artisan_profile_id: string;
      fulfillment_status: string;
    }>(
      `SELECT id, order_item_id, artisan_profile_id, fulfillment_status
       FROM public.order_item_fulfillments
       WHERE order_id = $1
       ORDER BY order_item_id ASC`,
      [orderId]
    );
    assert.strictEqual(fulfillmentRows.rows.length, 2);
    assert.ok(fulfillmentRows.rows.every((r) => r.fulfillment_status === 'pending'));
    pass('Automatic fulfillment creation verified');

    // Composite foreign key enforcement.
    await expectSqlError(client, 'mismatched order_id rejected', /foreign key/i, async () => {
      await client.query(
        `UPDATE public.order_item_fulfillments
         SET order_id = $1
         WHERE id = $2`,
        [crypto.randomUUID(), fulfillmentRows.rows[0].id]
      );
    });

    await expectSqlError(client, 'mismatched artisan_profile_id rejected', /foreign key/i, async () => {
      await client.query(
        `UPDATE public.order_item_fulfillments
         SET artisan_profile_id = $1
         WHERE id = $2`,
        [artisanBProfileId, fulfillmentRows.rows.find((r) => r.artisan_profile_id === artisanAProfileId)?.id ?? fulfillmentRows.rows[0].id]
      );
    });
    pass('Composite foreign-key enforcement verified');

    // Event relationship enforcement.
    const validFulfillment = fulfillmentRows.rows.find((r) => r.artisan_profile_id === artisanAProfileId) ?? fulfillmentRows.rows[0];
    await expectSqlError(client, 'event with wrong artisan rejected', /foreign key/i, async () => {
      await client.query(
        `INSERT INTO public.order_item_fulfillment_events (
           fulfillment_id, order_id, artisan_profile_id, new_status, action_type, actor_user_id
         )
         VALUES ($1, $2, $3, 'accepted', 'accept', $4)`,
        [validFulfillment.id, orderId, artisanBProfileId, adminId]
      );
    });
    pass('Event relationship enforcement verified');

    // RLS isolation.
    await setAuthActor(client, artisanAUserId);
    const artA = await client.query<{ id: string }>(
      `SELECT id FROM public.order_item_fulfillments WHERE order_id = $1`,
      [orderId]
    );
    assert.strictEqual(artA.rows.length, 1);

    await resetActor(client);
    await setAuthActor(client, artisanBUserId);
    const artB = await client.query<{ id: string }>(
      `SELECT id FROM public.order_item_fulfillments WHERE order_id = $1`,
      [orderId]
    );
    assert.strictEqual(artB.rows.length, 1);

    await resetActor(client);
    await setAuthActor(client, customerId);
    const cust = await client.query<{ id: string }>(
      `SELECT id FROM public.order_item_fulfillments WHERE order_id = $1`,
      [orderId]
    );
    assert.strictEqual(cust.rows.length, 0);

    await resetActor(client);
    await setAuthActor(client, adminId);
    const admin = await client.query<{ id: string }>(
      `SELECT id FROM public.order_item_fulfillments WHERE order_id = $1`,
      [orderId]
    );
    assert.strictEqual(admin.rows.length, 2);
    await resetActor(client);
    pass('RLS artisan, customer, and admin isolation verified');

    // Direct untrusted write denial.
    await setAuthActor(client, artisanAUserId);
    await expectSqlError(client, 'artisan direct fulfillment update denied', /permission denied/i, async () => {
      await client.query(
        `UPDATE public.order_item_fulfillments SET fulfillment_status = 'accepted' WHERE id = $1`,
        [validFulfillment.id]
      );
    });
    await resetActor(client);

    await setAuthActor(client, artisanAUserId);
    await expectSqlError(client, 'artisan direct event insert denied', /permission denied|only allowed through trusted/i, async () => {
      await client.query(
        `INSERT INTO public.order_item_fulfillment_events (
           fulfillment_id, order_id, artisan_profile_id, new_status, action_type, actor_user_id
         )
         VALUES ($1, $2, $3, 'accepted', 'accept', $4)`,
        [validFulfillment.id, orderId, artisanAProfileId, artisanAUserId]
      );
    });
    await resetActor(client);
    pass('Direct untrusted writes denied');

    // Append-only event protection.
    const insertedEvent = await client.query<{ id: string }>(
      `INSERT INTO public.order_item_fulfillment_events (
         fulfillment_id, order_id, artisan_profile_id, previous_status, new_status,
         action_type, reason, notes, actor_user_id, idempotency_key
       )
       VALUES ($1, $2, $3, 'pending', 'accepted', 'accept', NULL, 'test', $4, $5)
       RETURNING id`,
      [validFulfillment.id, orderId, artisanAProfileId, adminId, `idem-${suffix}`]
    );
    const eventId = insertedEvent.rows[0].id;

    await expectSqlError(client, 'event update blocked', /append-only/i, async () => {
      await client.query(
        `UPDATE public.order_item_fulfillment_events SET notes = 'tampered' WHERE id = $1`,
        [eventId]
      );
    });

    await expectSqlError(client, 'event delete blocked', /append-only/i, async () => {
      await client.query(
        `DELETE FROM public.order_item_fulfillment_events WHERE id = $1`,
        [eventId]
      );
    });
    pass('Append-only event protection verified');

    // Rejection terminal simulation and admin cancellation without double stock restoration.
    const rejectedFulfillment =
      fulfillmentRows.rows.find((r) => r.artisan_profile_id === artisanAProfileId) ?? fulfillmentRows.rows[0];
    const acceptedFulfillment =
      fulfillmentRows.rows.find((r) => r.artisan_profile_id === artisanBProfileId) ?? fulfillmentRows.rows[1];

    await client.query(
      `UPDATE public.order_item_fulfillments
       SET fulfillment_status = 'rejected',
           rejected_at = now(),
           rejection_reason = 'Cannot fulfill this item',
           stock_restored_at = now()
       WHERE id = $1`,
      [rejectedFulfillment.id]
    );

    // Restore stock for the rejected item once.
    await client.query(
      `UPDATE public.product_variants
       SET stock_quantity = stock_quantity + 1
       WHERE id = $1`,
      [variantAId]
    );

    const stockBeforeCancel = await client.query<{ id: string; stock_quantity: number }>(
      `SELECT id, stock_quantity FROM public.product_variants WHERE id = ANY($1::uuid[])`,
      [[variantAId, variantBId]]
    );
    const beforeA = stockBeforeCancel.rows.find((r) => r.id === variantAId)!.stock_quantity;
    const beforeB = stockBeforeCancel.rows.find((r) => r.id === variantBId)!.stock_quantity;

    await setAuthActor(client, adminId);
    const cancelRes = await client.query<{
      order_status: string;
      stock_restored_at: string | null;
      refund_review_flagged: boolean;
    }>(
      `SELECT order_status, stock_restored_at, refund_review_flagged
       FROM public.admin_transition_order_status($1, 'cancelled', 'Workshop issue', 'Cancel test')`,
      [orderId]
    );
    await resetActor(client);

    assert.strictEqual(cancelRes.rows[0].order_status, 'cancelled');
    assert.ok(cancelRes.rows[0].stock_restored_at !== null);
    assert.strictEqual(cancelRes.rows[0].refund_review_flagged, true);

    const stockAfterCancel = await client.query<{ id: string; stock_quantity: number }>(
      `SELECT id, stock_quantity FROM public.product_variants WHERE id = ANY($1::uuid[])`,
      [[variantAId, variantBId]]
    );
    const afterA = stockAfterCancel.rows.find((r) => r.id === variantAId)!.stock_quantity;
    const afterB = stockAfterCancel.rows.find((r) => r.id === variantBId)!.stock_quantity;

    assert.strictEqual(afterA, beforeA, 'Rejected item stock must not be restored twice');
    assert.strictEqual(afterB, beforeB + 1, 'Non-rejected item stock must be restored once');

    const fulfillmentAfterCancel = await client.query<{
      id: string;
      fulfillment_status: string;
    }>(
      `SELECT id, fulfillment_status FROM public.order_item_fulfillments WHERE order_id = $1`,
      [orderId]
    );
    const statusMap = new Map(fulfillmentAfterCancel.rows.map((r) => [r.id, r.fulfillment_status]));
    assert.strictEqual(statusMap.get(rejectedFulfillment.id), 'rejected');
    assert.strictEqual(statusMap.get(acceptedFulfillment.id), 'cancelled');
    pass('Rejection terminal behavior and no-double stock restoration verified');

    await client.query('ROLLBACK');
    console.log('\nRolled back validation transaction cleanly (zero schema/data persisted).');
    console.log('\nDeferred tests: artisan transition RPC behavior is not implemented in Phase 9.3.');
  } catch (err) {
    await resetActor(client).catch(() => {});
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    await client.end().catch(() => {});
  }
}

runTests().catch((err) => {
  console.error('Fulfillment migration 023 test suite failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});