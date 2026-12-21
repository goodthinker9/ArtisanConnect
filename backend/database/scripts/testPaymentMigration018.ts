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
  await client.query('SAVEPOINT sp_expect_err_018');
  try {
    await fn();
  } catch (err) {
    await client.query('ROLLBACK TO SAVEPOINT sp_expect_err_018');
    await client.query('RELEASE SAVEPOINT sp_expect_err_018');
    if (expectedPattern) {
      const msg = err instanceof Error ? err.message : String(err);
      assert.match(msg, expectedPattern, `[${label}] unexpected error message: ${msg}`);
    }
    return;
  }
  await client.query('RELEASE SAVEPOINT sp_expect_err_018');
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
  await client.query(`SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true)`);
}

async function resetActor(client: Client): Promise<void> {
  await client.query(`RESET ROLE`);
  await client.query(`SELECT set_config('request.jwt.claims', '', true)`);
}

interface SeededOrderContext {
  artisanUserId: string;
  customerAId: string;
  customerBId: string;
  suspendedCustId: string;
  categoryId: string;
  variantId: string;
}

async function seedCustomersAndCatalog(
  client: Client,
  suffix: string
): Promise<SeededOrderContext> {
  const artisanUserId = crypto.randomUUID();
  const customerAId = crypto.randomUUID();
  const customerBId = crypto.randomUUID();
  const suspendedCustId = crypto.randomUUID();

  for (const [id, email, name] of [
    [artisanUserId, `mig018-art-${suffix}@local.test`, 'Mig018 Artisan'],
    [customerAId, `mig018-ca-${suffix}@local.test`, 'Mig018 Customer A'],
    [customerBId, `mig018-cb-${suffix}@local.test`, 'Mig018 Customer B'],
    [suspendedCustId, `mig018-susp-${suffix}@local.test`, 'Mig018 Suspended'],
  ]) {
    await client.query(
      `INSERT INTO auth.users (id, email, raw_user_meta_data, aud, role)
       VALUES ($1, $2, jsonb_build_object('full_name', $3::text), 'authenticated', 'authenticated')`,
      [id, email, name]
    );
  }

  await client.query(`UPDATE public.users SET role = 'artisan' WHERE id = $1`, [artisanUserId]);
  await client.query(`UPDATE public.users SET account_status = 'suspended' WHERE id = $1`, [
    suspendedCustId,
  ]);
  await client.query(
    `UPDATE public.users SET phone_number = '+251911223344' WHERE id = $1`,
    [customerAId]
  );

  const apRes = await client.query<{ id: string }>(
    `INSERT INTO public.artisan_profiles (
       user_id, business_name, slug, craft_specialty, region, city,
       verification_status, is_accepting_orders, verified_at
     )
     VALUES ($1, $2, $3, 'Weaving', 'Addis Ababa', 'Bole', 'approved', TRUE, now())
     RETURNING id`,
    [artisanUserId, `Mig018 Shop ${suffix}`, `mig018-shop-${suffix}`]
  );

  const catRes = await client.query<{ id: string }>(
    `INSERT INTO public.categories (name, slug, is_active, display_order)
     VALUES ($1, $2, TRUE, 992) RETURNING id`,
    [`Mig018 Category ${suffix}`, `mig018-cat-${suffix}`]
  );
  const categoryId = catRes.rows[0].id;

  const prodRes = await client.query<{ id: string }>(
    `INSERT INTO public.products (
       artisan_profile_id, category_id, name, slug, description,
       base_price_etb, origin_region, status, published_at
     )
     VALUES ($1, $2, $3, $4, 'Test payment item', 1250.50, 'Addis Ababa', 'published', now())
     RETURNING id`,
    [apRes.rows[0].id, categoryId, `Mig018 Shawl ${suffix}`, `mig018-shawl-${suffix}`]
  );

  const varRes = await client.query<{ id: string }>(
    `UPDATE public.product_variants
     SET price_etb = 1250.50, stock_quantity = 50, is_available = TRUE
     WHERE product_id = $1 AND is_default = TRUE
     RETURNING id`,
    [prodRes.rows[0].id]
  );

  return {
    artisanUserId,
    customerAId,
    customerBId,
    suspendedCustId,
    categoryId,
    variantId: varRes.rows[0].id,
  };
}

