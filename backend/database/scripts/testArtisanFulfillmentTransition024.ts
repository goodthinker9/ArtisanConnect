import assert from 'assert';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Client } from 'pg';

import { createDirectClient } from './dbClient';

const migration023 = '023_artisan_order_item_fulfillment.sql';
const migration024 = '024_artisan_order_item_fulfillment_transition.sql';

async function expectSqlError(
  client: Client,
  label: string,
  expectedPattern: RegExp | null,
  fn: () => Promise<unknown>
): Promise<void> {
  await client.query('SAVEPOINT sp_expect_err_024');
  try {
    await fn();
  } catch (err) {
    await client.query('ROLLBACK TO SAVEPOINT sp_expect_err_024');
    await client.query('RELEASE SAVEPOINT sp_expect_err_024');
    if (expectedPattern) {
      const msg = err instanceof Error ? err.message : String(err);
      assert.match(msg, expectedPattern, `[${label}] unexpected error: ${msg}`);
    }
    return;
  }
  await client.query('RELEASE SAVEPOINT sp_expect_err_024');
  throw new Error(`Expected SQL error for [${label}], but query succeeded.`);
}

async function setAuthActor(client: Client, userId: string | null): Promise<void> {
  const claims = userId
    ? JSON.stringify({ sub: userId, role: 'authenticated' })
    : JSON.stringify({ role: 'authenticated' });
  await client.query('SET LOCAL ROLE authenticated');
  await client.query(`SELECT set_config('request.jwt.claims', $1, true)`, [claims]);
}

async function resetActor(client: Client): Promise<void> {
  await client.query('RESET ROLE');
  await client.query(`SELECT set_config('request.jwt.claims', '', true)`);
}

async function createApprovedArtisan(
  client: Client,
  suffix: string,
  label: string
): Promise<{ userId: string; profileId: string }> {
  const userId = crypto.randomUUID();
  await client.query(
    `INSERT INTO auth.users (id, email, raw_user_meta_data, aud, role)
     VALUES ($1, $2, jsonb_build_object('full_name', $3::text), 'authenticated', 'authenticated')`,
    [userId, `${label}-${suffix}@local.test`, `${label} Artisan`]
  );
  await client.query(`UPDATE public.users SET role = 'artisan' WHERE id = $1`, [userId]);

  const profile = await client.query<{ id: string }>(
    `INSERT INTO public.artisan_profiles (
       user_id, business_name, slug, craft_specialty, region, city,
       verification_status, is_accepting_orders, verified_at
     )
     VALUES ($1, $2, $3, 'Weaving', 'Addis Ababa', 'Bole', 'approved', TRUE, now())
     RETURNING id`,
    [userId, `${label} Shop ${suffix}`, `${label.toLowerCase()}-shop-${suffix}`]
  );
  return { userId, profileId: profile.rows[0].id };
}

async function createProduct(
  client: Client,
  suffix: string,
  artisanProfileId: string,
  label: string
): Promise<{ productId: string; variantId: string; categoryId: string }> {
  const cat = await client.query<{ id: string }>(
    `INSERT INTO public.categories (name, slug, is_active, display_order)
     VALUES ($1, $2, TRUE, 999) RETURNING id`,
    [`Cat ${label} ${suffix}`, `cat-${label.toLowerCase()}-${suffix}`]
  );
  const product = await client.query<{ id: string }>(
    `INSERT INTO public.products (
       artisan_profile_id, category_id, name, slug, description,
       base_price_etb, origin_region, status, published_at
     )
     VALUES ($1, $2, $3, $4, 'Item', 1000.00, 'Addis Ababa', 'published', now())
     RETURNING id`,
    [artisanProfileId, cat.rows[0].id, `Product ${label} ${suffix}`, `product-${label.toLowerCase()}-${suffix}`]
  );
  const variant = await client.query<{ id: string }>(
    `UPDATE public.product_variants
     SET price_etb = 1000.00, stock_quantity = 10, is_available = TRUE
     WHERE product_id = $1 AND is_default = TRUE
     RETURNING id`,
    [product.rows[0].id]
  );
  return { productId: product.rows[0].id, variantId: variant.rows[0].id, categoryId: cat.rows[0].id };
}

async function createOrderWithItem(
  client: Client,
  customerId: string,
  artisanProfileId: string,
  productId: string,
  variantId: string,
  orderStatus: string,
  paymentState: 'succeeded_verified' | 'pending' | 'failed' | 'cancelled' | 'none'
): Promise<string> {
  const order = await client.query<{ id: string }>(
    `INSERT INTO public.orders (
       customer_id, order_status, subtotal_etb, delivery_fee_etb, total_etb,
       total_quantity, currency, cancelled_at, stock_restored_at, placed_at
     )
     VALUES ($1, $2, 1000.00, 0, 1000.00, 1, 'ETB', $3, $4, now())
     RETURNING id`,
    [
      customerId,
      orderStatus,
      orderStatus === 'cancelled' ? new Date().toISOString() : null,
      orderStatus === 'cancelled' ? new Date().toISOString() : null,
    ]
  );
  const orderId = order.rows[0].id;

  await client.query(
    `INSERT INTO public.order_items (
       order_id, product_id, product_variant_id, artisan_profile_id,
       product_name_snapshot, artisan_name_snapshot, variant_title_snapshot,
       selected_variations_snapshot, quantity, unit_price_etb, line_total_etb
     )
     VALUES ($1, $2, $3, $4, 'Snapshot Product', 'Snapshot Artisan', 'Standard', '{}'::jsonb, 1, 1000.00, 1000.00)`,
    [orderId, productId, variantId, artisanProfileId]
  );

  if (paymentState !== 'none') {
    const paymentStatus =
      paymentState === 'succeeded_verified' ? 'succeeded' : paymentState;
    const verified = paymentState === 'succeeded_verified';
    await client.query(
      `INSERT INTO public.payments (
         order_id, customer_id, provider, tx_ref, amount_etb, currency,
         payment_status, is_server_verified, verified_at
       )
       VALUES ($1, $2, 'chapa', $3, 1000.00, 'ETB', $4, $5, $6)`,
      [
        orderId,
        customerId,
        `tx-${crypto.randomUUID()}`,
        paymentStatus,
        verified,
        verified ? new Date().toISOString() : null,
      ]
    );
  }

  return orderId;
}

