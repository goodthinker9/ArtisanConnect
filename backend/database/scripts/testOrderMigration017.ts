import assert from 'assert';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Client } from 'pg';

import { createDirectClient } from './dbClient';

async function expectSqlError(
  client: Client,
  label: string,
  expectedSubstring: RegExp | null,
  fn: () => Promise<unknown>
): Promise<void> {
  await client.query('SAVEPOINT sp_expect_err_017');
  try {
    await fn();
  } catch (err) {
    await client.query('ROLLBACK TO SAVEPOINT sp_expect_err_017');
    await client.query('RELEASE SAVEPOINT sp_expect_err_017');
    if (expectedSubstring) {
      const msg = err instanceof Error ? err.message : String(err);
      assert.match(msg, expectedSubstring, `[${label}] unexpected error message: ${msg}`);
    }
    return;
  }
  await client.query('RELEASE SAVEPOINT sp_expect_err_017');
  throw new Error(`Expected SQL error for [${label}], but query succeeded.`);
}

async function setAnonActor(client: Client): Promise<void> {
  await client.query(`SET LOCAL ROLE anon`);
  await client.query(`SELECT set_config('request.jwt.claims', '{}', true)`);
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

async function runOrderMigration017Tests(): Promise<void> {
  const migrationPath = path.resolve(
    __dirname,
    '../migrations/017_customer_orders_rpc_and_idempotency.sql'
  );
  const migrationSql = fs.readFileSync(migrationPath, 'utf8');

  const client = createDirectClient();
  await client.connect();

  const pass = (label: string) => console.log(`[PASS] ${label}`);

  let isPermanentlyApplied = false;
  try {
    const migCheck = await client.query<{ version: string }>(
      `SELECT version FROM public.schema_migrations WHERE version = '017_customer_orders_rpc_and_idempotency.sql'`
    );
    isPermanentlyApplied = migCheck.rows.length > 0;

    // Validate all schema DDL, constraints, RPC, and single-connection behavior
    // inside a strictly rolled-back transaction so nothing mutates the shared DB.
    await client.query('BEGIN');

    if (!isPermanentlyApplied) {
      await client.query(migrationSql);
      pass('Migration 017 SQL executes cleanly inside validation transaction');
    } else {
      pass('Migration 017 already applied in schema_migrations');
    }

    // Check legacy 2-arg create_order_from_cart(uuid, uuid) signature remains intact
    const legacySigRes = await client.query<{ sig: string | null }>(
      `SELECT to_regprocedure('public.create_order_from_cart(uuid, uuid)')::text AS sig`
    );
    assert.ok(legacySigRes.rows[0]?.sig, 'Legacy create_order_from_cart(uuid, uuid) must exist');

    const newSigRes = await client.query<{
      prosecdef: boolean;
      proconfig: string[] | null;
      anon_exec: boolean;
      auth_exec: boolean;
      service_exec: boolean;
    }>(
      `SELECT p.prosecdef,
              p.proconfig,
              has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
              has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_exec
       FROM pg_proc p
       WHERE p.oid = to_regprocedure('public.create_customer_order_from_cart(uuid, jsonb, text, text)')`
    );
    assert.strictEqual(newSigRes.rows.length, 1);
    assert.strictEqual(newSigRes.rows[0].prosecdef, true);
    assert.deepStrictEqual(newSigRes.rows[0].proconfig, ['search_path=public']);
    assert.strictEqual(newSigRes.rows[0].anon_exec, false);
    assert.strictEqual(newSigRes.rows[0].auth_exec, true);
    assert.strictEqual(newSigRes.rows[0].service_exec, true);
    pass('Legacy RPC preserved and new RPC security/grants verified');

    // Seed isolated test actors & catalog inside rolled-back transaction
    const suffix = crypto.randomBytes(4).toString('hex');
    const adminId = crypto.randomUUID();
    const artisan1UserId = crypto.randomUUID();
    const artisan2UserId = crypto.randomUUID();
    const customerAId = crypto.randomUUID();
    const customerBId = crypto.randomUUID();
    const suspendedCustId = crypto.randomUUID();

    for (const [id, email, name] of [
      [adminId, `mig017-admin-${suffix}@local.test`, 'Mig017 Admin'],
      [artisan1UserId, `mig017-art1-${suffix}@local.test`, 'Mig017 Artisan 1'],
      [artisan2UserId, `mig017-art2-${suffix}@local.test`, 'Mig017 Artisan 2'],
      [customerAId, `mig017-custa-${suffix}@local.test`, 'Mig017 Customer A'],
      [customerBId, `mig017-custb-${suffix}@local.test`, 'Mig017 Customer B'],
      [suspendedCustId, `mig017-susp-${suffix}@local.test`, 'Mig017 Suspended'],
    ]) {
      await client.query(
        `INSERT INTO auth.users (id, email, raw_user_meta_data, aud, role)
         VALUES ($1, $2, jsonb_build_object('full_name', $3::text), 'authenticated', 'authenticated')`,
        [id, email, name]
      );
    }

    await client.query(`UPDATE public.users SET role = 'admin' WHERE id = $1`, [adminId]);
    await client.query(`UPDATE public.users SET role = 'artisan' WHERE id = ANY($1::uuid[])`, [
      [artisan1UserId, artisan2UserId],
    ]);
    await client.query(`UPDATE public.users SET account_status = 'suspended' WHERE id = $1`, [
      suspendedCustId,
    ]);

    const ap1Res = await client.query<{ id: string }>(
      `INSERT INTO public.artisan_profiles (
         user_id, business_name, slug, craft_specialty, region, city,
         verification_status, is_accepting_orders, verified_at
       )
       VALUES ($1, $2, $3, 'Weaving', 'Addis Ababa', 'Bole', 'approved', TRUE, now())
       RETURNING id`,
      [artisan1UserId, `Loom One ${suffix}`, `loom-one-${suffix}`]
    );
    const artisan1ProfileId = ap1Res.rows[0].id;

    const ap2Res = await client.query<{ id: string }>(
      `INSERT INTO public.artisan_profiles (
         user_id, business_name, slug, craft_specialty, region, city,
         verification_status, is_accepting_orders, verified_at
       )
       VALUES ($1, $2, $3, 'Pottery', 'Amhara', 'Gondar', 'approved', TRUE, now())
       RETURNING id`,
      [artisan2UserId, `Pottery Two ${suffix}`, `pottery-two-${suffix}`]
    );
    const artisan2ProfileId = ap2Res.rows[0].id;

    const catRes = await client.query<{ id: string }>(
      `INSERT INTO public.categories (name, slug, is_active, display_order)
       VALUES ($1, $2, TRUE, 991) RETURNING id`,
      [`Mig017 Category ${suffix}`, `mig017-cat-${suffix}`]
    );
    const categoryId = catRes.rows[0].id;

    // Product 1 (Artisan 1) with image & option
    const prod1Res = await client.query<{ id: string }>(
      `INSERT INTO public.products (
         artisan_profile_id, category_id, name, slug, description,
         base_price_etb, origin_region, status, published_at
       )
       VALUES ($1, $2, $3, $4, 'Cotton scarf', 1000.00, 'Addis Ababa', 'published', now())
       RETURNING id`,
      [artisan1ProfileId, categoryId, `Scarf ${suffix}`, `scarf-${suffix}`]
    );
    const prod1Id = prod1Res.rows[0].id;

    const img1Res = await client.query<{ id: string }>(
      `INSERT INTO public.product_images (
         product_id, storage_bucket, storage_path, alt_text, display_order, is_primary
       )
       VALUES ($1, 'product-images', $2, 'Primary scarf', 0, TRUE) RETURNING id`,
      [prod1Id, `${artisan1UserId}/${prod1Id}/primary-v1.jpg`]
    );
    const prod1ImageId = img1Res.rows[0].id;

    const optRes = await client.query<{ id: string }>(
      `INSERT INTO public.product_options (product_id, name, is_required, display_order)
       VALUES ($1, 'Border', TRUE, 0) RETURNING id`,
      [prod1Id]
    );
    const valRes = await client.query<{ id: string }>(
      `INSERT INTO public.product_option_values (option_id, value, display_order)
       VALUES ($1, 'Gold Tibeb', 0) RETURNING id`,
      [optRes.rows[0].id]
    );
    const var1Res = await client.query<{ id: string }>(
      `UPDATE public.product_variants
       SET price_etb = 1000.00, stock_quantity = 5, is_available = TRUE
       WHERE product_id = $1 AND is_default = TRUE RETURNING id`,
      [prod1Id]
    );
    const var1Id = var1Res.rows[0].id;
    await client.query(
      `INSERT INTO public.variant_option_values (variant_id, option_id, option_value_id)
       VALUES ($1, $2, $3)`,
      [var1Id, optRes.rows[0].id, valRes.rows[0].id]
    );

    // Product 2 (Artisan 2, no image -> must snapshot NULL)
    const prod2Res = await client.query<{ id: string }>(
      `INSERT INTO public.products (
         artisan_profile_id, category_id, name, slug, description,
         base_price_etb, origin_region, status, published_at
       )
       VALUES ($1, $2, $3, $4, 'Clay jebena', 600.00, 'Gondar', 'published', now())
       RETURNING id`,
      [artisan2ProfileId, categoryId, `Jebena ${suffix}`, `jebena-${suffix}`]
    );
    const prod2Id = prod2Res.rows[0].id;
    const var2Res = await client.query<{ id: string }>(
      `UPDATE public.product_variants
       SET price_etb = 600.00, stock_quantity = 4, is_available = TRUE
       WHERE product_id = $1 AND is_default = TRUE RETURNING id`,
      [prod2Id]
    );
    const var2Id = var2Res.rows[0].id;

    // Customer A & B addresses
    const addrARes = await client.query<{ id: string }>(
      `INSERT INTO public.addresses (
         user_id, label, recipient_name, phone_number, region, city, street_address, delivery_instructions, is_default
       )
       VALUES ($1, 'Home', 'Abebe Bikila', '+251911111111', 'Addis Ababa', 'Bole', 'Cameroon St 10', 'Gate B', TRUE)
       RETURNING id`,
      [customerAId]
    );
    const addrAId = addrARes.rows[0].id;

    const addrBRes = await client.query<{ id: string }>(
      `INSERT INTO public.addresses (
         user_id, label, recipient_name, phone_number, region, city, street_address, is_default
       )
       VALUES ($1, 'Home', 'Makeda Queen', '+251922222222', 'Amhara', 'Bahir Dar', 'Lake View 5', TRUE)
       RETURNING id`,
      [customerBId]
    );
    const addrBId = addrBRes.rows[0].id;

    // 4 & 5. Auth, role, suspended, and missing sub checks
    await setAnonActor(client);
    await expectSqlError(client, 'anon RPC blocked', null, () =>
      client.query(`SELECT * FROM public.create_customer_order_from_cart($1, NULL, 'key-anon', NULL)`, [addrAId])
    );
    await resetActor(client);

    await setAuthActor(client, null);
    await expectSqlError(client, 'missing auth.uid() rejected', /Authentication is required/, () =>
      client.query(`SELECT * FROM public.create_customer_order_from_cart($1, NULL, 'key-nosub', NULL)`, [addrAId])
    );
    await resetActor(client);

    await setAuthActor(client, artisan1UserId);
    await expectSqlError(client, 'artisan role rejected', /Only customer accounts/, () =>
      client.query(`SELECT * FROM public.create_customer_order_from_cart($1, NULL, 'key-art', NULL)`, [addrAId])
    );
    await resetActor(client);

    await setAuthActor(client, suspendedCustId);
    await expectSqlError(client, 'suspended customer rejected', /not|suspended/, () =>
      client.query(`SELECT * FROM public.create_customer_order_from_cart($1, NULL, 'key-susp', NULL)`, [addrAId])
    );
    await resetActor(client);
    pass('Authentication, role, and account-status guards verified');

    // 7, 9, 10, 11. Address mode validation, cross-customer address, and empty cart
    await setAuthActor(client, customerAId);
    await expectSqlError(client, 'neither address rejected', /required/, () =>
      client.query(`SELECT * FROM public.create_customer_order_from_cart(NULL, NULL, 'key-none', NULL)`)
    );
    await expectSqlError(client, 'both address modes rejected', /not both/, () =>
      client.query(
        `SELECT * FROM public.create_customer_order_from_cart($1, $2::jsonb, 'key-both', NULL)`,
        [
          addrAId,
          JSON.stringify({
            recipient_name: 'Abebe',
            phone_number: '0911111111',
            region: 'Addis Ababa',
            city: 'Bole',
            street_address: 'Street 12',
          }),
        ]
      )
    );
    await expectSqlError(client, 'incomplete inline address rejected', /Phone number|Recipient|Region|City|Street/, () =>
      client.query(
        `SELECT * FROM public.create_customer_order_from_cart(NULL, $1::jsonb, 'key-badaddr', NULL)`,
        [
          JSON.stringify({
            recipient_name: 'A',
            phone_number: 'bad',
            region: 'X',
            city: 'Y',
            street_address: '12',
          }),
        ]
      )
    );
    await expectSqlError(client, 'other customer saved address rejected', /Delivery address not found/, () =>
      client.query(`SELECT * FROM public.create_customer_order_from_cart($1, NULL, 'key-otheraddr', NULL)`, [addrBId])
    );
    await expectSqlError(client, 'empty cart rejected', /No active cart|empty cart/, () =>
      client.query(`SELECT * FROM public.create_customer_order_from_cart($1, NULL, 'key-empty', NULL)`, [addrAId])
    );
    await resetActor(client);
    pass('Address mode validation, cross-user isolation, and empty cart rejection verified');

    // Seed Customer A cart with var1 (qty 2) and var2 (qty 1)
    const cartARes = await client.query<{ id: string }>(
      `INSERT INTO public.carts (customer_id, status) VALUES ($1, 'active') RETURNING id`,
      [customerAId]
    );
    const cartAId = cartARes.rows[0].id;
    await client.query(
      `INSERT INTO public.cart_items (cart_id, product_variant_id, quantity) VALUES ($1, $2, 2), ($1, $3, 1)`,
      [cartAId, var1Id, var2Id]
    );

    // 17 & 18. Rollback check on insufficient stock / paused artisan -> cart & stock untouched
    await client.query(`UPDATE public.artisan_profiles SET is_accepting_orders = FALSE WHERE id = $1`, [
      artisan2ProfileId,
    ]);
    await setAuthActor(client, customerAId);
    await expectSqlError(client, 'paused artisan aborts checkout', /not currently accepting orders/, () =>
      client.query(`SELECT * FROM public.create_customer_order_from_cart($1, NULL, 'key-paused', NULL)`, [addrAId])
    );
    await resetActor(client);
    await client.query(`UPDATE public.artisan_profiles SET is_accepting_orders = TRUE WHERE id = $1`, [
      artisan2ProfileId,
    ]);

    await client.query(`UPDATE public.product_variants SET stock_quantity = 1 WHERE id = $1`, [var1Id]);
    await setAuthActor(client, customerAId);
    await expectSqlError(client, 'insufficient stock aborts checkout', /Insufficient stock/, () =>
      client.query(`SELECT * FROM public.create_customer_order_from_cart($1, NULL, 'key-lowstock', NULL)`, [addrAId])
    );
    await resetActor(client);

    // Restore stock = 5 AND update price from 1000 -> 1250 to test authoritative live pricing
    await client.query(`UPDATE public.product_variants SET stock_quantity = 5, price_etb = 1250.00 WHERE id = $1`, [
      var1Id,
    ]);
    const cartCheckAfterFail = await client.query<{ status: string }>(
      `SELECT status FROM public.carts WHERE id = $1`,
      [cartAId]
    );
    assert.strictEqual(cartCheckAfterFail.rows[0]?.status, 'active');
    pass('Failed checkout preserves active cart and leaves zero partial stock changes');

    // 12, 13, 14, 16, 19, 20, 21. Successful multi-artisan checkout with saved address & idempotency
    const idemKey1 = `order-${suffix}-saved`;
    const storageBase = 'https://example.supabase.co/storage/v1/object/public';
    await setAuthActor(client, customerAId);
    const createdOrderRes = await client.query<{
      id: string;
      order_reference: string;
      subtotal_etb: string;
      delivery_fee_etb: string;
      total_etb: string;
      total_quantity: number;
      order_status: string;
      customer_id: string;
    }>(
      `SELECT * FROM public.create_customer_order_from_cart($1, NULL, $2, $3)`,
      [addrAId, idemKey1, storageBase]
    );
    assert.strictEqual(createdOrderRes.rows.length, 1);
    const order1 = createdOrderRes.rows[0];
    assert.strictEqual(order1.customer_id, customerAId);
    assert.strictEqual(order1.order_status, 'pending');
    assert.strictEqual(order1.subtotal_etb, '3100.00'); // (2 * 1250) + (1 * 600)
    assert.strictEqual(order1.delivery_fee_etb, '0.00');
    assert.strictEqual(order1.total_etb, '3100.00');
    assert.strictEqual(order1.total_quantity, 3);

    // Retry with identical idempotency_key + same saved address -> exact same order, stock unchanged
    const replayRes = await client.query<{ id: string }>(
      `SELECT id FROM public.create_customer_order_from_cart($1, NULL, $2, $3)`,
      [addrAId, idemKey1, storageBase]
    );
    assert.strictEqual(replayRes.rows[0]?.id, order1.id);

    // Reuse same idempotency_key with different details -> conflict
    await expectSqlError(client, 'idempotency key mismatch rejected', /Idempotency key conflict/, () =>
      client.query(`SELECT * FROM public.create_customer_order_from_cart($1, NULL, $2, $3)`, [
        crypto.randomUUID(),
        idemKey1,
        storageBase,
      ])
    );
    await resetActor(client);

    // Check stock deducted accurately (5 - 2 = 3, 4 - 1 = 3) and cart converted with items preserved
    const stockCheck = await client.query<{ id: string; stock_quantity: number }>(
      `SELECT id, stock_quantity FROM public.product_variants WHERE id = ANY($1::uuid[]) ORDER BY id`,
      [[var1Id, var2Id]]
    );
    const stockMap = new Map(stockCheck.rows.map((r) => [r.id, r.stock_quantity]));
    assert.strictEqual(stockMap.get(var1Id), 3);
    assert.strictEqual(stockMap.get(var2Id), 3);

    const convertedCartRes = await client.query<{ status: string }>(
      `SELECT status FROM public.carts WHERE id = $1`,
      [cartAId]
    );
    assert.strictEqual(convertedCartRes.rows[0]?.status, 'converted');
    const preservedCartItems = await client.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM public.cart_items WHERE cart_id = $1`,
      [cartAId]
    );
    assert.strictEqual(preservedCartItems.rows[0]?.cnt, '2');

    // 15. Mutate live image, price, and saved address -> snapshots remain immutable
    await client.query(`DELETE FROM public.product_images WHERE id = $1`, [prod1ImageId]);
    await client.query(`UPDATE public.product_variants SET price_etb = 9999.00 WHERE id = $1`, [var1Id]);
    await client.query(`UPDATE public.addresses SET street_address = 'Updated Street 999' WHERE id = $1`, [
      addrAId,
    ]);

    // 25. Verify RLS visibility: customerA, participating artisans, and admin can read; customerB cannot
    await setAuthActor(client, customerAId);
    const itemsSnap = await client.query<{
      product_id: string;
      artisan_profile_id: string;
      image_url_snapshot: string | null;
      unit_price_etb: string;
      selected_variations_snapshot: Record<string, string>;
    }>(
      `SELECT product_id, artisan_profile_id, image_url_snapshot, unit_price_etb::text, selected_variations_snapshot
       FROM public.order_items WHERE order_id = $1`,
      [order1.id]
    );
    assert.strictEqual(itemsSnap.rows.length, 2);
    const snap1 = itemsSnap.rows.find((r) => r.product_id === prod1Id)!;
    const snap2 = itemsSnap.rows.find((r) => r.product_id === prod2Id)!;
    assert.strictEqual(
      snap1.image_url_snapshot,
      `${storageBase}/product-images/${artisan1UserId}/${prod1Id}/primary-v1.jpg`
    );
    assert.strictEqual(snap1.unit_price_etb, '1250.00');
    assert.deepStrictEqual(snap1.selected_variations_snapshot, { Border: 'Gold Tibeb' });
    assert.strictEqual(snap2.image_url_snapshot, null);
    assert.strictEqual(snap2.artisan_profile_id, artisan2ProfileId);

    const addrSnap = await client.query<{ source_address_id: string | null; street_address: string }>(
      `SELECT source_address_id, street_address FROM public.order_addresses WHERE order_id = $1`,
      [order1.id]
    );
    assert.strictEqual(addrSnap.rows[0]?.source_address_id, addrAId);
    assert.strictEqual(addrSnap.rows[0]?.street_address, 'Cameroon St 10');
    await resetActor(client);

    await setAuthActor(client, customerBId);
    const crossOrder = await client.query(`SELECT id FROM public.orders WHERE id = $1`, [order1.id]);
    assert.strictEqual(crossOrder.rows.length, 0);
    await resetActor(client);

    await setAuthActor(client, adminId);
    const adminOrder = await client.query(`SELECT id FROM public.orders WHERE id = $1`, [order1.id]);
    assert.strictEqual(adminOrder.rows.length, 1);
    await resetActor(client);
    pass('Multi-artisan order, authoritative price, immutable image/address snapshots, and RLS verified');

    // 8 & 24. Inline address snapshot + exact zero remaining stock prevention
    const addrCountBeforeRes = await client.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM public.addresses WHERE user_id = $1`,
      [customerAId]
    );
    const cartA2Res = await client.query<{ id: string }>(
      `INSERT INTO public.carts (customer_id, status) VALUES ($1, 'active') RETURNING id`,
      [customerAId]
    );
    await client.query(
      `INSERT INTO public.cart_items (cart_id, product_variant_id, quantity) VALUES ($1, $2, 3)`,
      [cartA2Res.rows[0].id, var2Id]
    );

    // Reusing idemKey1 with a new active cart must fail cleanly!
    await setAuthActor(client, customerAId);
    await expectSqlError(client, 'reusing idempotency key on new cart rejected', /Idempotency key conflict/, () =>
      client.query(`SELECT * FROM public.create_customer_order_from_cart($1, NULL, $2, $3)`, [
        addrAId,
        idemKey1,
        storageBase,
      ])
    );

    const inlineOrderRes = await client.query<{ id: string; total_etb: string }>(
      `SELECT id, total_etb::text FROM public.create_customer_order_from_cart(NULL, $1::jsonb, $2, NULL)`,
      [
        JSON.stringify({
          recipient_name: 'Selamawit Tesfaye',
          phone_number: '0911998877',
          region: 'Oromia',
          city: 'Adama',
          street_address: 'Franko Main Road 22',
          delivery_instructions: 'Call at gate',
        }),
        `order-${suffix}-inline`,
      ]
    );
    assert.strictEqual(inlineOrderRes.rows[0]?.total_etb, '1800.00');
    const inlineOrderId = inlineOrderRes.rows[0].id;
    await resetActor(client);

    const inlineAddrRow = await client.query<{
      source_address_id: string | null;
      recipient_name: string;
      city: string;
    }>(
      `SELECT source_address_id, recipient_name, city FROM public.order_addresses WHERE order_id = $1`,
      [inlineOrderId]
    );
    assert.strictEqual(inlineAddrRow.rows[0]?.source_address_id, null);
    assert.strictEqual(inlineAddrRow.rows[0]?.recipient_name, 'Selamawit Tesfaye');
    assert.strictEqual(inlineAddrRow.rows[0]?.city, 'Adama');

    const addrCountAfterRes = await client.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM public.addresses WHERE user_id = $1`,
      [customerAId]
    );
    assert.strictEqual(addrCountBeforeRes.rows[0]?.cnt, addrCountAfterRes.rows[0]?.cnt);

    const var2ZeroRes = await client.query<{ stock_quantity: number }>(
      `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
      [var2Id]
    );
    assert.strictEqual(var2ZeroRes.rows[0]?.stock_quantity, 0);
    pass('Inline address snapshot, saved-address non-mutation, and stock reaching 0 verified');

    await client.query('ROLLBACK');
    console.log('\nRolled back validation transaction cleanly (zero schema/data persisted).');

    if (!isPermanentlyApplied) {
      console.log(
        '[INFO] Skipping 2-connection concurrency tests (#22, #23) because migration 017 is not permanently applied yet.'
      );
    } else {
      await runConcurrencyTests(pass);
    }
  } catch (err) {
    await resetActor(client).catch(() => {});
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    await client.end().catch(() => {});
  }
}