async function createPendingOrderForCustomer(
  client: Client,
  customerId: string,
  variantId: string,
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
    await client.query(
      `INSERT INTO public.cart_items (cart_id, product_variant_id, quantity) VALUES ($1, $2, 1)`,
      [cartRes.rows[0].id, variantId]
    );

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
          recipient_name: 'Payment Buyer',
          phone_number: '+251911223344',
          region: 'Addis Ababa',
          city: 'Bole',
          street_address: 'Cameroon Street 42',
        }),
        `ord-${suffix}-${crypto.randomBytes(3).toString('hex')}`,
      ]
    );
    await resetActor(client);
    if (wrapTransaction) {
      await client.query('COMMIT');
    }
    return orderRes.rows[0];
  } catch (err) {
    if (wrapTransaction) {
      await client.query('ROLLBACK').catch(() => {});
    }
    throw err;
  }
}

async function runPaymentMigration018Tests(): Promise<void> {
  const migrationPath = path.resolve(
    __dirname,
    '../migrations/018_chapa_payments_rpc_and_guards.sql'
  );
  const migrationSql = fs.readFileSync(migrationPath, 'utf8');

  const client = createDirectClient();
  await client.connect();

  const pass = (label: string) => console.log(`[PASS] ${label}`);

  let isPermanentlyApplied = false;
  try {
    const migCheck = await client.query<{ version: string }>(
      `SELECT version FROM public.schema_migrations WHERE version = '018_chapa_payments_rpc_and_guards.sql'`
    );
    isPermanentlyApplied = migCheck.rows.length > 0;

    await client.query('BEGIN');

    if (!isPermanentlyApplied) {
      await client.query(migrationSql);
      pass('Migration 018 SQL executes cleanly inside validation transaction');
    } else {
      pass('Migration 018 already applied in schema_migrations');
    }

    // Verify RPC existence, SECURITY DEFINER, search_path=public, and exact EXECUTE grants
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
         to_regprocedure('public.initiate_order_payment(uuid, text)'),
         to_regprocedure('public.record_verified_payment_result(text, text, bigint, text, text, boolean, timestamptz, text, jsonb, uuid)')
       )
       ORDER BY p.proname`
    );
    assert.strictEqual(fnRes.rows.length, 2, 'Expected both payment RPC functions to exist');
    const initFn = fnRes.rows.find((r) => r.proname === 'initiate_order_payment')!;
    const verifyFn = fnRes.rows.find((r) => r.proname === 'record_verified_payment_result')!;

    assert.strictEqual(initFn.prosecdef, true);
    assert.deepStrictEqual(initFn.proconfig, ['search_path=public']);
    assert.strictEqual(initFn.anon_exec, false);
    assert.strictEqual(initFn.auth_exec, true);
    assert.strictEqual(initFn.service_exec, true);

    assert.strictEqual(verifyFn.prosecdef, true);
    assert.deepStrictEqual(verifyFn.proconfig, ['search_path=public']);
    assert.strictEqual(verifyFn.anon_exec, false);
    assert.strictEqual(verifyFn.auth_exec, false);
    assert.strictEqual(verifyFn.service_exec, true);
    pass('RPC security settings (SECURITY DEFINER, search_path=public) and least-privilege grants verified');

    const suffix = crypto.randomBytes(4).toString('hex');
    const ctx = await seedCustomersAndCatalog(client, suffix);
    const order1 = await createPendingOrderForCustomer(client, ctx.customerAId, ctx.variantId, `${suffix}-1`);
    assert.strictEqual(order1.total_etb, '1250.50');

    // Test 17: Unauthorized roles cannot execute privileged verification function, mutate payments, or read raw payload
    await setAnonActor(client);
    await expectSqlError(client, 'anon cannot initiate payment', /permission denied/, () =>
      client.query(`SELECT * FROM public.initiate_order_payment($1, 'anon-k')`, [order1.id])
    );
    await expectSqlError(client, 'anon cannot execute record_verified_payment_result', /permission denied/, () =>
      client.query(
        `SELECT * FROM public.record_verified_payment_result('ACP-NONEXISTENT', 'succeeded', 125050, 'ETB', 'CHAPA-1', TRUE)`
      )
    );
    await resetActor(client);

    await setAuthActor(client, ctx.customerAId);
    await expectSqlError(client, 'authenticated cannot execute record_verified_payment_result', /permission denied/, () =>
      client.query(
        `SELECT * FROM public.record_verified_payment_result('ACP-NONEXISTENT', 'succeeded', 125050, 'ETB', 'CHAPA-1', TRUE)`
      )
    );
    await expectSqlError(client, 'authenticated cannot select raw_verification_payload', /permission denied/, () =>
      client.query(`SELECT raw_verification_payload FROM public.payments WHERE order_id = $1`, [order1.id])
    );
    await expectSqlError(client, 'authenticated customer cannot directly insert payment row', /row-level security/, () =>
      client.query(
        `INSERT INTO public.payments (order_id, customer_id, provider, tx_ref, amount_etb, payment_status)
         VALUES ($1, $2, 'chapa', 'DIRECT-HACK-1', 1250.50, 'initiated')`,
        [order1.id, ctx.customerAId]
      )
    );
    await resetActor(client);
    pass('Test 17: Unauthorized roles blocked from record_verified_payment_result, raw payload, and direct payment writes');

    // Test 2 & Test 3: Ownership, role, inactive status, and missing auth.uid() guards
    await setAuthActor(client, null);
    await expectSqlError(client, 'missing auth.uid() rejected', /Authentication is required/, () =>
      client.query(`SELECT * FROM public.initiate_order_payment($1, 'nosub')`, [order1.id])
    );
    await resetActor(client);

    await setAuthActor(client, ctx.customerBId);
    await expectSqlError(client, 'Test 2: other customer rejected', /Order not found for customer/, () =>
      client.query(`SELECT * FROM public.initiate_order_payment($1, 'other-cust')`, [order1.id])
    );
    await resetActor(client);

    await setAuthActor(client, ctx.suspendedCustId);
    await expectSqlError(client, 'Test 3a: inactive customer rejected', /Account is suspended/, () =>
      client.query(`SELECT * FROM public.initiate_order_payment($1, 'susp-cust')`, [order1.id])
    );
    await resetActor(client);

    await setAuthActor(client, ctx.artisanUserId);
    await expectSqlError(client, 'Test 3b: non-customer role rejected', /Only customer accounts/, () =>
      client.query(`SELECT * FROM public.initiate_order_payment($1, 'art-role')`, [order1.id])
    );
    await resetActor(client);
    pass('Tests 2 & 3: Cross-customer, inactive customer, artisan role, and missing auth.uid() rejections verified');

    // Test 1 & Test 5: Valid initiation + Chapa v2 <= 20 char tx_ref + same-key idempotency replay
    await setAuthActor(client, ctx.customerAId);
    const initRes1 = await client.query<{
      payment_id: string;
      order_id: string;
      order_reference: string;
      tx_ref: string;
      provider: string;
      amount_etb: string;
      amount_minor: string;
      currency: string;
      payment_status: string;
      idempotency_key: string | null;
      is_replay: boolean;
      customer_email: string;
    }>(`SELECT * FROM public.initiate_order_payment($1, 'pay-idem-1')`, [order1.id]);
    assert.strictEqual(initRes1.rows.length, 1);
    const attempt1 = initRes1.rows[0];
    assert.strictEqual(attempt1.order_id, order1.id);
    assert.strictEqual(attempt1.order_reference, order1.order_reference);
    assert.strictEqual(attempt1.provider, 'chapa');
    assert.strictEqual(attempt1.amount_etb, '1250.50');
    assert.strictEqual(Number(attempt1.amount_minor), 125050);
    assert.strictEqual(attempt1.currency, 'ETB');
    assert.strictEqual(attempt1.payment_status, 'initiated');
    assert.strictEqual(attempt1.idempotency_key, 'pay-idem-1');
    assert.strictEqual(attempt1.is_replay, false);
    assert.ok(attempt1.tx_ref.length <= 20, `tx_ref exceeded 20 chars: ${attempt1.tx_ref}`);
    assert.match(attempt1.tx_ref, /^ACP-[A-Z0-9]{16}$/);

    // Same idempotency key returns identical row with is_replay = true
    const replayRes1 = await client.query<{
      payment_id: string;
      tx_ref: string;
      is_replay: boolean;
    }>(`SELECT payment_id, tx_ref, is_replay FROM public.initiate_order_payment($1, 'pay-idem-1')`, [
      order1.id,
    ]);
    assert.strictEqual(replayRes1.rows[0]?.payment_id, attempt1.payment_id);
    assert.strictEqual(replayRes1.rows[0]?.tx_ref, attempt1.tx_ref);
    assert.strictEqual(replayRes1.rows[0]?.is_replay, true);

    // Different key while attempt1 is active ('initiated') is blocked
    await expectSqlError(
      client,
      'different key blocked while active attempt exists',
      /active payment attempt/i,
      () => client.query(`SELECT * FROM public.initiate_order_payment($1, 'pay-idem-conflict')`, [order1.id])
    );

    // Customer CAN select safe columns on own payment row via RLS
    const custSelectRes = await client.query<{ id: string; requires_refund_review: boolean }>(
      `SELECT id, requires_refund_review FROM public.payments WHERE order_id = $1`,
      [order1.id]
    );
    assert.strictEqual(custSelectRes.rows.length, 1);
    assert.strictEqual(custSelectRes.rows[0]?.requires_refund_review, false);
    await resetActor(client);
    pass('Tests 1 & 5: Valid Chapa v2 initiation, <=20-char tx_ref, authoritative total, and same-key replay verified');

    // Tests 9, 10, 11, 12: Verification input & server-verification guards
    await setServiceRoleActor(client);
    await expectSqlError(client, 'Test 9a: unknown tx_ref rejected', /Payment not found/, () =>
      client.query(
        `SELECT * FROM public.record_verified_payment_result('ACP-DOESNOTEXIST99', 'succeeded', 125050, 'ETB', 'CHAPA-X1', TRUE)`
      )
    );
    await expectSqlError(client, 'Test 9b: blank tx_ref rejected', /required/, () =>
      client.query(
        `SELECT * FROM public.record_verified_payment_result('   ', 'succeeded', 125050, 'ETB', 'CHAPA-X2', TRUE)`
      )
    );
    await expectSqlError(client, 'Test 9c: wrong expected_order_id rejected', /does not belong/, () =>
      client.query(
        `SELECT * FROM public.record_verified_payment_result($1, 'succeeded', 125050, 'ETB', 'CHAPA-X3', TRUE, NULL, NULL, '{}'::jsonb, $2)`,
        [attempt1.tx_ref, crypto.randomUUID()]
      )
    );
    await expectSqlError(client, 'Test 10: wrong minor-unit amount rejected', /Verified amount mismatch/, () =>
      client.query(
        `SELECT * FROM public.record_verified_payment_result($1, 'succeeded', 125049, 'ETB', 'CHAPA-X4', TRUE)`,
        [attempt1.tx_ref]
      )
    );
    await expectSqlError(client, 'Test 11: wrong currency rejected', /Currency mismatch/, () =>
      client.query(
        `SELECT * FROM public.record_verified_payment_result($1, 'succeeded', 125050, 'USD', 'CHAPA-X5', TRUE)`,
        [attempt1.tx_ref]
      )
    );
    await expectSqlError(client, 'Test 12: unverified payment cannot succeed', /Unverified payment/, () =>
      client.query(
        `SELECT * FROM public.record_verified_payment_result($1, 'succeeded', 125050, 'ETB', 'CHAPA-X6', FALSE)`,
        [attempt1.tx_ref]
      )
    );

    // Mark attempt1 pending then failed, verifying order stays pending so retry works (Test 6)
    const pendRes = await client.query<{ payment_status: string; outcome: string }>(
      `SELECT payment_status, outcome FROM public.record_verified_payment_result($1, 'pending', 125050, 'ETB', 'CHAPA-PEND-1', TRUE, NULL, NULL, '{"status":"PENDING"}'::jsonb)`,
      [attempt1.tx_ref]
    );
    assert.strictEqual(pendRes.rows[0]?.payment_status, 'pending');
    assert.strictEqual(pendRes.rows[0]?.outcome, 'pending');

    const failRes = await client.query<{
      payment_status: string;
      order_status: string;
      outcome: string;
    }>(
      `SELECT payment_status, order_status, outcome FROM public.record_verified_payment_result($1, 'failed', 125050, 'ETB', 'CHAPA-FAIL-1', TRUE, NULL, 'Insufficient funds', '{"status":"FAILED"}'::jsonb)`,
      [attempt1.tx_ref]
    );
    assert.strictEqual(failRes.rows[0]?.payment_status, 'failed');
    assert.strictEqual(failRes.rows[0]?.order_status, 'pending');
    assert.strictEqual(failRes.rows[0]?.outcome, 'failed');
    await resetActor(client);
    pass('Tests 9, 10, 11 & 12: Invalid ref, amount mismatch, currency mismatch, and unverified success rejected');

    // Test 6: Different retry key creates new attempt after failure; also test retry after cancellation
    await setAuthActor(client, ctx.customerAId);
    const retryRes = await client.query<{
      payment_id: string;
      tx_ref: string;
      is_replay: boolean;
    }>(`SELECT payment_id, tx_ref, is_replay FROM public.initiate_order_payment($1, 'pay-idem-2')`, [
      order1.id,
    ]);
    const attempt2 = retryRes.rows[0];
    assert.notStrictEqual(attempt2.payment_id, attempt1.payment_id);
    assert.notStrictEqual(attempt2.tx_ref, attempt1.tx_ref);
    assert.strictEqual(attempt2.is_replay, false);
    await resetActor(client);

    await setServiceRoleActor(client);
    const cancelAttemptRes = await client.query<{ payment_status: string; order_status: string }>(
      `SELECT payment_status, order_status FROM public.record_verified_payment_result($1, 'cancelled', 125050, 'ETB', 'CHAPA-CANC-2', TRUE, NULL, 'Customer closed checkout', '{"status":"CANCELLED"}'::jsonb)`,
      [attempt2.tx_ref]
    );
    assert.strictEqual(cancelAttemptRes.rows[0]?.payment_status, 'cancelled');
    assert.strictEqual(cancelAttemptRes.rows[0]?.order_status, 'pending');
    await resetActor(client);

    await setAuthActor(client, ctx.customerAId);
    const retryAfterCancelRes = await client.query<{
      payment_id: string;
      tx_ref: string;
      is_replay: boolean;
    }>(`SELECT payment_id, tx_ref, is_replay FROM public.initiate_order_payment($1, 'pay-idem-3')`, [
      order1.id,
    ]);
    const attempt3 = retryAfterCancelRes.rows[0];
    assert.notStrictEqual(attempt3.payment_id, attempt2.payment_id);
    assert.strictEqual(attempt3.is_replay, false);
    await resetActor(client);
    pass('Test 6: Retry with new idempotency key succeeds after both failed and cancelled attempts');

    // Tests 13, 14, 15, 8 & 4: Verified success confirms order atomically, idempotent replay, failed cannot overwrite, already-paid blocked
    await setServiceRoleActor(client);
    const fixedVerifyTime = '2026-12-20T19:00:00.000Z';
    const rawSuccessPayload = {
      status: 'SUCCESS',
      chapa_reference: 'CHAPA-OK-3',
      merchant_reference: attempt3.tx_ref,
      amount: 125050,
      currency: 'ETB',
    };
    const okRes = await client.query<{
      payment_id: string;
      order_status: string;
      payment_status: string;
      is_server_verified: boolean;
      verified_at: string;
      provider_reference: string;
      requires_refund_review: boolean;
      outcome: string;
    }>(
      `SELECT payment_id, order_status, payment_status, is_server_verified, verified_at::text, provider_reference, requires_refund_review, outcome
       FROM public.record_verified_payment_result($1, 'succeeded', 125050, 'ETB', 'CHAPA-OK-3', TRUE, $2::timestamptz, NULL, $3::jsonb, $4)`,
      [attempt3.tx_ref, fixedVerifyTime, JSON.stringify(rawSuccessPayload), order1.id]
    );
    assert.strictEqual(okRes.rows[0]?.payment_status, 'succeeded');
    assert.strictEqual(okRes.rows[0]?.order_status, 'confirmed');
    assert.strictEqual(okRes.rows[0]?.is_server_verified, true);
    assert.strictEqual(okRes.rows[0]?.provider_reference, 'CHAPA-OK-3');
    assert.strictEqual(okRes.rows[0]?.requires_refund_review, false);
    assert.strictEqual(okRes.rows[0]?.outcome, 'confirmed');
    const firstVerifiedAt = okRes.rows[0].verified_at;

    // Test 14: Repeated verification is idempotent (preserves verified_at, even after order advances to 'processing')
    await resetActor(client);
    await client.query(`UPDATE public.orders SET order_status = 'processing' WHERE id = $1`, [order1.id]);
    await setServiceRoleActor(client);
    const repeatOkRes = await client.query<{
      order_status: string;
      payment_status: string;
      verified_at: string;
      outcome: string;
    }>(
      `SELECT order_status, payment_status, verified_at::text, outcome
       FROM public.record_verified_payment_result($1, 'succeeded', 125050, 'ETB', 'CHAPA-OK-3', TRUE)`,
      [attempt3.tx_ref]
    );
    assert.strictEqual(repeatOkRes.rows[0]?.payment_status, 'succeeded');
    assert.strictEqual(repeatOkRes.rows[0]?.order_status, 'processing');
    assert.strictEqual(repeatOkRes.rows[0]?.verified_at, firstVerifiedAt);
    assert.strictEqual(repeatOkRes.rows[0]?.outcome, 'already_verified');

    // Conflicting provider_reference on already-verified payment rejected
    await expectSqlError(client, 'conflicting provider_reference rejected', /Provider reference mismatch/, () =>
      client.query(
        `SELECT * FROM public.record_verified_payment_result($1, 'succeeded', 125050, 'ETB', 'CHAPA-TAMPER', TRUE)`,
        [attempt3.tx_ref]
      )
    );

    // Test 15: Failed / pending / cancelled verification cannot overwrite success
    const lateFailRes = await client.query<{
      payment_status: string;
      is_server_verified: boolean;
      order_status: string;
      outcome: string;
    }>(
      `SELECT payment_status, is_server_verified, order_status, outcome
       FROM public.record_verified_payment_result($1, 'failed', 125050, 'ETB', 'CHAPA-OK-3', TRUE, NULL, 'Late failure webhook')`,
      [attempt3.tx_ref]
    );
    assert.strictEqual(lateFailRes.rows[0]?.payment_status, 'succeeded');
    assert.strictEqual(lateFailRes.rows[0]?.is_server_verified, true);
    assert.strictEqual(lateFailRes.rows[0]?.order_status, 'processing');
    assert.strictEqual(lateFailRes.rows[0]?.outcome, 'preserved_existing_success');

    // Test 8: Earlier attempt on the same already-paid order cannot also succeed; duplicate provider_reference rejected
    await expectSqlError(client, 'Test 8a: second attempt on already-paid order cannot succeed', /already has a verified successful payment/, () =>
      client.query(
        `SELECT * FROM public.record_verified_payment_result($1, 'succeeded', 125050, 'ETB', 'CHAPA-DUP-ORDER', TRUE)`,
        [attempt1.tx_ref]
      )
    );
    await resetActor(client);

    await setAuthActor(client, ctx.customerAId);
    await expectSqlError(client, 'Test 8b: initiate rejected on already-paid order', /already been paid/, () =>
      client.query(`SELECT * FROM public.initiate_order_payment($1, 'pay-idem-4')`, [order1.id])
    );
    await resetActor(client);
    pass('Tests 8, 13, 14 & 15: Atomic order confirmation, idempotent verify, failed-cannot-overwrite, and double-pay guard verified');

    // Test 4 & Test 8c: Non-pending orders cannot be paid & duplicate provider_reference on another order rejected
    const order2 = await createPendingOrderForCustomer(client, ctx.customerAId, ctx.variantId, `${suffix}-2`);
    for (const badStatus of ['confirmed', 'processing', 'shipped', 'delivered', 'cancelled']) {
      await client.query(`UPDATE public.orders SET order_status = $2 WHERE id = $1`, [order2.id, badStatus]);
      await setAuthActor(client, ctx.customerAId);
      await expectSqlError(client, `Test 4: non-pending (${badStatus}) blocked`, /not eligible for payment/, () =>
        client.query(`SELECT * FROM public.initiate_order_payment($1, $2)`, [order2.id, `bad-${badStatus}`])
      );
      await resetActor(client);
    }
    await client.query(`UPDATE public.orders SET order_status = 'pending' WHERE id = $1`, [order2.id]);
    await setAuthActor(client, ctx.customerAId);
    const o2Init = await client.query<{ tx_ref: string }>(
      `SELECT tx_ref FROM public.initiate_order_payment($1, 'o2-k1')`,
      [order2.id]
    );
    await resetActor(client);

    // Reusing order1's CHAPA-OK-3 provider_reference on order2 must fail uq_payments_provider_reference
    await setServiceRoleActor(client);
    await expectSqlError(client, 'Test 8c: duplicate provider_reference rejected', /uq_payments_provider_reference/, () =>
      client.query(
        `SELECT * FROM public.record_verified_payment_result($1, 'succeeded', 125050, 'ETB', 'CHAPA-OK-3', TRUE)`,
        [o2Init.rows[0].tx_ref]
      )
    );
    await resetActor(client);
    pass('Tests 4 & 8c: Non-pending orders blocked and provider_reference uniqueness enforced across orders');

    // Test 16: Cancelled order receiving late verified success flags requires_refund_review without confirming order
    await client.query(
      `UPDATE public.orders
       SET order_status = 'cancelled', cancellation_reason = 'Buyer cancelled before webhook', cancelled_at = now()
       WHERE id = $1`,
      [order2.id]
    );
    await setServiceRoleActor(client);
    const lateCancelSuccess = await client.query<{
      order_status: string;
      payment_status: string;
      is_server_verified: boolean;
      requires_refund_review: boolean;
      refund_review_reason: string | null;
      outcome: string;
    }>(
      `SELECT order_status, payment_status, is_server_verified, requires_refund_review, refund_review_reason, outcome
       FROM public.record_verified_payment_result($1, 'succeeded', 125050, 'ETB', 'CHAPA-LATE-CANCEL-1', TRUE, NULL, NULL, '{"event":"payment.success"}'::jsonb)`,
      [o2Init.rows[0].tx_ref]
    );
    assert.strictEqual(lateCancelSuccess.rows[0]?.order_status, 'cancelled');
    assert.strictEqual(lateCancelSuccess.rows[0]?.payment_status, 'succeeded');
    assert.strictEqual(lateCancelSuccess.rows[0]?.is_server_verified, true);
    assert.strictEqual(lateCancelSuccess.rows[0]?.requires_refund_review, true);
    assert.ok(lateCancelSuccess.rows[0]?.refund_review_reason);
    assert.strictEqual(lateCancelSuccess.rows[0]?.outcome, 'flagged_for_refund_review');

    // Repeated verification on cancelled order stays cancelled + flagged idempotently
    const lateCancelRepeat = await client.query<{
      order_status: string;
      requires_refund_review: boolean;
      outcome: string;
    }>(
      `SELECT order_status, requires_refund_review, outcome
       FROM public.record_verified_payment_result($1, 'succeeded', 125050, 'ETB', 'CHAPA-LATE-CANCEL-1', TRUE)`,
      [o2Init.rows[0].tx_ref]
    );
    assert.strictEqual(lateCancelRepeat.rows[0]?.order_status, 'cancelled');
    assert.strictEqual(lateCancelRepeat.rows[0]?.requires_refund_review, true);
    assert.strictEqual(lateCancelRepeat.rows[0]?.outcome, 'already_verified_refund_review');
    await resetActor(client);
    pass('Test 16: Cancelled-order late verified success flagged for refund review without confirming order');

    await client.query('ROLLBACK');
    console.log('\nRolled back single-connection validation transaction cleanly (zero test rows persisted).');

    if (!isPermanentlyApplied) {
      console.log(
        '[INFO] Skipping multi-connection concurrency tests (#7, #18) until migration 018 is applied.'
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
    const ctx = await seedCustomersAndCatalog(adminClient, `conc-${suffix}`);
    userIds = [ctx.artisanUserId, ctx.customerAId, ctx.customerBId, ctx.suspendedCustId];
    categoryId = ctx.categoryId;

    // Test 7a: Concurrent initiation with SAME idempotency_key -> exactly 1 payment row, both return same payment_id/tx_ref
    const orderSameKey = await createPendingOrderForCustomer(
      adminClient,
      ctx.customerAId,
      ctx.variantId,
      `conc-same-${suffix}`,
      true
    );

    const callInitiate = async (cl: Client, orderId: string, idemKey: string) => {
      await cl.query('BEGIN');
      try {
        await setAuthActor(cl, ctx.customerAId);
        const res = await cl.query<{ payment_id: string; tx_ref: string; is_replay: boolean }>(
          `SELECT payment_id, tx_ref, is_replay FROM public.initiate_order_payment($1, $2)`,
          [orderId, idemKey]
        );
        await cl.query('COMMIT');
        return { ok: true as const, row: res.rows[0] };
      } catch (err) {
        await cl.query('ROLLBACK').catch(() => {});
        return { ok: false as const, error: err instanceof Error ? err.message : String(err) };
      }
    };

    const [sameA, sameB] = await Promise.all([
      callInitiate(c1, orderSameKey.id, `conc-key-same-${suffix}`),
      callInitiate(c2, orderSameKey.id, `conc-key-same-${suffix}`),
    ]);
    assert.strictEqual(sameA.ok, true);
    assert.strictEqual(sameB.ok, true);
    if (sameA.ok && sameB.ok) {
      assert.strictEqual(sameA.row.payment_id, sameB.row.payment_id);
      assert.strictEqual(sameA.row.tx_ref, sameB.row.tx_ref);
      assert.strictEqual([sameA.row.is_replay, sameB.row.is_replay].filter(Boolean).length, 1);
    }
    const sameCount = await adminClient.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM public.payments WHERE order_id = $1`,
      [orderSameKey.id]
    );
    assert.strictEqual(sameCount.rows[0]?.cnt, '1');

    // Test 7b: Concurrent initiation with DIFFERENT idempotency_keys -> exactly 1 succeeds, 1 rejected, 1 active row
    const orderDiffKey = await createPendingOrderForCustomer(
      adminClient,
      ctx.customerAId,
      ctx.variantId,
      `conc-diff-${suffix}`,
      true
    );
    const [diffA, diffB] = await Promise.all([
      callInitiate(c1, orderDiffKey.id, `conc-key-1-${suffix}`),
      callInitiate(c2, orderDiffKey.id, `conc-key-2-${suffix}`),
    ]);
    assert.strictEqual([diffA.ok, diffB.ok].filter(Boolean).length, 1);
    const diffCount = await adminClient.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM public.payments WHERE order_id = $1 AND payment_status IN ('initiated', 'pending')`,
      [orderDiffKey.id]
    );
    assert.strictEqual(diffCount.rows[0]?.cnt, '1');
    pass('Test 7 (2-connection concurrency): Concurrent initiations cannot create duplicate active attempts');

    // Test 18a: Concurrent verification requests with 'succeeded' on same tx_ref -> consistent confirmed state
    const winnerTxRef = sameA.ok ? sameA.row.tx_ref : '';
    const callVerify = async (
      cl: Client,
      txRef: string,
      status: 'succeeded' | 'failed',
      providerRef: string
    ) => {
      await cl.query('BEGIN');
      try {
        await setServiceRoleActor(cl);
        const res = await cl.query<{
          payment_status: string;
          order_status: string;
          outcome: string;
        }>(
          `SELECT payment_status, order_status, outcome
           FROM public.record_verified_payment_result($1, $2, 125050, 'ETB', $3, TRUE)`,
          [txRef, status, providerRef]
        );
        await cl.query('COMMIT');
        return { ok: true as const, row: res.rows[0] };
      } catch (err) {
        await cl.query('ROLLBACK').catch(() => {});
        return { ok: false as const, error: err instanceof Error ? err.message : String(err) };
      }
    };

    const [v1, v2] = await Promise.all([
      callVerify(c1, winnerTxRef, 'succeeded', `CHAPA-CONC-OK-${suffix}`),
      callVerify(c2, winnerTxRef, 'succeeded', `CHAPA-CONC-OK-${suffix}`),
    ]);
    assert.strictEqual(v1.ok, true);
    assert.strictEqual(v2.ok, true);
    if (v1.ok && v2.ok) {
      assert.strictEqual(v1.row.payment_status, 'succeeded');
      assert.strictEqual(v2.row.payment_status, 'succeeded');
      assert.strictEqual(v1.row.order_status, 'confirmed');
      assert.strictEqual(v2.row.order_status, 'confirmed');
      const outcomes = [v1.row.outcome, v2.row.outcome].sort();
      assert.deepStrictEqual(outcomes, ['already_verified', 'confirmed']);
    }

    // Test 18b: Concurrent 'succeeded' vs 'failed' verification on orderDiffKey
    const diffTxRef = diffA.ok ? diffA.row.tx_ref : diffB.ok ? diffB.row.tx_ref : '';
    const [raceSuccess, raceFail] = await Promise.all([
      callVerify(c1, diffTxRef, 'succeeded', `CHAPA-RACE-OK-${suffix}`),
      callVerify(c2, diffTxRef, 'failed', `CHAPA-RACE-OK-${suffix}`),
    ]);
    assert.strictEqual(raceSuccess.ok, true);
    assert.strictEqual(raceFail.ok, true);

    const finalDiffState = await adminClient.query<{
      payment_status: string;
      is_server_verified: boolean;
      order_status: string;
    }>(
      `SELECT p.payment_status, p.is_server_verified, o.order_status
       FROM public.payments p
       JOIN public.orders o ON o.id = p.order_id
       WHERE p.tx_ref = $1`,
      [diffTxRef]
    );
    const s = finalDiffState.rows[0];
    // Either success ran first and failure preserved success, or failure ran first and verified success confirmed order.
    assert.strictEqual(s.payment_status, 'succeeded');
    assert.strictEqual(s.is_server_verified, true);
    assert.strictEqual(s.order_status, 'confirmed');
    pass('Test 18 (2-connection concurrency): Concurrent verifications yield deterministic confirmed state without duplicate success');
  } finally {
    await adminClient
      .query(`DELETE FROM public.payments WHERE customer_id = ANY($1::uuid[])`, [userIds])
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

runPaymentMigration018Tests().catch((err) => {
  console.error(
    'Payment migration 018 test suite failed:',
    err instanceof Error ? err.message : err
  );
  process.exit(1);
});
