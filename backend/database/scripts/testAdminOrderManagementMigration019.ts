import assert from 'assert';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Client } from 'pg';

import { createDirectClient } from './dbClient';

async function expectSqlError(
  client: Client,
  label: string,
  expectedPattern: RegExp | null,
  fn: () => Promise<unknown>
): Promise<void> {
  await client.query('SAVEPOINT sp_expect_err_019');
  try {
    await fn();
  } catch (err) {
    await client.query('ROLLBACK TO SAVEPOINT sp_expect_err_019');
    await client.query('RELEASE SAVEPOINT sp_expect_err_019');
    if (expectedPattern) {
      const msg = err instanceof Error ? err.message : String(err);
      assert.match(msg, expectedPattern, `[${label}] unexpected error message: ${msg}`);
    }
    return;
  }
  await client.query('RELEASE SAVEPOINT sp_expect_err_019');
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

async function setServiceRoleActor(client: Client): Promise<void> {
  await client.query(`SET LOCAL ROLE service_role`);
  await client.query(
    `SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true)`
  );
}

async function resetActor(client: Client): Promise<void> {
  await client.query(`RESET ROLE`);
  await client.query(`SELECT set_config('request.jwt.claims', '', true)`);
}

interface SeededTestContext {
  adminId: string;
  suspendedAdminId: string;
  artisanUserId: string;
  customerId: string;
  categoryId: string;
  productAId: string;
  productBId: string;
  variantAId: string;
  variantBId: string;
}

async function seedTestContext(
  client: Client,
  suffix: string
): Promise<SeededTestContext> {
  const adminId = crypto.randomUUID();
  const suspendedAdminId = crypto.randomUUID();
  const artisanUserId = crypto.randomUUID();
  const customerId = crypto.randomUUID();

  for (const [id, email, name] of [
    [adminId, `mig019-adm-${suffix}@local.test`, 'Mig019 Active Admin'],
    [suspendedAdminId, `mig019-sadm-${suffix}@local.test`, 'Mig019 Suspended Admin'],
    [artisanUserId, `mig019-art-${suffix}@local.test`, 'Mig019 Artisan'],
    [customerId, `mig019-cust-${suffix}@local.test`, 'Mig019 Customer'],
  ]) {
    await client.query(
      `INSERT INTO auth.users (id, email, raw_user_meta_data, aud, role)
       VALUES ($1, $2, jsonb_build_object('full_name', $3::text), 'authenticated', 'authenticated')`,
      [id, email, name]
    );
  }

  await client.query(`UPDATE public.users SET role = 'admin' WHERE id = ANY($1::uuid[])`, [
    [adminId, suspendedAdminId],
  ]);
  await client.query(
    `UPDATE public.users SET account_status = 'suspended' WHERE id = $1`,
    [suspendedAdminId]
  );
  await client.query(`UPDATE public.users SET role = 'artisan' WHERE id = $1`, [
    artisanUserId,
  ]);
  await client.query(
    `UPDATE public.users SET phone_number = '+251911223344' WHERE id = $1`,
    [customerId]
  );

  const apRes = await client.query<{ id: string }>(
    `INSERT INTO public.artisan_profiles (
       user_id, business_name, slug, craft_specialty, region, city,
       verification_status, is_accepting_orders, verified_at
     )
     VALUES ($1, $2, $3, 'Weaving', 'Addis Ababa', 'Bole', 'approved', TRUE, now())
     RETURNING id`,
    [artisanUserId, `Mig019 Shop ${suffix}`, `mig019-shop-${suffix}`]
  );

  const catRes = await client.query<{ id: string }>(
    `INSERT INTO public.categories (name, slug, is_active, display_order)
     VALUES ($1, $2, TRUE, 991) RETURNING id`,
    [`Mig019 Cat ${suffix}`, `mig019-cat-${suffix}`]
  );
  const categoryId = catRes.rows[0].id;

  const prodARes = await client.query<{ id: string }>(
    `INSERT INTO public.products (
       artisan_profile_id, category_id, name, slug, description,
       base_price_etb, origin_region, status, published_at
     )
     VALUES ($1, $2, $3, $4, 'Test item A', 1000.00, 'Addis Ababa', 'published', now())
     RETURNING id`,
    [apRes.rows[0].id, categoryId, `Mig019 Shawl A ${suffix}`, `mig019-shawl-a-${suffix}`]
  );

  const prodBRes = await client.query<{ id: string }>(
    `INSERT INTO public.products (
       artisan_profile_id, category_id, name, slug, description,
       base_price_etb, origin_region, status, published_at
     )
     VALUES ($1, $2, $3, $4, 'Test item B', 500.00, 'Gondar', 'published', now())
     RETURNING id`,
    [apRes.rows[0].id, categoryId, `Mig019 Pot B ${suffix}`, `mig019-pot-b-${suffix}`]
  );

  const varARes = await client.query<{ id: string }>(
    `UPDATE public.product_variants
     SET price_etb = 1000.00, stock_quantity = 20, is_available = TRUE
     WHERE product_id = $1 AND is_default = TRUE
     RETURNING id`,
    [prodARes.rows[0].id]
  );

  const varBRes = await client.query<{ id: string }>(
    `UPDATE public.product_variants
     SET price_etb = 500.00, stock_quantity = 15, is_available = TRUE
     WHERE product_id = $1 AND is_default = TRUE
     RETURNING id`,
    [prodBRes.rows[0].id]
  );

  return {
    adminId,
    suspendedAdminId,
    artisanUserId,
    customerId,
    categoryId,
    productAId: prodARes.rows[0].id,
    productBId: prodBRes.rows[0].id,
    variantAId: varARes.rows[0].id,
    variantBId: varBRes.rows[0].id,
  };
}

async function createCustomerOrder(
  client: Client,
  customerId: string,
  items: Array<{ variantId: string; quantity: number }>,
  suffix: string,
  wrapTransaction = false
): Promise<{ id: string; order_reference: string; total_etb: string }> {
  if (wrapTransaction) {
    await client.query('BEGIN');
  }
  try {
    const cartRes = await client.query<{ id: string }>(
      `INSERT INTO public.carts (customer_id, status) VALUES ($1, 'active') RETURNING id`,
      [customerId]
    );
    for (const item of items) {
      await client.query(
        `INSERT INTO public.cart_items (cart_id, product_variant_id, quantity) VALUES ($1, $2, $3)`,
        [cartRes.rows[0].id, item.variantId, item.quantity]
      );
    }

    await setAuthActor(client, customerId);
    const orderRes = await client.query<{
      id: string;
      order_reference: string;
      total_etb: string;
    }>(
      `SELECT id, order_reference, total_etb::text
       FROM public.create_customer_order_from_cart(NULL, $1::jsonb, $2, NULL)`,
      [
        JSON.stringify({
          recipient_name: 'Order Buyer',
          phone_number: '+251911223344',
          region: 'Addis Ababa',
          city: 'Bole',
          street_address: 'Bole Atlas 12',
        }),
        `ord019-${suffix}-${crypto.randomBytes(3).toString('hex')}`,
      ]
    );
    await resetActor(client);
    if (wrapTransaction) {
      await client.query('COMMIT');
    }
    return orderRes.rows[0];
  } catch (err) {
    await resetActor(client).catch(() => {});
    if (wrapTransaction) {
      await client.query('ROLLBACK').catch(() => {});
    }
    throw err;
  }
}

async function initiateAndVerifyPaidOrder(
  client: Client,
  customerId: string,
  orderId: string,
  expectedMinor: number,
  suffix: string
): Promise<{ paymentId: string; txRef: string }> {
  await setAuthActor(client, customerId);
  const initRes = await client.query<{ payment_id: string; tx_ref: string }>(
    `SELECT payment_id, tx_ref
     FROM public.initiate_order_payment($1, $2)`,
    [orderId, `pay019-${suffix}-${crypto.randomBytes(3).toString('hex')}`]
  );
  await resetActor(client);

  const txRef = initRes.rows[0].tx_ref;
  await setServiceRoleActor(client);
  await client.query(
    `SELECT *
     FROM public.record_verified_payment_result(
       $1, 'succeeded', $2, 'ETB', $3, TRUE, now(), NULL, $4::jsonb, $5
     )`,
    [
      txRef,
      expectedMinor,
      `CHAPA-019-${suffix}-${crypto.randomBytes(3).toString('hex')}`,
      JSON.stringify({
        status: 'success',
        data: { amount: expectedMinor + 2500, service_fee: 2500, secret_field: 'SENSITIVE' },
      }),
      orderId,
    ]
  );
  await resetActor(client);
  return { paymentId: initRes.rows[0].payment_id, txRef };
}

async function runTests(): Promise<void> {
  const migrationPath = path.resolve(
    __dirname,
    '../migrations/019_admin_order_payment_delivery_management.sql'
  );
  const migrationSql = fs.readFileSync(migrationPath, 'utf8');

  const client = createDirectClient();
  await client.connect();
  const pass = (label: string) => console.log(`[PASS] ${label}`);
  let isPermanentlyApplied = false;

  try {
    const migCheck = await client.query<{ version: string }>(
      `SELECT version FROM public.schema_migrations
       WHERE version = '019_admin_order_payment_delivery_management.sql'`
    );
    isPermanentlyApplied = migCheck.rows.length > 0;

    await client.query('BEGIN');

    if (!isPermanentlyApplied) {
      await client.query(migrationSql);
      pass('Migration 019 SQL executes cleanly inside validation transaction');
    } else {
      pass('Migration 019 already applied in schema_migrations');
    }

    // 1. RPC security metadata & privileges
    const fnRes = await client.query<{
      proname: string;
      prosecdef: boolean;
      proconfig: string[] | null;
      anon_exec: boolean;
      auth_exec: boolean;
      service_exec: boolean;
    }>(
      `SELECT p.proname,
              p.prosecdef,
              p.proconfig,
              has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
              has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_exec
       FROM pg_proc p
       WHERE p.oid IN (
         to_regprocedure('public.admin_transition_order_status(uuid, text, text, text)'),
         to_regprocedure('public.admin_record_payment_refund(uuid, text, text)')
       )
       ORDER BY p.proname`
    );
    assert.strictEqual(fnRes.rows.length, 2, 'Expected both Migration 019 RPCs to exist');
    for (const row of fnRes.rows) {
      assert.strictEqual(row.prosecdef, true, `${row.proname} must be SECURITY DEFINER`);
      assert.ok(
        (row.proconfig ?? []).includes('search_path=public'),
        `${row.proname} must fix search_path=public`
      );
      assert.strictEqual(row.anon_exec, false, `${row.proname} must deny anon EXECUTE`);
      assert.strictEqual(row.auth_exec, true);
      assert.strictEqual(row.service_exec, true);
    }
    pass('RPC security settings (SECURITY DEFINER, search_path=public) and grants verified');

    const suffix = crypto.randomBytes(4).toString('hex');
    const ctx = await seedTestContext(client, suffix);

    // 2. Authorization checks & history write protection
    const authOrder = await createCustomerOrder(
      client,
      ctx.customerId,
      [{ variantId: ctx.variantAId, quantity: 1 }],
      `auth-${suffix}`
    );
    const paidAuth = await initiateAndVerifyPaidOrder(
      client,
      ctx.customerId,
      authOrder.id,
      100000,
      `auth-${suffix}`
    );

    // Anon blocked
    await expectSqlError(client, 'anon transition blocked', /permission denied/i, async () => {
      await setAnonActor(client);
      await client.query(
        `SELECT * FROM public.admin_transition_order_status($1, 'processing', NULL, NULL)`,
        [authOrder.id]
      );
    });
    await resetActor(client);

    // Missing auth.uid() blocked
    await expectSqlError(client, 'missing auth.uid() transition blocked', /Authentication is required/i, async () => {
      await setAuthActor(client, null);
      await client.query(
        `SELECT * FROM public.admin_transition_order_status($1, 'processing', NULL, NULL)`,
        [authOrder.id]
      );
    });
    await resetActor(client);

    // Customer & artisan roles blocked on both RPCs
    for (const [roleLabel, actorId] of [
      ['customer', ctx.customerId],
      ['artisan', ctx.artisanUserId],
    ]) {
      await expectSqlError(
        client,
        `${roleLabel} transition blocked`,
        /Only administrator accounts/i,
        async () => {
          await setAuthActor(client, actorId);
          await client.query(
            `SELECT * FROM public.admin_transition_order_status($1, 'processing', NULL, NULL)`,
            [authOrder.id]
          );
        }
      );
      await resetActor(client);

      await expectSqlError(
        client,
        `${roleLabel} refund blocked`,
        /Only administrator accounts/i,
        async () => {
          await setAuthActor(client, actorId);
          await client.query(
            `SELECT * FROM public.admin_record_payment_refund($1, 'REF-UNAUTH-1', 'Unauthorized attempt')`,
            [paidAuth.paymentId]
          );
        }
      );
      await resetActor(client);
    }

    // Suspended admin blocked
    await expectSqlError(client, 'suspended admin blocked', /Account is suspended/i, async () => {
      await setAuthActor(client, ctx.suspendedAdminId);
      await client.query(
        `SELECT * FROM public.admin_transition_order_status($1, 'processing', NULL, NULL)`,
        [authOrder.id]
      );
    });
    await resetActor(client);

    // Direct INSERT into order_status_history denied for authenticated customer & admin
    await expectSqlError(
      client,
      'non-admin direct history insert denied',
      /permission denied/i,
      async () => {
        await setAuthActor(client, ctx.customerId);
        await client.query(
          `INSERT INTO public.order_status_history (order_id, previous_status, new_status, action_type, admin_id)
           VALUES ($1, 'confirmed', 'processing', 'process', $2)`,
          [authOrder.id, ctx.adminId]
        );
      }
    );
    await resetActor(client);

    await expectSqlError(
      client,
      'admin direct history insert denied (must go through RPC)',
      /permission denied/i,
      async () => {
        await setAuthActor(client, ctx.adminId);
        await client.query(
          `INSERT INTO public.order_status_history (order_id, previous_status, new_status, action_type, admin_id)
           VALUES ($1, 'confirmed', 'processing', 'process', $2)`,
          [authOrder.id, ctx.adminId]
        );
      }
    );
    await resetActor(client);
    pass('Authorization, inactive-admin, and RPC-only history insert enforcement verified');

    // 3. Fulfillment transition graph & unpaid guards
    const unpaidOrder = await createCustomerOrder(
      client,
      ctx.customerId,
      [{ variantId: ctx.variantAId, quantity: 1 }],
      `unpaid-${suffix}`
    );

    // Unpaid pending order cannot enter any fulfillment status
    for (const target of ['confirmed', 'processing', 'shipped', 'delivered']) {
      await expectSqlError(
        client,
        `unpaid pending -> ${target} blocked`,
        /Unsupported admin target order status|Unpaid pending orders cannot enter fulfillment/i,
        async () => {
          await setAuthActor(client, ctx.adminId);
          await client.query(
            `SELECT * FROM public.admin_transition_order_status($1, $2, NULL, NULL)`,
            [unpaidOrder.id, target]
          );
        }
      );
      await resetActor(client);
    }

    // Even if an order somehow has status='confirmed' without a verified succeeded payment row, block fulfillment
    const manualConfirmedOrder = await createCustomerOrder(
      client,
      ctx.customerId,
      [{ variantId: ctx.variantBId, quantity: 1 }],
      `unpaid-conf-${suffix}`
    );
    await client.query(
      `UPDATE public.orders SET order_status = 'confirmed' WHERE id = $1`,
      [manualConfirmedOrder.id]
    );
    await expectSqlError(
      client,
      'confirmed order lacking verified payment cannot enter processing',
      /without a server-verified succeeded payment/i,
      async () => {
        await setAuthActor(client, ctx.adminId);
        await client.query(
          `SELECT * FROM public.admin_transition_order_status($1, 'processing', NULL, NULL)`,
          [manualConfirmedOrder.id]
        );
      }
    );
    await resetActor(client);

    // Valid transition chain on authOrder: confirmed -> processing -> shipped -> delivered
    // First test skipped transitions from confirmed
    for (const skipped of ['shipped', 'delivered']) {
      await expectSqlError(client, `confirmed -> ${skipped} rejected`, /Invalid order status transition/i, async () => {
        await setAuthActor(client, ctx.adminId);
        await client.query(
          `SELECT * FROM public.admin_transition_order_status($1, $2, NULL, NULL)`,
          [authOrder.id, skipped]
        );
      });
      await resetActor(client);
    }

    // confirmed -> processing
    await setAuthActor(client, ctx.adminId);
    const procRes = await client.query<{
      previous_status: string;
      order_status: string;
      history_id: string;
    }>(
      `SELECT previous_status, order_status, history_id
       FROM public.admin_transition_order_status($1, 'processing', NULL, 'Packed in workshop')`,
      [authOrder.id]
    );
    await resetActor(client);
    assert.strictEqual(procRes.rows[0].previous_status, 'confirmed');
    assert.strictEqual(procRes.rows[0].order_status, 'processing');

    // Backward processing -> confirmed rejected; skipped processing -> delivered rejected
    await expectSqlError(client, 'processing -> confirmed rejected', /Unsupported admin target order status/i, async () => {
      await setAuthActor(client, ctx.adminId);
      await client.query(
        `SELECT * FROM public.admin_transition_order_status($1, 'confirmed', NULL, NULL)`,
        [authOrder.id]
      );
    });
    await resetActor(client);

    await expectSqlError(client, 'processing -> delivered rejected', /Invalid order status transition/i, async () => {
      await setAuthActor(client, ctx.adminId);
      await client.query(
        `SELECT * FROM public.admin_transition_order_status($1, 'delivered', NULL, NULL)`,
        [authOrder.id]
      );
    });
    await resetActor(client);

    // processing -> shipped
    await setAuthActor(client, ctx.adminId);
    const shipRes = await client.query<{ order_status: string }>(
      `SELECT order_status FROM public.admin_transition_order_status($1, 'shipped', NULL, 'Handed to courier')`,
      [authOrder.id]
    );
    await resetActor(client);
    assert.strictEqual(shipRes.rows[0].order_status, 'shipped');

    // Shipped cancellation rejected; backward shipped -> processing rejected
    await expectSqlError(
      client,
      'shipped -> cancelled rejected',
      /Shipped orders cannot be cancelled directly/i,
      async () => {
        await setAuthActor(client, ctx.adminId);
        await client.query(
          `SELECT * FROM public.admin_transition_order_status($1, 'cancelled', 'Customer changed mind', NULL)`,
          [authOrder.id]
        );
      }
    );
    await resetActor(client);

    await expectSqlError(client, 'shipped -> processing rejected', /Invalid order status transition/i, async () => {
      await setAuthActor(client, ctx.adminId);
      await client.query(
        `SELECT * FROM public.admin_transition_order_status($1, 'processing', NULL, NULL)`,
        [authOrder.id]
      );
    });
    await resetActor(client);

    // shipped -> delivered
    await setAuthActor(client, ctx.adminId);
    const delivRes = await client.query<{ order_status: string }>(
      `SELECT order_status FROM public.admin_transition_order_status($1, 'delivered', NULL, 'Signed by recipient')`,
      [authOrder.id]
    );
    await resetActor(client);
    assert.strictEqual(delivRes.rows[0].order_status, 'delivered');

    // Delivered cannot cancel or transition further
    await expectSqlError(
      client,
      'delivered -> cancelled rejected',
      /cannot transition further/i,
      async () => {
        await setAuthActor(client, ctx.adminId);
        await client.query(
          `SELECT * FROM public.admin_transition_order_status($1, 'cancelled', 'Too late', NULL)`,
          [authOrder.id]
        );
      }
    );
    await resetActor(client);

    // Append-only history UPDATE/DELETE blocked + RLS SELECT checks
    await expectSqlError(
      client,
      'order_status_history UPDATE blocked',
      /append-only and cannot be modified or deleted/i,
      async () => {
        await client.query(
          `UPDATE public.order_status_history SET notes = 'Tampered' WHERE id = $1`,
          [procRes.rows[0].history_id]
        );
      }
    );
    await expectSqlError(
      client,
      'order_status_history DELETE blocked',
      /append-only and cannot be modified or deleted/i,
      async () => {
        await client.query(`DELETE FROM public.order_status_history WHERE id = $1`, [
          procRes.rows[0].history_id,
        ]);
      }
    );

    await setAuthActor(client, ctx.customerId);
    const custHist = await client.query(
      `SELECT id FROM public.order_status_history WHERE order_id = $1`,
      [authOrder.id]
    );
    assert.strictEqual(custHist.rows.length, 0, 'Customer RLS must not see admin status history');
    await resetActor(client);

    await setAuthActor(client, ctx.adminId);
    const admHist = await client.query<{ action_type: string; admin_id: string }>(
      `SELECT action_type, admin_id FROM public.order_status_history WHERE order_id = $1`,
      [authOrder.id]
    );
    assert.deepStrictEqual(
      admHist.rows.map((r) => r.action_type).sort(),
      ['deliver', 'process', 'ship']
    );
    assert.ok(admHist.rows.every((r) => r.admin_id === ctx.adminId));
    await resetActor(client);
    pass('Order fulfillment transition graph, guards, and append-only history verified');

    // 4. Cancellation, multi-item stock restoration, idempotency, and rollback on failure
    const stockBefore = await client.query<{ id: string; stock_quantity: number }>(
      `SELECT id, stock_quantity FROM public.product_variants WHERE id = ANY($1::uuid[])`,
      [[ctx.variantAId, ctx.variantBId]]
    );
    const beforeA = stockBefore.rows.find((r) => r.id === ctx.variantAId)!.stock_quantity;
    const beforeB = stockBefore.rows.find((r) => r.id === ctx.variantBId)!.stock_quantity;

    const multiOrder = await createCustomerOrder(
      client,
      ctx.customerId,
      [
        { variantId: ctx.variantAId, quantity: 3 },
        { variantId: ctx.variantBId, quantity: 2 },
      ],
      `multi-${suffix}`
    );
    // Total = 3*1000 + 2*500 = 4000.00 ETB = 400000 minor units
    const paidMulti = await initiateAndVerifyPaidOrder(
      client,
      ctx.customerId,
      multiOrder.id,
      400000,
      `multi-${suffix}`
    );

    const stockAfterOrder = await client.query<{ id: string; stock_quantity: number }>(
      `SELECT id, stock_quantity FROM public.product_variants WHERE id = ANY($1::uuid[])`,
      [[ctx.variantAId, ctx.variantBId]]
    );
    assert.strictEqual(
      stockAfterOrder.rows.find((r) => r.id === ctx.variantAId)!.stock_quantity,
      beforeA - 3
    );
    assert.strictEqual(
      stockAfterOrder.rows.find((r) => r.id === ctx.variantBId)!.stock_quantity,
      beforeB - 2
    );

    // Empty / invalid cancellation reason rejected
    for (const badReason of [null, '', '   ', 'no']) {
      await expectSqlError(
        client,
        `bad cancel reason (${String(badReason)}) rejected`,
        /cancellation reason of at least 3 characters is required/i,
        async () => {
          await setAuthActor(client, ctx.adminId);
          await client.query(
            `SELECT * FROM public.admin_transition_order_status($1, 'cancelled', $2, NULL)`,
            [multiOrder.id, badReason]
          );
        }
      );
      await resetActor(client);
    }

    // Atomic rollback test: corrupt second order_item's product_id inside a savepoint so variantA succeeds
    // in loop step 1 and variantB fails validation in loop step 2 -> entire transaction must roll back!
    await client.query('SAVEPOINT sp_rollback_restore');
    await client.query(
      `UPDATE public.order_items
       SET product_id = $1
       WHERE order_id = $2 AND product_variant_id = $3`,
      [ctx.productAId, multiOrder.id, ctx.variantBId]
    );
    await expectSqlError(
      client,
      'corrupted variant reference fails entire cancellation cleanly',
      /missing or invalid variant/i,
      async () => {
        await setAuthActor(client, ctx.adminId);
        await client.query(
          `SELECT * FROM public.admin_transition_order_status($1, 'cancelled', 'Testing rollback', NULL)`,
          [multiOrder.id]
        );
      }
    );
    await resetActor(client);
    await client.query('ROLLBACK TO SAVEPOINT sp_rollback_restore');
    await client.query('RELEASE SAVEPOINT sp_rollback_restore');

    const stockAfterRollback = await client.query<{ id: string; stock_quantity: number }>(
      `SELECT id, stock_quantity FROM public.product_variants WHERE id = ANY($1::uuid[])`,
      [[ctx.variantAId, ctx.variantBId]]
    );
    assert.strictEqual(
      stockAfterRollback.rows.find((r) => r.id === ctx.variantAId)!.stock_quantity,
      beforeA - 3,
      'First loop item stock must roll back when second item fails'
    );

    // Legitimate cancellation of paidMulti restores BOTH items and flags refund review!
    await setAuthActor(client, ctx.adminId);
    const cancelRes = await client.query<{
      order_status: string;
      stock_restored_at: string | null;
      refund_review_flagged: boolean;
    }>(
      `SELECT order_status, stock_restored_at, refund_review_flagged
       FROM public.admin_transition_order_status($1, 'cancelled', 'Artisan workshop damaged batch', 'Refund required')`,
      [multiOrder.id]
    );
    await resetActor(client);

    assert.strictEqual(cancelRes.rows[0].order_status, 'cancelled');
    assert.ok(cancelRes.rows[0].stock_restored_at !== null);
    assert.strictEqual(cancelRes.rows[0].refund_review_flagged, true);

    const stockRestored = await client.query<{ id: string; stock_quantity: number }>(
      `SELECT id, stock_quantity FROM public.product_variants WHERE id = ANY($1::uuid[])`,
      [[ctx.variantAId, ctx.variantBId]]
    );
    assert.strictEqual(
      stockRestored.rows.find((r) => r.id === ctx.variantAId)!.stock_quantity,
      beforeA
    );
    assert.strictEqual(
      stockRestored.rows.find((r) => r.id === ctx.variantBId)!.stock_quantity,
      beforeB
    );

    const flaggedPayment = await client.query<{
      requires_refund_review: boolean;
      refund_review_reason: string | null;
      refund_review_flagged_at: string | null;
    }>(
      `SELECT requires_refund_review, refund_review_reason, refund_review_flagged_at
       FROM public.payments WHERE id = $1`,
      [paidMulti.paymentId]
    );
    assert.strictEqual(flaggedPayment.rows[0].requires_refund_review, true);
    assert.ok(
      flaggedPayment.rows[0].refund_review_reason?.includes('Artisan workshop damaged batch')
    );
    assert.ok(flaggedPayment.rows[0].refund_review_flagged_at !== null);

    // Repeated cancellation rejected and stock cannot be restored twice
    await expectSqlError(
      client,
      'repeated cancellation rejected',
      /cannot transition further/i,
      async () => {
        await setAuthActor(client, ctx.adminId);
        await client.query(
          `SELECT * FROM public.admin_transition_order_status($1, 'cancelled', 'Retry cancel', NULL)`,
          [multiOrder.id]
        );
      }
    );
    await resetActor(client);

    const stockAfterRetryCancel = await client.query<{ id: string; stock_quantity: number }>(
      `SELECT id, stock_quantity FROM public.product_variants WHERE id = ANY($1::uuid[])`,
      [[ctx.variantAId, ctx.variantBId]]
    );
    assert.strictEqual(
      stockAfterRetryCancel.rows.find((r) => r.id === ctx.variantAId)!.stock_quantity,
      beforeA
    );
    assert.strictEqual(
      stockAfterRetryCancel.rows.find((r) => r.id === ctx.variantBId)!.stock_quantity,
      beforeB
    );

    // Cancelling an unpaid pending order restores stock once cleanly
    const stockPendingBefore = (
      await client.query<{ stock_quantity: number }>(
        `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
        [ctx.variantAId]
      )
    ).rows[0].stock_quantity;
    await setAuthActor(client, ctx.adminId);
    const unpaidCancelRes = await client.query<{
      order_status: string;
      refund_review_flagged: boolean;
    }>(
      `SELECT order_status, refund_review_flagged
       FROM public.admin_transition_order_status($1, 'cancelled', 'Payment window expired', NULL)`,
      [unpaidOrder.id]
    );
    await resetActor(client);
    assert.strictEqual(unpaidCancelRes.rows[0].order_status, 'cancelled');
    assert.strictEqual(unpaidCancelRes.rows[0].refund_review_flagged, false);
    const stockPendingAfter = (
      await client.query<{ stock_quantity: number }>(
        `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
        [ctx.variantAId]
      )
    ).rows[0].stock_quantity;
    assert.strictEqual(stockPendingAfter, stockPendingBefore + 1);
    pass('Cancellation, atomic multi-variant stock restoration, rollback safety, and refund flagging verified');

    // 5. Refund RPC checks & raw payload privacy
    // Initiate an unverified payment on another pending order -> cannot refund!
    const unverifiedPayOrder = await createCustomerOrder(
      client,
      ctx.customerId,
      [{ variantId: ctx.variantAId, quantity: 1 }],
      `unv-pay-${suffix}`
    );
    await setAuthActor(client, ctx.customerId);
    const unvInit = await client.query<{ payment_id: string }>(
      `SELECT payment_id FROM public.initiate_order_payment($1, $2)`,
      [unverifiedPayOrder.id, `unv-idem-${suffix}`]
    );
    await resetActor(client);

    await expectSqlError(
      client,
      'unverified initiated payment cannot be refunded',
      /Only server-verified succeeded payments can be refunded/i,
      async () => {
        await setAuthActor(client, ctx.adminId);
        await client.query(
          `SELECT * FROM public.admin_record_payment_refund($1, 'CHAPA-REF-UNV', 'Should fail')`,
          [unvInit.rows[0].payment_id]
        );
      }
    );
    await resetActor(client);

    // Non-cancelled paid order cannot be refunded directly
    const uncancelledPaidOrder = await createCustomerOrder(
      client,
      ctx.customerId,
      [{ variantId: ctx.variantAId, quantity: 1 }],
      `uncanc-${suffix}`
    );
    const uncancelledPaid = await initiateAndVerifyPaidOrder(
      client,
      ctx.customerId,
      uncancelledPaidOrder.id,
      100000,
      `uncanc-${suffix}`
    );
    await expectSqlError(
      client,
      'non-cancelled order cannot record refund',
      /must be cancelled before recording a payment refund/i,
      async () => {
        await setAuthActor(client, ctx.adminId);
        await client.query(
          `SELECT * FROM public.admin_record_payment_refund($1, 'CHAPA-REF-UNC', 'Order still confirmed')`,
          [uncancelledPaid.paymentId]
        );
      }
    );
    await resetActor(client);

    // Invalid/missing refund reference or notes rejected
    for (const [badRef, badNotes] of [
      ['', 'Valid refund notes'],
      ['ab', 'Valid refund notes'],
      ['CHAPA-REF-123', ''],
      ['CHAPA-REF-123', 'no'],
    ]) {
      await expectSqlError(
        client,
        `invalid refund args (${badRef} / ${badNotes}) rejected`,
        /must be between 3 and/i,
        async () => {
          await setAuthActor(client, ctx.adminId);
          await client.query(
            `SELECT * FROM public.admin_record_payment_refund($1, $2, $3)`,
            [paidMulti.paymentId, badRef, badNotes]
          );
        }
      );
      await resetActor(client);
    }

    // Valid refund recording on cancelled paidMulti resolves review flag and preserves raw payload privately
    await setAuthActor(client, ctx.adminId);
    const refundRes = await client.query<{
      payment_status: string;
      requires_refund_review: boolean;
      refunded_by: string;
      refund_reference: string;
      refund_notes: string;
      history_id: string;
    }>(
      `SELECT payment_status, requires_refund_review, refunded_by, refund_reference, refund_notes, history_id
       FROM public.admin_record_payment_refund($1, $2, $3)`,
      [
        paidMulti.paymentId,
        `CHAPA-REF-${suffix}`,
        'Refund settled via Chapa merchant dashboard',
      ]
    );
    await resetActor(client);

    assert.strictEqual(refundRes.rows[0].payment_status, 'refunded');
    assert.strictEqual(refundRes.rows[0].requires_refund_review, false);
    assert.strictEqual(refundRes.rows[0].refunded_by, ctx.adminId);
    assert.strictEqual(refundRes.rows[0].refund_reference, `CHAPA-REF-${suffix}`);

    // Repeated refund rejected
    await expectSqlError(
      client,
      'repeated refund rejected',
      /already been refunded/i,
      async () => {
        await setAuthActor(client, ctx.adminId);
        await client.query(
          `SELECT * FROM public.admin_record_payment_refund($1, $2, $3)`,
          [paidMulti.paymentId, `CHAPA-REF-DUP-${suffix}`, 'Duplicate attempt']
        );
      }
    );
    await resetActor(client);

    // History row preserves original review reason + refund metadata
    await setAuthActor(client, ctx.adminId);
    const refundHist = await client.query<{ action_type: string; notes: string }>(
      `SELECT action_type, notes FROM public.order_status_history WHERE id = $1`,
      [refundRes.rows[0].history_id]
    );
    assert.strictEqual(refundHist.rows[0].action_type, 'refund_recorded');
    assert.ok(refundHist.rows[0].notes.includes(`CHAPA-REF-${suffix}`));
    assert.ok(refundHist.rows[0].notes.includes('Artisan workshop damaged batch'));

    // Admin can SELECT new refund columns, but raw_verification_payload remains denied!
    const safeSelect = await client.query<{ refund_reference: string }>(
      `SELECT refunded_at, refunded_by, refund_reference, refund_notes FROM public.payments WHERE id = $1`,
      [paidMulti.paymentId]
    );
    assert.strictEqual(safeSelect.rows[0].refund_reference, `CHAPA-REF-${suffix}`);
    await resetActor(client);

    await expectSqlError(
      client,
      'raw_verification_payload remains blocked from authenticated admin',
      /permission denied/i,
      async () => {
        await setAuthActor(client, ctx.adminId);
        await client.query(
          `SELECT raw_verification_payload FROM public.payments WHERE id = $1`,
          [paidMulti.paymentId]
        );
      }
    );
    await resetActor(client);

    // Confirm raw_verification_payload was never cleared or mutated by refund RPC
    const rawIntact = await client.query<{ raw_verification_payload: Record<string, any> }>(
      `SELECT raw_verification_payload FROM public.payments WHERE id = $1`,
      [paidMulti.paymentId]
    );
    assert.strictEqual(rawIntact.rows[0].raw_verification_payload?.data?.secret_field, 'SENSITIVE');
    pass('Refund recording RPC, audit metadata, duplicate rejection, and raw payload privacy verified');

    await client.query('ROLLBACK');
    pass('Rolled back single-connection validation transaction cleanly (zero test rows persisted)');

    if (!isPermanentlyApplied) {
      console.log(
        '[INFO] Skipping 2-connection concurrency tests until Migration 019 is applied permanently via npm run db:migrate.'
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
  let userIds: string[] = [];
  let categoryId = '';

  await adminClient.connect();
  await c1.connect();
  await c2.connect();

  try {
    const ctx = await seedTestContext(adminClient, `conc-${suffix}`);
    userIds = [ctx.adminId, ctx.suspendedAdminId, ctx.artisanUserId, ctx.customerId];
    categoryId = ctx.categoryId;

    // Scenario 1: Concurrent admin cancellation vs Chapa payment verification ('succeeded') on same pending order
    const raceOrder = await createCustomerOrder(
      adminClient,
      ctx.customerId,
      [{ variantId: ctx.variantAId, quantity: 2 }],
      `conc-race-${suffix}`,
      true
    );
    const stockAfterOrder = (
      await adminClient.query<{ stock_quantity: number }>(
        `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
        [ctx.variantAId]
      )
    ).rows[0].stock_quantity;

    await adminClient.query('BEGIN');
    await setAuthActor(adminClient, ctx.customerId);
    const initRes = await adminClient.query<{ tx_ref: string }>(
      `SELECT tx_ref FROM public.initiate_order_payment($1, $2)`,
      [raceOrder.id, `conc-pay-${suffix}`]
    );
    await resetActor(adminClient);
    await adminClient.query('COMMIT');
    const raceTxRef = initRes.rows[0].tx_ref;

    const runCancel = async (cl: Client, orderId: string, reason: string) => {
      await cl.query('BEGIN');
      try {
        await setAuthActor(cl, ctx.adminId);
        const res = await cl.query<{ order_status: string; stock_restored_at: string }>(
          `SELECT order_status, stock_restored_at FROM public.admin_transition_order_status($1, 'cancelled', $2, NULL)`,
          [orderId, reason]
        );
        await cl.query('COMMIT');
        return { ok: true as const, row: res.rows[0] };
      } catch (err) {
        await cl.query('ROLLBACK').catch(() => {});
        return { ok: false as const, error: err instanceof Error ? err.message : String(err) };
      }
    };

    const runVerifySuccess = async (cl: Client, orderId: string, txRef: string) => {
      await cl.query('BEGIN');
      try {
        await setServiceRoleActor(cl);
        const res = await cl.query<{ payment_status: string; order_status: string; requires_refund_review: boolean }>(
          `SELECT payment_status, order_status, requires_refund_review
           FROM public.record_verified_payment_result($1, 'succeeded', 200000, 'ETB', $2, TRUE, now(), NULL, '{}'::jsonb, $3)`,
          [txRef, `CHAPA-CONC-${suffix}`, orderId]
        );
        await cl.query('COMMIT');
        return { ok: true as const, row: res.rows[0] };
      } catch (err) {
        await cl.query('ROLLBACK').catch(() => {});
        return { ok: false as const, error: err instanceof Error ? err.message : String(err) };
      }
    };

    const [cancelOutcome, verifyOutcome] = await Promise.all([
      runCancel(c1, raceOrder.id, 'Concurrent admin cancellation'),
      runVerifySuccess(c2, raceOrder.id, raceTxRef),
    ]);

    assert.strictEqual(cancelOutcome.ok, true, `Expected cancel to succeed: ${JSON.stringify(cancelOutcome)}`);
    assert.strictEqual(verifyOutcome.ok, true, `Expected verify to succeed: ${JSON.stringify(verifyOutcome)}`);

    const finalRaceState = await adminClient.query<{
      order_status: string;
      stock_restored_at: string | null;
      payment_status: string;
      requires_refund_review: boolean;
      stock_quantity: number;
    }>(
      `SELECT o.order_status, o.stock_restored_at, p.payment_status, p.requires_refund_review, pv.stock_quantity
       FROM public.orders o
       JOIN public.payments p ON p.order_id = o.id
       JOIN public.product_variants pv ON pv.id = $2
       WHERE o.id = $1`,
      [raceOrder.id, ctx.variantAId]
    );
    assert.strictEqual(finalRaceState.rows[0].order_status, 'cancelled');
    assert.ok(finalRaceState.rows[0].stock_restored_at !== null);
    assert.strictEqual(finalRaceState.rows[0].payment_status, 'succeeded');
    assert.strictEqual(finalRaceState.rows[0].requires_refund_review, true);
    assert.strictEqual(finalRaceState.rows[0].stock_quantity, stockAfterOrder + 2);

    // Scenario 2: Double concurrent cancellation -> only 1 succeeds, stock restored ONCE
    const dupCancelOrder = await createCustomerOrder(
      adminClient,
      ctx.customerId,
      [{ variantId: ctx.variantBId, quantity: 3 }],
      `conc-dup-${suffix}`,
      true
    );
    const stockBPreCancel = (
      await adminClient.query<{ stock_quantity: number }>(
        `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
        [ctx.variantBId]
      )
    ).rows[0].stock_quantity;

    const [dupA, dupB] = await Promise.all([
      runCancel(c1, dupCancelOrder.id, 'First admin cancel'),
      runCancel(c2, dupCancelOrder.id, 'Second admin cancel'),
    ]);
    assert.strictEqual([dupA.ok, dupB.ok].filter(Boolean).length, 1);

    const stockBPostCancel = (
      await adminClient.query<{ stock_quantity: number }>(
        `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
        [ctx.variantBId]
      )
    ).rows[0].stock_quantity;
    assert.strictEqual(stockBPostCancel, stockBPreCancel + 3);

    // Scenario 3: Concurrent admin status transitions ('confirmed' -> 'processing') -> only 1 succeeds
    const transOrder = await createCustomerOrder(
      adminClient,
      ctx.customerId,
      [{ variantId: ctx.variantAId, quantity: 1 }],
      `conc-trans-${suffix}`,
      true
    );
    await adminClient.query('BEGIN');
    const transPaid = await initiateAndVerifyPaidOrder(
      adminClient,
      ctx.customerId,
      transOrder.id,
      100000,
      `conc-trans-${suffix}`
    );
    await adminClient.query('COMMIT');

    const runTransition = async (cl: Client, orderId: string, targetStatus: string, notes: string) => {
      await cl.query('BEGIN');
      try {
        await setAuthActor(cl, ctx.adminId);
        const res = await cl.query<{ order_status: string; history_id: string }>(
          `SELECT order_status, history_id FROM public.admin_transition_order_status($1, $2, NULL, $3)`,
          [orderId, targetStatus, notes]
        );
        await cl.query('COMMIT');
        return { ok: true as const, row: res.rows[0] };
      } catch (err) {
        await cl.query('ROLLBACK').catch(() => {});
        return { ok: false as const, error: err instanceof Error ? err.message : String(err) };
      }
    };

    const [trA, trB] = await Promise.all([
      runTransition(c1, transOrder.id, 'processing', 'Worker 1 start processing'),
      runTransition(c2, transOrder.id, 'processing', 'Worker 2 start processing'),
    ]);
    assert.strictEqual([trA.ok, trB.ok].filter(Boolean).length, 1);

    const transHistCount = await adminClient.query<{ cnt: string; order_status: string }>(
      `SELECT (SELECT COUNT(*)::text FROM public.order_status_history WHERE order_id = $1 AND action_type = 'process') AS cnt,
              (SELECT order_status FROM public.orders WHERE id = $1) AS order_status`,
      [transOrder.id]
    );
    assert.strictEqual(transHistCount.rows[0].cnt, '1');
    assert.strictEqual(transHistCount.rows[0].order_status, 'processing');

    // Scenario 4: Concurrent refund recording on cancelled paid order -> exactly 1 succeeds, 1 rejects cleanly
    await adminClient.query('BEGIN');
    await setAuthActor(adminClient, ctx.adminId);
    await adminClient.query(
      `SELECT * FROM public.admin_transition_order_status($1, 'cancelled', 'Conc refund setup', NULL)`,
      [transOrder.id]
    );
    await resetActor(adminClient);
    await adminClient.query('COMMIT');

    const runRefund = async (cl: Client, paymentId: string, ref: string, notes: string) => {
      await cl.query('BEGIN');
      try {
        await setAuthActor(cl, ctx.adminId);
        const res = await cl.query<{ payment_status: string; history_id: string }>(
          `SELECT payment_status, history_id FROM public.admin_record_payment_refund($1, $2, $3)`,
          [paymentId, ref, notes]
        );
        await cl.query('COMMIT');
        return { ok: true as const, row: res.rows[0] };
      } catch (err) {
        await cl.query('ROLLBACK').catch(() => {});
        return { ok: false as const, error: err instanceof Error ? err.message : String(err) };
      }
    };

    const [refA, refB] = await Promise.all([
      runRefund(c1, transPaid.paymentId, `CHAPA-CREF-A-${suffix}`, 'Concurrent refund attempt A'),
      runRefund(c2, transPaid.paymentId, `CHAPA-CREF-B-${suffix}`, 'Concurrent refund attempt B'),
    ]);
    assert.strictEqual([refA.ok, refB.ok].filter(Boolean).length, 1);

    const finalRefundState = await adminClient.query<{
      payment_status: string;
      requires_refund_review: boolean;
      refund_hist_cnt: string;
    }>(
      `SELECT p.payment_status,
              p.requires_refund_review,
              (SELECT COUNT(*)::text FROM public.order_status_history WHERE order_id = $2 AND action_type = 'refund_recorded') AS refund_hist_cnt
       FROM public.payments p
       WHERE p.id = $1`,
      [transPaid.paymentId, transOrder.id]
    );
    assert.strictEqual(finalRefundState.rows[0].payment_status, 'refunded');
    assert.strictEqual(finalRefundState.rows[0].requires_refund_review, false);
    assert.strictEqual(finalRefundState.rows[0].refund_hist_cnt, '1');

    pass('2-connection concurrency (cancel vs verify, duplicate cancel, status transitions, and refund recording) verified without deadlock or double-restock');
  } finally {
    if (userIds.length > 0) {
      try {
        await adminClient.query('BEGIN');
        await adminClient.query(
          `ALTER TABLE public.order_status_history DISABLE TRIGGER trg_prevent_order_status_history_mutation`
        );
        await adminClient.query(
          `DELETE FROM public.order_status_history
           WHERE admin_id = ANY($1::uuid[])
              OR order_id IN (SELECT id FROM public.orders WHERE customer_id = ANY($1::uuid[]))`,
          [userIds]
        );
        await adminClient.query(
          `ALTER TABLE public.order_status_history ENABLE TRIGGER trg_prevent_order_status_history_mutation`
        );
        await adminClient.query('COMMIT');
      } catch {
        await adminClient.query('ROLLBACK').catch(() => {});
      }
      await adminClient
        .query(`DELETE FROM public.payments WHERE customer_id = ANY($1::uuid[]) OR refunded_by = ANY($1::uuid[])`, [userIds])
        .catch(() => {});
      await adminClient
        .query(
          `DELETE FROM public.order_addresses WHERE order_id IN (SELECT id FROM public.orders WHERE customer_id = ANY($1::uuid[]))`,
          [userIds]
        )
        .catch(() => {});
      await adminClient
        .query(
          `DELETE FROM public.order_items WHERE order_id IN (SELECT id FROM public.orders WHERE customer_id = ANY($1::uuid[]))`,
          [userIds]
        )
        .catch(() => {});
      await adminClient
        .query(`DELETE FROM public.orders WHERE customer_id = ANY($1::uuid[])`, [userIds])
        .catch(() => {});
      await adminClient
        .query(
          `DELETE FROM public.cart_items WHERE cart_id IN (SELECT id FROM public.carts WHERE customer_id = ANY($1::uuid[]))`,
          [userIds]
        )
        .catch(() => {});
      await adminClient
        .query(`DELETE FROM public.carts WHERE customer_id = ANY($1::uuid[])`, [userIds])
        .catch(() => {});
    }
    if (categoryId) {
      await adminClient
        .query(
          `DELETE FROM public.product_variants WHERE product_id IN (SELECT id FROM public.products WHERE category_id = $1)`,
          [categoryId]
        )
        .catch(() => {});
      await adminClient
        .query(`DELETE FROM public.products WHERE category_id = $1`, [categoryId])
        .catch(() => {});
      await adminClient
        .query(`DELETE FROM public.categories WHERE id = $1`, [categoryId])
        .catch(() => {});
    }
    if (userIds.length > 0) {
      await adminClient
        .query(`DELETE FROM public.artisan_profiles WHERE user_id = ANY($1::uuid[])`, [userIds])
        .catch(() => {});
      await adminClient
        .query(`DELETE FROM auth.users WHERE id = ANY($1::uuid[])`, [userIds])
        .catch(() => {});
    }
    await c1.end().catch(() => {});
    await c2.end().catch(() => {});
    await adminClient.end().catch(() => {});
  }
}

runTests().catch((err) => {
  console.error(
    'Migration 019 test suite failed:',
    err instanceof Error ? err.message : err
  );
  process.exit(1);
});