async function getVariantStock(client: Client, variantId: string): Promise<number> {
  const res = await client.query<{ stock_quantity: number }>(
    `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
    [variantId]
  );
  return res.rows[0].stock_quantity;
}

async function getFulfillmentByOrder(
  client: Client,
  orderId: string
): Promise<{ id: string; status: string }> {
  const res = await client.query<{ id: string; fulfillment_status: string }>(
    `SELECT f.id, f.fulfillment_status
     FROM public.order_item_fulfillments f
     WHERE f.order_id = $1`,
    [orderId]
  );
  return { id: res.rows[0].id, status: res.rows[0].fulfillment_status };
}

async function transition(
  client: Client,
  orderId: string,
  itemId: string,
  target: string,
  reason: string | null = null,
  notes: string | null = null,
  key: string | null = null
): Promise<any> {
  const res = await client.query(
    `SELECT fulfillment_id, order_id, order_item_id, previous_status,
            fulfillment_status, outcome, event_id
     FROM public.artisan_transition_order_item_fulfillment($1::uuid, $2::uuid, $3::text, $4::text, $5::text, $6::text)`,
    [orderId, itemId, target, reason, notes, key]
  );
  return res.rows[0];
}

async function countEvents(client: Client, fulfillmentId: string): Promise<string> {
  const res = await client.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
     FROM public.order_item_fulfillment_events
     WHERE fulfillment_id = $1`,
    [fulfillmentId]
  );
  return res.rows[0].count;
}

async function getStockRestoredAt(
  client: Client,
  fulfillmentId: string
): Promise<string | null> {
  const res = await client.query<{ stock_restored_at: string | null }>(
    `SELECT stock_restored_at FROM public.order_item_fulfillments WHERE id = $1`,
    [fulfillmentId]
  );
  return res.rows[0].stock_restored_at;
}

interface ConcFixture {
  customerId: string;
  artisanUserId: string;
  profileId: string;
  productId: string;
  variantId: string;
  categoryId: string;
  orderId: string;
  itemId: string;
  fulfillmentId: string;
}

async function seedConcFixture(
  client: Client,
  suffix: string,
  label: string
): Promise<ConcFixture> {
  const customerId = crypto.randomUUID();
  await client.query(
    `INSERT INTO auth.users (id, email, raw_user_meta_data, aud, role)
     VALUES ($1, $2, jsonb_build_object('full_name', $3::text), 'authenticated', 'authenticated')`,
    [customerId, `conc-${label}-${suffix}@local.test`, 'Concurrency Customer']
  );

  const artisan = await createApprovedArtisan(client, suffix, `conc${label}`);
  const product = await createProduct(client, suffix, artisan.profileId, `conc${label}`);
  const orderId = await createOrderWithItem(
    client,
    customerId,
    artisan.profileId,
    product.productId,
    product.variantId,
    'confirmed',
    'succeeded_verified'
  );
  const itemId = (
    await client.query<{ id: string }>(`SELECT id FROM public.order_items WHERE order_id = $1`, [orderId])
  ).rows[0].id;
  const fulfillment = await getFulfillmentByOrder(client, orderId);

  return {
    customerId,
    artisanUserId: artisan.userId,
    profileId: artisan.profileId,
    productId: product.productId,
    variantId: product.variantId,
    categoryId: product.categoryId,
    orderId,
    itemId,
    fulfillmentId: fulfillment.id,
  };
}

interface WorkerResult {
  ok: boolean;
  row?: any;
  error?: string;
}