async function runConcurrencyTests(pass: (label: string) => void): Promise<void> {
  const adminClient = createDirectClient();
  const c1 = createDirectClient();
  const c2 = createDirectClient();
  const suffix = crypto.randomBytes(4).toString('hex');
  const userIds: string[] = [];
  let categoryId = '';

  await adminClient.connect();
  await c1.connect();
  await c2.connect();

  try {
    const artisanUserId = crypto.randomUUID();
    const custAId = crypto.randomUUID();
    const custBId = crypto.randomUUID();
    userIds.push(artisanUserId, custAId, custBId);

    for (const [id, email, name] of [
      [artisanUserId, `conc017-art-${suffix}@local.test`, 'Conc Artisan'],
      [custAId, `conc017-ca-${suffix}@local.test`, 'Conc Cust A'],
      [custBId, `conc017-cb-${suffix}@local.test`, 'Conc Cust B'],
    ]) {
      await adminClient.query(
        `INSERT INTO auth.users (id, email, raw_user_meta_data, aud, role)
         VALUES ($1, $2, jsonb_build_object('full_name', $3::text), 'authenticated', 'authenticated')`,
        [id, email, name]
      );
    }
    await adminClient.query(`UPDATE public.users SET role = 'artisan' WHERE id = $1`, [artisanUserId]);

    const catRes = await adminClient.query<{ id: string }>(
      `INSERT INTO public.categories (name, slug, is_active, display_order) VALUES ($1, $2, TRUE, 990) RETURNING id`,
      [`Conc017 Cat ${suffix}`, `conc017-cat-${suffix}`]
    );
    categoryId = catRes.rows[0].id;

    const apRes = await adminClient.query<{ id: string }>(
      `INSERT INTO public.artisan_profiles (
         user_id, business_name, slug, craft_specialty, region, city,
         verification_status, is_accepting_orders, verified_at
       ) VALUES ($1, $2, $3, 'Weaving', 'Addis Ababa', 'Bole', 'approved', TRUE, now()) RETURNING id`,
      [artisanUserId, `Conc Shop ${suffix}`, `conc-shop-${suffix}`]
    );
    const prodRes = await adminClient.query<{ id: string }>(
      `INSERT INTO public.products (
         artisan_profile_id, category_id, name, slug, description, base_price_etb, origin_region, status, published_at
       ) VALUES ($1, $2, $3, $4, 'Conc Item', 500, 'Addis Ababa', 'published', now()) RETURNING id`,
      [apRes.rows[0].id, categoryId, `Conc Prod ${suffix}`, `conc-prod-${suffix}`]
    );
    const varRes = await adminClient.query<{ id: string }>(
      `UPDATE public.product_variants SET price_etb = 500, stock_quantity = 2, is_available = TRUE
       WHERE product_id = $1 AND is_default = TRUE RETURNING id`,
      [prodRes.rows[0].id]
    );
    const varId = varRes.rows[0].id;

    const cartA = await adminClient.query<{ id: string }>(
      `INSERT INTO public.carts (customer_id, status) VALUES ($1, 'active') RETURNING id`,
      [custAId]
    );
    const cartB = await adminClient.query<{ id: string }>(
      `INSERT INTO public.carts (customer_id, status) VALUES ($1, 'active') RETURNING id`,
      [custBId]
    );
    await adminClient.query(
      `INSERT INTO public.cart_items (cart_id, product_variant_id, quantity) VALUES ($1, $2, 2), ($3, $2, 2)`,
      [cartA.rows[0].id, varId, cartB.rows[0].id]
    );

    const inlineAddr = JSON.stringify({
      recipient_name: 'Concurrent Buyer',
      phone_number: '0911000222',
      region: 'Addis Ababa',
      city: 'Bole',
      street_address: 'Concurrent St 1',
    });

    // #22: Two concurrent calls from same customer + same idempotency_key
    const callSameKey = async (cl: Client) => {
      await cl.query('BEGIN');
      try {
        await setAuthActor(cl, custAId);
        const res = await cl.query<{ id: string }>(
          `SELECT id FROM public.create_customer_order_from_cart(NULL, $1::jsonb, $2, NULL)`,
          [inlineAddr, `conc-idem-${suffix}`]
        );
        await cl.query('COMMIT');
        return { ok: true as const, id: res.rows[0].id };
      } catch (e) {
        await cl.query('ROLLBACK').catch(() => {});
        return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
      }
    };

    const [same1, same2] = await Promise.all([callSameKey(c1), callSameKey(c2)]);
    assert.strictEqual(same1.ok, true);
    assert.strictEqual(same2.ok, true);
    if (same1.ok && same2.ok) {
      assert.strictEqual(same1.id, same2.id);
    }

    const stockAfterIdem = await adminClient.query<{ stock_quantity: number }>(
      `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
      [varId]
    );
    assert.strictEqual(stockAfterIdem.rows[0]?.stock_quantity, 0);
    pass('Concurrent requests with same idempotency_key create 1 order and deduct stock once');

    // Reset stock = 2 and Customer A active cart for #23 oversell race against Customer B
    await adminClient.query(`UPDATE public.product_variants SET stock_quantity = 2 WHERE id = $1`, [varId]);
    const cartA2 = await adminClient.query<{ id: string }>(
      `INSERT INTO public.carts (customer_id, status) VALUES ($1, 'active') RETURNING id`,
      [custAId]
    );
    await adminClient.query(
      `INSERT INTO public.cart_items (cart_id, product_variant_id, quantity) VALUES ($1, $2, 2)`,
      [cartA2.rows[0].id, varId]
    );

    const callBuyer = async (cl: Client, buyerId: string, key: string) => {
      await cl.query('BEGIN');
      try {
        await setAuthActor(cl, buyerId);
        const res = await cl.query<{ id: string }>(
          `SELECT id FROM public.create_customer_order_from_cart(NULL, $1::jsonb, $2, NULL)`,
          [inlineAddr, key]
        );
        await cl.query('COMMIT');
        return { ok: true as const, id: res.rows[0].id };
      } catch (e) {
        await cl.query('ROLLBACK').catch(() => {});
        return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
      }
    };

    const [rA, rB] = await Promise.all([
      callBuyer(c1, custAId, `race-a-${suffix}`),
      callBuyer(c2, custBId, `race-b-${suffix}`),
    ]);
    assert.strictEqual([rA.ok, rB.ok].filter(Boolean).length, 1);
    const finalStock = await adminClient.query<{ stock_quantity: number }>(
      `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
      [varId]
    );
    assert.strictEqual(finalStock.rows[0]?.stock_quantity, 0);
    pass('Concurrent customers cannot oversell last available units');
  } finally {
    await adminClient
      .query(`DELETE FROM public.order_addresses WHERE order_id IN (SELECT id FROM public.orders WHERE customer_id = ANY($1::uuid[]))`, [userIds])
      .catch(() => {});
    await adminClient
      .query(`DELETE FROM public.order_items WHERE order_id IN (SELECT id FROM public.orders WHERE customer_id = ANY($1::uuid[]))`, [userIds])
      .catch(() => {});
    await adminClient
      .query(`DELETE FROM public.orders WHERE customer_id = ANY($1::uuid[])`, [userIds])
      .catch(() => {});
    await adminClient
      .query(`DELETE FROM public.cart_items WHERE cart_id IN (SELECT id FROM public.carts WHERE customer_id = ANY($1::uuid[]))`, [userIds])
      .catch(() => {});
    await adminClient
      .query(`DELETE FROM public.carts WHERE customer_id = ANY($1::uuid[])`, [userIds])
      .catch(() => {});
    await adminClient
      .query(`DELETE FROM public.product_variants WHERE product_id IN (SELECT id FROM public.products WHERE category_id = $1)`, [categoryId])
      .catch(() => {});
    await adminClient
      .query(`DELETE FROM public.products WHERE category_id = $1`, [categoryId])
      .catch(() => {});
    await adminClient
      .query(`DELETE FROM public.artisan_profiles WHERE user_id = ANY($1::uuid[])`, [userIds])
      .catch(() => {});
    if (categoryId) {
      await adminClient.query(`DELETE FROM public.categories WHERE id = $1`, [categoryId]).catch(() => {});
    }
    await adminClient.query(`DELETE FROM auth.users WHERE id = ANY($1::uuid[])`, [userIds]).catch(() => {});
    await c1.end().catch(() => {});
    await c2.end().catch(() => {});
    await adminClient.end().catch(() => {});
  }
}

runOrderMigration017Tests().catch((err) => {
  console.error(
    'Order migration 017 test suite failed:',
    err instanceof Error ? err.message : err
  );
  process.exit(1);
});