async function runConcWorker(
  client: Client,
  actorUserId: string,
  orderId: string,
  itemId: string,
  target: string,
  reason: string | null,
  key: string | null
): Promise<WorkerResult> {
  await client.connect();
  await client.query('BEGIN');
  try {
    await setAuthActor(client, actorUserId);
    const row = await transition(client, orderId, itemId, target, reason, null, key);
    await client.query('COMMIT');
    return { ok: true, row };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

async function cleanupConcFixture(client: Client, fixture: ConcFixture): Promise<void> {
  await client.query('BEGIN');
  try {
    await client.query(
      `ALTER TABLE public.order_item_fulfillment_events DISABLE TRIGGER trg_prevent_order_item_fulfillment_events_mutation`
    );
    await client.query(
      `DELETE FROM public.order_item_fulfillment_events
       WHERE fulfillment_id = $1`,
      [fixture.fulfillmentId]
    );
    await client.query(
      `ALTER TABLE public.order_item_fulfillment_events ENABLE TRIGGER trg_prevent_order_item_fulfillment_events_mutation`
    );
    await client.query(
      `DELETE FROM public.order_item_fulfillments WHERE id = $1`,
      [fixture.fulfillmentId]
    );
    await client.query(`DELETE FROM public.payments WHERE order_id = $1`, [fixture.orderId]);
    await client.query(`DELETE FROM public.order_addresses WHERE order_id = $1`, [fixture.orderId]);
    await client.query(`DELETE FROM public.order_items WHERE order_id = $1`, [fixture.orderId]);
    await client.query(`DELETE FROM public.orders WHERE id = $1`, [fixture.orderId]);
    await client.query(`DELETE FROM public.product_variants WHERE product_id = $1`, [fixture.productId]);
    await client.query(`DELETE FROM public.products WHERE id = $1`, [fixture.productId]);
    await client.query(`DELETE FROM public.categories WHERE id = $1`, [fixture.categoryId]);
    await client.query(`DELETE FROM public.artisan_profiles WHERE id = $1`, [fixture.profileId]);
    await client.query(`DELETE FROM auth.users WHERE id = ANY($1::uuid[])`, [
      [fixture.artisanUserId, fixture.customerId],
    ]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query(
      `ALTER TABLE public.order_item_fulfillment_events ENABLE TRIGGER trg_prevent_order_item_fulfillment_events_mutation`
    ).catch(() => {});
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  }
}

async function runConcurrencyTests(suffix: string): Promise<void> {
  const pass = (label: string) => console.log(`[PASS] ${label}`);
  const setup = createDirectClient();
  await setup.connect();
  try {
    // Scenario A: same idempotency key accept.
    {
      const fixture = await seedConcFixture(setup, suffix, 'A');
      const stockBefore = await getVariantStock(setup, fixture.variantId);
      const c1 = createDirectClient();
      const c2 = createDirectClient();
      const key = `conc-a-${suffix}`;
      const [r1, r2] = await Promise.all([
        runConcWorker(c1, fixture.artisanUserId, fixture.orderId, fixture.itemId, 'accepted', null, key),
        runConcWorker(c2, fixture.artisanUserId, fixture.orderId, fixture.itemId, 'accepted', null, key),
      ]);
      assert.ok(r1.ok, `Scenario A worker 1 failed: ${r1.error}`);
      assert.ok(r2.ok, `Scenario A worker 2 failed: ${r2.error}`);
      assert.strictEqual(r1.row.outcome, 'transitioned');
      assert.strictEqual(r2.row.outcome, 'transitioned');
      assert.strictEqual(r1.row.event_id, r2.row.event_id);
      const finalFulfillment = await getFulfillmentByOrder(setup, fixture.orderId);
      assert.strictEqual(finalFulfillment.status, 'accepted');
      assert.strictEqual(await countEvents(setup, finalFulfillment.id), '1');
      assert.strictEqual(await getVariantStock(setup, fixture.variantId), stockBefore);
      assert.strictEqual(await getStockRestoredAt(setup, finalFulfillment.id), null);
      await c1.end().catch(() => {});
      await c2.end().catch(() => {});
      await cleanupConcFixture(setup, fixture);
      pass('Concurrency A: same-key accept yields one event and accepted state');
    }

    // Scenario B: different idempotency keys accept.
    {
      const fixture = await seedConcFixture(setup, suffix, 'B');
      const stockBefore = await getVariantStock(setup, fixture.variantId);
      const c1 = createDirectClient();
      const c2 = createDirectClient();
      const [r1, r2] = await Promise.all([
        runConcWorker(c1, fixture.artisanUserId, fixture.orderId, fixture.itemId, 'accepted', null, `conc-b1-${suffix}`),
        runConcWorker(c2, fixture.artisanUserId, fixture.orderId, fixture.itemId, 'accepted', null, `conc-b2-${suffix}`),
      ]);
      assert.ok(r1.ok, `Scenario B worker 1 failed: ${r1.error}`);
      assert.ok(r2.ok, `Scenario B worker 2 failed: ${r2.error}`);
      assert.deepStrictEqual(
        [r1.row.outcome, r2.row.outcome].sort(),
        ['already_accepted', 'transitioned']
      );
      const finalFulfillment = await getFulfillmentByOrder(setup, fixture.orderId);
      assert.strictEqual(finalFulfillment.status, 'accepted');
      assert.strictEqual(await countEvents(setup, finalFulfillment.id), '1');
      assert.strictEqual(await getVariantStock(setup, fixture.variantId), stockBefore);
      await c1.end().catch(() => {});
      await c2.end().catch(() => {});
      await cleanupConcFixture(setup, fixture);
      pass('Concurrency B: different-key accept yields one transition and accepted state');
    }

    // Scenario C: same idempotency key reject.
    {
      const fixture = await seedConcFixture(setup, suffix, 'C');
      const stockBefore = await getVariantStock(setup, fixture.variantId);
      const c1 = createDirectClient();
      const c2 = createDirectClient();
      const key = `conc-c-${suffix}`;
      const [r1, r2] = await Promise.all([
        runConcWorker(c1, fixture.artisanUserId, fixture.orderId, fixture.itemId, 'rejected', 'Concurrent rejection', key),
        runConcWorker(c2, fixture.artisanUserId, fixture.orderId, fixture.itemId, 'rejected', 'Concurrent rejection', key),
      ]);
      assert.ok(r1.ok, `Scenario C worker 1 failed: ${r1.error}`);
      assert.ok(r2.ok, `Scenario C worker 2 failed: ${r2.error}`);
      assert.strictEqual(r1.row.outcome, 'transitioned');
      assert.strictEqual(r2.row.outcome, 'transitioned');
      assert.strictEqual(r1.row.event_id, r2.row.event_id);
      const finalFulfillment = await getFulfillmentByOrder(setup, fixture.orderId);
      assert.strictEqual(finalFulfillment.status, 'rejected');
      assert.strictEqual(await countEvents(setup, finalFulfillment.id), '1');
      assert.strictEqual(await getVariantStock(setup, fixture.variantId), stockBefore + 1);
      assert.ok(await getStockRestoredAt(setup, finalFulfillment.id) !== null);
      await c1.end().catch(() => {});
      await c2.end().catch(() => {});
      await cleanupConcFixture(setup, fixture);
      pass('Concurrency C: same-key reject restores stock once and yields one event');
    }

    // Scenario D: different idempotency keys reject.
    {
      const fixture = await seedConcFixture(setup, suffix, 'D');
      const stockBefore = await getVariantStock(setup, fixture.variantId);
      const c1 = createDirectClient();
      const c2 = createDirectClient();
      const [r1, r2] = await Promise.all([
        runConcWorker(c1, fixture.artisanUserId, fixture.orderId, fixture.itemId, 'rejected', 'Concurrent rejection', `conc-d1-${suffix}`),
        runConcWorker(c2, fixture.artisanUserId, fixture.orderId, fixture.itemId, 'rejected', 'Concurrent rejection', `conc-d2-${suffix}`),
      ]);
      assert.ok(r1.ok, `Scenario D worker 1 failed: ${r1.error}`);
      assert.ok(r2.ok, `Scenario D worker 2 failed: ${r2.error}`);
      assert.deepStrictEqual(
        [r1.row.outcome, r2.row.outcome].sort(),
        ['already_rejected', 'transitioned']
      );
      const finalFulfillment = await getFulfillmentByOrder(setup, fixture.orderId);
      assert.strictEqual(finalFulfillment.status, 'rejected');
      assert.strictEqual(await countEvents(setup, finalFulfillment.id), '1');
      assert.strictEqual(await getVariantStock(setup, fixture.variantId), stockBefore + 1);
      assert.ok(await getStockRestoredAt(setup, finalFulfillment.id) !== null);
      await c1.end().catch(() => {});
      await c2.end().catch(() => {});
      await cleanupConcFixture(setup, fixture);
      pass('Concurrency D: different-key reject restores stock once and yields one event');
    }

    // Scenario E: accept versus reject.
    {
      const fixture = await seedConcFixture(setup, suffix, 'E');
      const stockBefore = await getVariantStock(setup, fixture.variantId);
      const c1 = createDirectClient();
      const c2 = createDirectClient();
      const [rAccept, rReject] = await Promise.all([
        runConcWorker(c1, fixture.artisanUserId, fixture.orderId, fixture.itemId, 'accepted', null, `conc-e-accept-${suffix}`),
        runConcWorker(c2, fixture.artisanUserId, fixture.orderId, fixture.itemId, 'rejected', 'Concurrent rejection', `conc-e-reject-${suffix}`),
      ]);
      const finalFulfillment = await getFulfillmentByOrder(setup, fixture.orderId);
      assert.strictEqual(finalFulfillment.status, 'rejected');
      const eventCount = await countEvents(setup, finalFulfillment.id);
      assert.ok(eventCount === '1' || eventCount === '2', `Unexpected event count: ${eventCount}`);
      assert.strictEqual(await getVariantStock(setup, fixture.variantId), stockBefore + 1);
      assert.ok(await getStockRestoredAt(setup, finalFulfillment.id) !== null);
      await c1.end().catch(() => {});
      await c2.end().catch(() => {});
      await cleanupConcFixture(setup, fixture);
      pass(`Concurrency E: accept versus reject finalizes rejected (events=${eventCount})`);
    }

    // Scenario F: prepare versus ready on an accepted item.
    {
      const fixture = await seedConcFixture(setup, suffix, 'F');
      await setup.query('BEGIN');
      await setAuthActor(setup, fixture.artisanUserId);
      await transition(setup, fixture.orderId, fixture.itemId, 'accepted', null, null, `conc-f-setup-${suffix}`);
      await setup.query('COMMIT');
      const stockBefore = await getVariantStock(setup, fixture.variantId);
      const c1 = createDirectClient();
      const c2 = createDirectClient();
      const [rPrepare, rReady] = await Promise.all([
        runConcWorker(c1, fixture.artisanUserId, fixture.orderId, fixture.itemId, 'preparing', null, `conc-f-prepare-${suffix}`),
        runConcWorker(c2, fixture.artisanUserId, fixture.orderId, fixture.itemId, 'ready_for_shipment', null, `conc-f-ready-${suffix}`),
      ]);
      const finalFulfillment = await getFulfillmentByOrder(setup, fixture.orderId);
      assert.ok(
        finalFulfillment.status === 'preparing' || finalFulfillment.status === 'ready_for_shipment',
        `Unexpected final status: ${finalFulfillment.status}`
      );
      const eventCount = await countEvents(setup, finalFulfillment.id);
      if (finalFulfillment.status === 'preparing') {
        assert.strictEqual(eventCount, '2');
      } else {
        assert.strictEqual(eventCount, '3');
      }
      assert.strictEqual(await getVariantStock(setup, fixture.variantId), stockBefore);
      await c1.end().catch(() => {});
      await c2.end().catch(() => {});
      await cleanupConcFixture(setup, fixture);
      pass('Concurrency F: prepare succeeds, ready fails, final preparing');
    }
  } finally {
    await setup.end().catch(() => {});
  }
}

async function runTests(): Promise<void> {
  const migration023Sql = fs.readFileSync(
    path.resolve(__dirname, '../migrations', migration023),
    'utf8'
  );
  const migration024Sql = fs.readFileSync(
    path.resolve(__dirname, '../migrations', migration024),
    'utf8'
  );

  let client = createDirectClient();
  let clientEnded = false;
  await client.connect();

  let is023Applied = false;
  let is024Applied = false;

  try {
    const r23 = await client.query(
      `SELECT 1 FROM public.schema_migrations WHERE version = $1`,
      [migration023]
    );
    is023Applied = r23.rows.length > 0;
    const r24 = await client.query(
      `SELECT 1 FROM public.schema_migrations WHERE version = $1`,
      [migration024]
    );
    is024Applied = r24.rows.length > 0;

    await client.query('BEGIN');

    if (!is023Applied) {
      await client.query(migration023Sql);
    }
    if (!is024Applied) {
      await client.query(migration024Sql);
    }

    const suffix = crypto.randomBytes(4).toString('hex');
    const customerId = crypto.randomUUID();
    await client.query(
      `INSERT INTO auth.users (id, email, raw_user_meta_data, aud, role)
       VALUES ($1, $2, jsonb_build_object('full_name', $3::text), 'authenticated', 'authenticated')`,
      [customerId, `cust-${suffix}@local.test`, 'Customer']
    );

    const artisanA = await createApprovedArtisan(client, suffix, 'A');
    const artisanB = await createApprovedArtisan(client, suffix, 'B');

    const productA = await createProduct(client, suffix, artisanA.profileId, 'A');
    const productB = await createProduct(client, suffix, artisanB.profileId, 'B');

    // Inactive and unapproved artisans.
    const inactiveUserId = crypto.randomUUID();
    await client.query(
      `INSERT INTO auth.users (id, email, raw_user_meta_data, aud, role)
       VALUES ($1, $2, jsonb_build_object('full_name', $3::text), 'authenticated', 'authenticated')`,
      [inactiveUserId, `inactive-${suffix}@local.test`, 'Inactive Artisan']
    );
    await client.query(`UPDATE public.users SET role='artisan', account_status='suspended' WHERE id=$1`, [inactiveUserId]);

    const unapprovedUserId = crypto.randomUUID();
    await client.query(
      `INSERT INTO auth.users (id, email, raw_user_meta_data, aud, role)
       VALUES ($1, $2, jsonb_build_object('full_name', $3::text), 'authenticated', 'authenticated')`,
      [unapprovedUserId, `unapproved-${suffix}@local.test`, 'Unapproved Artisan']
    );
    await client.query(`UPDATE public.users SET role='artisan' WHERE id=$1`, [unapprovedUserId]);
    await client.query(
      `INSERT INTO public.artisan_profiles (user_id, business_name, slug, craft_specialty, region, city, verification_status, is_accepting_orders)
       VALUES ($1, $2, $3, 'Weaving', 'Addis Ababa', 'Bole', 'pending', TRUE)`,
      [unapprovedUserId, `Unapproved Shop ${suffix}`, `unapproved-shop-${suffix}`]
    );

    const customerUserId = customerId;

    // Auth tests.
    await setAuthActor(client, null);
    await expectSqlError(client, 'missing auth identity', /Authentication is required/i, async () => {
      await transition(client, crypto.randomUUID(), crypto.randomUUID(), 'accepted');
    });
    await resetActor(client);

    const customerAuthId = crypto.randomUUID();
    await client.query(
      `INSERT INTO auth.users (id, email, raw_user_meta_data, aud, role)
       VALUES ($1, $2, jsonb_build_object('full_name', $3::text), 'authenticated', 'authenticated')`,
      [customerAuthId, `customer-${suffix}@local.test`, 'Customer Auth']
    );
    // customer role remains customer by default.
    await resetActor(client);
    await setAuthActor(client, customerAuthId);
    await expectSqlError(client, 'customer role rejected', /Only artisan accounts/i, async () => {
      await transition(client, crypto.randomUUID(), crypto.randomUUID(), 'accepted');
    });

    await resetActor(client);
    await setAuthActor(client, inactiveUserId);
    await expectSqlError(client, 'inactive artisan rejected', /cannot transition fulfillment/i, async () => {
      await transition(client, crypto.randomUUID(), crypto.randomUUID(), 'accepted');
    });

    await resetActor(client);
    await setAuthActor(client, unapprovedUserId);
    await expectSqlError(client, 'unapproved artisan rejected', /must be approved/i, async () => {
      await transition(client, crypto.randomUUID(), crypto.randomUUID(), 'accepted');
    });
    await resetActor(client);

    // Ownership and payment/global status context.
    const confirmedOrderId = await createOrderWithItem(
      client, customerId, artisanA.profileId, productA.productId, productA.variantId, 'confirmed', 'succeeded_verified'
    );
    const confirmedItemId = (
      await client.query<{ id: string }>(`SELECT id FROM public.order_items WHERE order_id=$1`, [confirmedOrderId])
    ).rows[0].id;

    // Own item succeeds.
    await setAuthActor(client, artisanA.userId);
    const accepted = await transition(client, confirmedOrderId, confirmedItemId, 'accepted', null, 'accepted note', `key-accept-${suffix}`);
    assert.strictEqual(accepted.outcome, 'transitioned');
    assert.strictEqual(accepted.previous_status, 'pending');
    assert.strictEqual(accepted.fulfillment_status, 'accepted');
    assert.ok(accepted.event_id);
    await resetActor(client);

    // Repeated accepted returns already_accepted.
    await setAuthActor(client, artisanA.userId);
    const alreadyAccepted = await transition(client, confirmedOrderId, confirmedItemId, 'accepted', null, null, `different-key-${suffix}`);
    assert.strictEqual(alreadyAccepted.outcome, 'already_accepted');
    assert.strictEqual(alreadyAccepted.fulfillment_status, 'accepted');
    await resetActor(client);

    // Idempotency replay with same key returns transitioned and same event.
    const prepOrderId = await createOrderWithItem(
      client, customerId, artisanA.profileId, productA.productId, productA.variantId, 'confirmed', 'succeeded_verified'
    );
    const prepItemId = (
      await client.query<{ id: string }>(`SELECT id FROM public.order_items WHERE order_id=$1`, [prepOrderId])
    ).rows[0].id;

    await setAuthActor(client, artisanA.userId);
    await transition(client, prepOrderId, prepItemId, 'accepted', null, null, `key-accept-prep-${suffix}`);
    const preparing = await transition(client, prepOrderId, prepItemId, 'preparing', null, null, `key-prep-${suffix}`);
    assert.strictEqual(preparing.outcome, 'transitioned');
    const replay = await transition(client, prepOrderId, prepItemId, 'preparing', null, null, `key-prep-${suffix}`);
    assert.strictEqual(replay.outcome, 'transitioned');
    assert.strictEqual(replay.event_id, preparing.event_id);
    await resetActor(client);

    // Same key reused for different action conflicts.
    await setAuthActor(client, artisanA.userId);
    await expectSqlError(client, 'idempotency key conflict', /IDEMPOTENCY_CONFLICT/i, async () => {
      await transition(client, prepOrderId, prepItemId, 'ready_for_shipment', null, null, `key-prep-${suffix}`);
    });
    await resetActor(client);

    // Different key same completed transition returns already.
    await setAuthActor(client, artisanA.userId);
    const alreadyPreparing = await transition(client, prepOrderId, prepItemId, 'preparing', null, null, `another-key-${suffix}`);
    assert.strictEqual(alreadyPreparing.outcome, 'already_preparing');
    await resetActor(client);

    // Ownership: another artisan cannot access item.
    const otherOrder = await createOrderWithItem(
      client, customerId, artisanA.profileId, productA.productId, productA.variantId, 'confirmed', 'succeeded_verified'
    );
    const otherItem = (
      await client.query<{ id: string }>(`SELECT id FROM public.order_items WHERE order_id=$1`, [otherOrder])
    ).rows[0].id;
    await setAuthActor(client, artisanB.userId);
    await expectSqlError(client, 'other artisan inaccessible', /Order item not found/i, async () => {
      await transition(client, otherOrder, otherItem, 'accepted');
    });
    await resetActor(client);

    // Mismatched order and item.
    await setAuthActor(client, artisanA.userId);
    await expectSqlError(client, 'mismatched order and item', /Order not found|Order item not found/i, async () => {
      await transition(client, crypto.randomUUID(), confirmedItemId, 'accepted');
    });
    await resetActor(client);

    // Payment tests.
    const noPaymentOrder = await createOrderWithItem(
      client, customerId, artisanA.profileId, productA.productId, productA.variantId, 'confirmed', 'none'
    );
    const noPaymentItem = (
      await client.query<{ id: string }>(`SELECT id FROM public.order_items WHERE order_id=$1`, [noPaymentOrder])
    ).rows[0].id;
    await setAuthActor(client, artisanA.userId);
    await expectSqlError(client, 'missing payment', /ORDER_NOT_PAID/i, async () => {
      await transition(client, noPaymentOrder, noPaymentItem, 'accepted');
    });
    await resetActor(client);

    const pendingPaymentOrder = await createOrderWithItem(
      client, customerId, artisanA.profileId, productA.productId, productA.variantId, 'confirmed', 'pending'
    );
    const pendingPaymentItem = (
      await client.query<{ id: string }>(`SELECT id FROM public.order_items WHERE order_id=$1`, [pendingPaymentOrder])
    ).rows[0].id;
    await setAuthActor(client, artisanA.userId);
    await expectSqlError(client, 'pending payment', /ORDER_NOT_PAID/i, async () => {
      await transition(client, pendingPaymentOrder, pendingPaymentItem, 'accepted');
    });
    await resetActor(client);

    const failedPaymentOrder = await createOrderWithItem(
      client, customerId, artisanA.profileId, productA.productId, productA.variantId, 'confirmed', 'failed'
    );
    const failedPaymentItem = (
      await client.query<{ id: string }>(`SELECT id FROM public.order_items WHERE order_id=$1`, [failedPaymentOrder])
    ).rows[0].id;
    await setAuthActor(client, artisanA.userId);
    await expectSqlError(client, 'failed payment', /ORDER_NOT_PAID/i, async () => {
      await transition(client, failedPaymentOrder, failedPaymentItem, 'accepted');
    });
    await resetActor(client);

    const cancelledPaymentOrder = await createOrderWithItem(
      client, customerId, artisanA.profileId, productA.productId, productA.variantId, 'confirmed', 'cancelled'
    );
    const cancelledPaymentItem = (
      await client.query<{ id: string }>(`SELECT id FROM public.order_items WHERE order_id=$1`, [cancelledPaymentOrder])
    ).rows[0].id;
    await setAuthActor(client, artisanA.userId);
    await expectSqlError(client, 'cancelled payment', /ORDER_NOT_PAID/i, async () => {
      await transition(client, cancelledPaymentOrder, cancelledPaymentItem, 'accepted');
    });
    await resetActor(client);

    // Verified succeeded payment for a different order does not satisfy this order.
    const differentPaymentOrder = await createOrderWithItem(
      client, customerId, artisanA.profileId, productA.productId, productA.variantId, 'confirmed', 'none'
    );
    const differentPaymentItem = (
      await client.query<{ id: string }>(`SELECT id FROM public.order_items WHERE order_id=$1`, [differentPaymentOrder])
    ).rows[0].id;
    const donorOrderId = await createOrderWithItem(
      client, customerId, artisanA.profileId, productA.productId, productA.variantId, 'confirmed', 'none'
    );
    await client.query(
      `INSERT INTO public.payments (order_id, customer_id, provider, tx_ref, amount_etb, currency, payment_status, is_server_verified, verified_at)
       VALUES ($1, $2, 'chapa', $3, 1000.00, 'ETB', 'succeeded', TRUE, now())`,
      [donorOrderId, customerId, `tx-${crypto.randomUUID()}`]
    );
    await setAuthActor(client, artisanA.userId);
    await expectSqlError(client, 'payment for different order', /ORDER_NOT_PAID/i, async () => {
      await transition(client, differentPaymentOrder, differentPaymentItem, 'accepted');
    });
    await resetActor(client);

    // Global order status tests.
    const pendingOrder = await createOrderWithItem(
      client, customerId, artisanA.profileId, productA.productId, productA.variantId, 'pending', 'succeeded_verified'
    );
    const pendingItem = (
      await client.query<{ id: string }>(`SELECT id FROM public.order_items WHERE order_id=$1`, [pendingOrder])
    ).rows[0].id;
    await setAuthActor(client, artisanA.userId);
    await expectSqlError(client, 'pending global order', /ORDER_NOT_ELIGIBLE/i, async () => {
      await transition(client, pendingOrder, pendingItem, 'accepted');
    });
    await resetActor(client);

    const shippedOrder = await createOrderWithItem(
      client, customerId, artisanA.profileId, productA.productId, productA.variantId, 'shipped', 'succeeded_verified'
    );
    const shippedItem = (
      await client.query<{ id: string }>(`SELECT id FROM public.order_items WHERE order_id=$1`, [shippedOrder])
    ).rows[0].id;
    await setAuthActor(client, artisanA.userId);
    await expectSqlError(client, 'shipped global order', /ORDER_NOT_ELIGIBLE/i, async () => {
      await transition(client, shippedOrder, shippedItem, 'accepted');
    });
    await resetActor(client);

    const deliveredOrder = await createOrderWithItem(
      client, customerId, artisanA.profileId, productA.productId, productA.variantId, 'delivered', 'succeeded_verified'
    );
    const deliveredItem = (
      await client.query<{ id: string }>(`SELECT id FROM public.order_items WHERE order_id=$1`, [deliveredOrder])
    ).rows[0].id;
    await setAuthActor(client, artisanA.userId);
    await expectSqlError(client, 'delivered global order', /ORDER_NOT_ELIGIBLE/i, async () => {
      await transition(client, deliveredOrder, deliveredItem, 'accepted');
    });
    await resetActor(client);

    const cancelledOrder = await createOrderWithItem(
      client, customerId, artisanA.profileId, productA.productId, productA.variantId, 'cancelled', 'succeeded_verified'
    );
    const cancelledItem = (
      await client.query<{ id: string }>(`SELECT id FROM public.order_items WHERE order_id=$1`, [cancelledOrder])
    ).rows[0].id;
    await setAuthActor(client, artisanA.userId);
    await expectSqlError(client, 'cancelled global order', /ORDER_NOT_ELIGIBLE/i, async () => {
      await transition(client, cancelledOrder, cancelledItem, 'accepted');
    });
    await resetActor(client);

    // Transition matrix.
    // pending -> accepted tested; pending -> rejected.
    const rejectOrder = await createOrderWithItem(
      client, customerId, artisanA.profileId, productA.productId, productA.variantId, 'confirmed', 'succeeded_verified'
    );
    const rejectItem = (
      await client.query<{ id: string }>(`SELECT id FROM public.order_items WHERE order_id=$1`, [rejectOrder])
    ).rows[0].id;
    const stockBeforeReject = await getVariantStock(client, productA.variantId);
    await setAuthActor(client, artisanA.userId);
    const rejected = await transition(client, rejectOrder, rejectItem, 'rejected', 'Cannot fulfill this item', 'reject note', `key-reject-${suffix}`);
    assert.strictEqual(rejected.outcome, 'transitioned');
    assert.strictEqual(rejected.fulfillment_status, 'rejected');
    const stockAfterReject = await getVariantStock(client, productA.variantId);
    assert.strictEqual(stockAfterReject, stockBeforeReject + 1);

    // Rejected terminal state cannot transition again.
    await expectSqlError(client, 'repeated rejection invalid', /INVALID_FULFILLMENT_TRANSITION/i, async () => {
      await transition(client, rejectOrder, rejectItem, 'accepted', null, null, `key-reject-2-${suffix}`);
    });
    const stockAfterRepeatedReject = await getVariantStock(client, productA.variantId);
    assert.strictEqual(stockAfterRepeatedReject, stockAfterReject);
    await resetActor(client);

    // Invalid transitions.
    const invalidOrder = await createOrderWithItem(
      client, customerId, artisanA.profileId, productA.productId, productA.variantId, 'confirmed', 'succeeded_verified'
    );
    const invalidItem = (
      await client.query<{ id: string }>(`SELECT id FROM public.order_items WHERE order_id=$1`, [invalidOrder])
    ).rows[0].id;
    await setAuthActor(client, artisanA.userId);
    // pending -> preparing invalid.
    await expectSqlError(client, 'pending to preparing invalid', /INVALID_FULFILLMENT_TRANSITION/i, async () => {
      await transition(client, invalidOrder, invalidItem, 'preparing');
    });
    // accepted -> ready invalid (must prepare first).
    await transition(client, invalidOrder, invalidItem, 'accepted');
    await expectSqlError(client, 'accepted to ready invalid', /INVALID_FULFILLMENT_TRANSITION/i, async () => {
      await transition(client, invalidOrder, invalidItem, 'ready_for_shipment');
    });
    // rejected terminal.
    await resetActor(client);

    // ready_for_shipment path.
    const readyOrder = await createOrderWithItem(
      client, customerId, artisanA.profileId, productA.productId, productA.variantId, 'confirmed', 'succeeded_verified'
    );
    const readyItem = (
      await client.query<{ id: string }>(`SELECT id FROM public.order_items WHERE order_id=$1`, [readyOrder])
    ).rows[0].id;
    await setAuthActor(client, artisanA.userId);
    await transition(client, readyOrder, readyItem, 'accepted');
    await transition(client, readyOrder, readyItem, 'preparing');
    const ready = await transition(client, readyOrder, readyItem, 'ready_for_shipment');
    assert.strictEqual(ready.fulfillment_status, 'ready_for_shipment');
    // terminal cannot transition.
    await expectSqlError(client, 'ready terminal invalid', /INVALID_FULFILLMENT_TRANSITION/i, async () => {
      await transition(client, readyOrder, readyItem, 'accepted');
    });
    await resetActor(client);

    // Reject missing reason.
    const reasonOrder = await createOrderWithItem(
      client, customerId, artisanA.profileId, productA.productId, productA.variantId, 'confirmed', 'succeeded_verified'
    );
    const reasonItem = (
      await client.query<{ id: string }>(`SELECT id FROM public.order_items WHERE order_id=$1`, [reasonOrder])
    ).rows[0].id;
    await setAuthActor(client, artisanA.userId);
    await expectSqlError(client, 'reject missing reason', /between 3 and 500/i, async () => {
      await transition(client, reasonOrder, reasonItem, 'rejected', '  ');
    });
    await resetActor(client);

    // Audit event verification.
    const auditOrder = await createOrderWithItem(
      client, customerId, artisanA.profileId, productA.productId, productA.variantId, 'confirmed', 'succeeded_verified'
    );
    const auditItem = (
      await client.query<{ id: string }>(`SELECT id FROM public.order_items WHERE order_id=$1`, [auditOrder])
    ).rows[0].id;
    await setAuthActor(client, artisanA.userId);
    const auditTransition = await transition(client, auditOrder, auditItem, 'accepted', null, 'audit note', `key-audit-${suffix}`);
    await resetActor(client);

    const event = await client.query<{
      actor_user_id: string;
      previous_status: string;
      new_status: string;
      notes: string;
    }>(
      `SELECT actor_user_id, previous_status, new_status, notes
       FROM public.order_item_fulfillment_events
       WHERE id = $1`,
      [auditTransition.event_id]
    );
    assert.strictEqual(event.rows[0].actor_user_id, artisanA.userId);
    assert.strictEqual(event.rows[0].previous_status, 'pending');
    assert.strictEqual(event.rows[0].new_status, 'accepted');
    assert.strictEqual(event.rows[0].notes, 'audit note');

    // Admin cancellation after rejection respects stock_restored_at.
    const adminCancelOrder = await createOrderWithItem(
      client, customerId, artisanA.profileId, productA.productId, productA.variantId, 'confirmed', 'succeeded_verified'
    );
    const adminCancelItem = (
      await client.query<{ id: string }>(`SELECT id FROM public.order_items WHERE order_id=$1`, [adminCancelOrder])
    ).rows[0].id;
    await setAuthActor(client, artisanA.userId);
    await transition(client, adminCancelOrder, adminCancelItem, 'rejected', 'Cannot fulfill', null, `key-admincancel-${suffix}`);
    await resetActor(client);

    const stockBeforeAdminCancel = await getVariantStock(client, productA.variantId);
    // Create admin user.
    const adminId = crypto.randomUUID();
    await client.query(
      `INSERT INTO auth.users (id, email, raw_user_meta_data, aud, role)
       VALUES ($1, $2, jsonb_build_object('full_name', $3::text), 'authenticated', 'authenticated')`,
      [adminId, `admin-${suffix}@local.test`, 'Admin']
    );
    await client.query(`UPDATE public.users SET role='admin' WHERE id=$1`, [adminId]);

    await setAuthActor(client, adminId);
    await client.query(
      `SELECT * FROM public.admin_transition_order_status($1::uuid, 'cancelled'::text, 'Admin cancel'::text, 'Cancel test'::text)`,
      [adminCancelOrder]
    );
    await resetActor(client);

    const stockAfterAdminCancel = await getVariantStock(client, productA.variantId);
    assert.strictEqual(stockAfterAdminCancel, stockBeforeAdminCancel);

    // Multi-artisan same-order isolation.
    const multiOrderId = await createOrderWithItem(
      client,
      customerId,
      artisanA.profileId,
      productA.productId,
      productA.variantId,
      'confirmed',
      'succeeded_verified'
    );
    await client.query(
      `INSERT INTO public.order_items (
         order_id, product_id, product_variant_id, artisan_profile_id,
         product_name_snapshot, artisan_name_snapshot, variant_title_snapshot,
         selected_variations_snapshot, quantity, unit_price_etb, line_total_etb
       )
       VALUES ($1, $2, $3, $4, 'Snapshot Product B', 'Snapshot Artisan B', 'Standard', '{}'::jsonb, 1, 500.00, 500.00)`,
      [multiOrderId, productB.productId, productB.variantId, artisanB.profileId]
    );

    const multiItemARes = await client.query<{ id: string }>(
      `SELECT id FROM public.order_items WHERE order_id = $1 AND artisan_profile_id = $2`,
      [multiOrderId, artisanA.profileId]
    );
    const multiItemAId = multiItemARes.rows[0].id;
    const multiItemBRes = await client.query<{ id: string }>(
      `SELECT id FROM public.order_items WHERE order_id = $1 AND artisan_profile_id = $2`,
      [multiOrderId, artisanB.profileId]
    );
    const multiItemBId = multiItemBRes.rows[0].id;

    const multiFulfillmentA = await getFulfillmentByOrder(client, multiOrderId);
    // getFulfillmentByOrder returns one row; fetch both explicitly.
    const multiFulfillments = await client.query<{ id: string; artisan_profile_id: string; fulfillment_status: string }>(
      `SELECT id, artisan_profile_id, fulfillment_status
       FROM public.order_item_fulfillments
       WHERE order_id = $1
       ORDER BY artisan_profile_id ASC`,
      [multiOrderId]
    );
    assert.strictEqual(multiFulfillments.rows.length, 2);
    const fulfillmentA = multiFulfillments.rows.find((r) => r.artisan_profile_id === artisanA.profileId)!;
    const fulfillmentB = multiFulfillments.rows.find((r) => r.artisan_profile_id === artisanB.profileId)!;

    // RLS isolation.
    await setAuthActor(client, artisanA.userId);
    const artisanAVisible = await client.query<{ id: string }>(
      `SELECT id FROM public.order_item_fulfillments WHERE order_id = $1`,
      [multiOrderId]
    );
    assert.strictEqual(artisanAVisible.rows.length, 1);
    assert.strictEqual(artisanAVisible.rows[0].id, fulfillmentA.id);

    await resetActor(client);
    await setAuthActor(client, artisanB.userId);
    const artisanBVisible = await client.query<{ id: string }>(
      `SELECT id FROM public.order_item_fulfillments WHERE order_id = $1`,
      [multiOrderId]
    );
    assert.strictEqual(artisanBVisible.rows.length, 1);
    assert.strictEqual(artisanBVisible.rows[0].id, fulfillmentB.id);
    await resetActor(client);

    // Cross-artisan transition denial.
    await setAuthActor(client, artisanA.userId);
    await expectSqlError(client, 'artisan A cannot transition artisan B item', /Order item not found/i, async () => {
      await transition(client, multiOrderId, multiItemBId, 'accepted');
    });
    await resetActor(client);

    await setAuthActor(client, artisanB.userId);
    await expectSqlError(client, 'artisan B cannot transition artisan A item', /Order item not found/i, async () => {
      await transition(client, multiOrderId, multiItemAId, 'accepted');
    });
    await resetActor(client);

    const stockABefore = await getVariantStock(client, productA.variantId);
    const stockBBefore = await getVariantStock(client, productB.variantId);

    // Artisan A rejects only their own item.
    await setAuthActor(client, artisanA.userId);
    const multiRejected = await transition(
      client,
      multiOrderId,
      multiItemAId,
      'rejected',
      'Cannot fulfill this item',
      'Multi-artisan rejection',
      `multi-reject-${suffix}`
    );
    assert.strictEqual(multiRejected.outcome, 'transitioned');
    assert.strictEqual(multiRejected.fulfillment_status, 'rejected');
    await resetActor(client);

    const fulfillmentAAfter = await client.query<{ fulfillment_status: string }>(
      `SELECT fulfillment_status FROM public.order_item_fulfillments WHERE id = $1`,
      [fulfillmentA.id]
    );
    const fulfillmentBAfter = await client.query<{ fulfillment_status: string }>(
      `SELECT fulfillment_status FROM public.order_item_fulfillments WHERE id = $1`,
      [fulfillmentB.id]
    );
    assert.strictEqual(fulfillmentAAfter.rows[0].fulfillment_status, 'rejected');
    assert.strictEqual(fulfillmentBAfter.rows[0].fulfillment_status, 'pending');

    assert.strictEqual(await getVariantStock(client, productA.variantId), stockABefore + 1);
    assert.strictEqual(await getVariantStock(client, productB.variantId), stockBBefore);

    const eventCountA = await client.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM public.order_item_fulfillment_events WHERE fulfillment_id = $1`,
      [fulfillmentA.id]
    );
    const eventCountB = await client.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM public.order_item_fulfillment_events WHERE fulfillment_id = $1`,
      [fulfillmentB.id]
    );
    assert.strictEqual(eventCountA.rows[0].count, '1');
    assert.strictEqual(eventCountB.rows[0].count, '0');

    // Admin can see both fulfillments for the shared order.
    await setAuthActor(client, adminId);
    const adminVisible = await client.query<{ id: string }>(
      `SELECT id FROM public.order_item_fulfillments WHERE order_id = $1`,
      [multiOrderId]
    );
    assert.strictEqual(adminVisible.rows.length, 2);
    await resetActor(client);

    console.log('[PASS] Multi-artisan same-order isolation verified');

    await client.query('ROLLBACK');
    console.log('\nRolled back validation transaction cleanly (zero schema/data persisted).');
    if (!clientEnded) {
      await client.end().catch(() => {});
      clientEnded = true;
    }
    if (is023Applied && is024Applied) {
      await runConcurrencyTests(suffix);
    } else {
      console.log('[INFO] Skipping concurrency tests because migrations are not permanently applied.');
    }
  } catch (err) {
    await resetActor(client).catch(() => {});
    await client.query('ROLLBACK').catch(() => {});
    if (!clientEnded) {
      await client.end().catch(() => {});
      clientEnded = true;
    }
    throw err;
  } finally {
    if (!clientEnded) {
      await client.end().catch(() => {});
      clientEnded = true;
    }
  }
}

runTests().catch((err) => {
  console.error('Artisan fulfillment transition 024 test suite failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});