import assert from 'assert';
import crypto from 'crypto';
import http from 'http';
import { AddressInfo } from 'net';

import { createDirectClient } from '../../database/scripts/dbClient';
import { createApp } from '../app';
import { pool } from '../config/db';
import {
  createChapaClient,
  FetchLike,
} from '../modules/payments/chapa.client';
import {
  apiRequest,
  createAndSignInSupabaseUser,
  deleteSupabaseUser,
} from './testHelpers';

export async function runPhase3AdminPaymentsTests(
  closePool = false
): Promise<void> {
  const suffix = crypto.randomBytes(4).toString('hex');
  const createdUserIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const directClient = createDirectClient();

  const pass = (label: string) => console.log(`[PASS] ${label}`);

  const testPrivateKey = `CHASECK_ADMIN_TEST_${suffix}`;
  const rawPayloadSentinel = `RAW_ADMIN_SENSITIVE_TOKEN_${suffix}`;

  const verifyScenariosByTxRef = new Map<string, Array<Record<string, any>>>();
  const defaultVerifyFallback = new Map<string, Record<string, any>>();
  const verifyCalls: string[] = [];

  const mockFetch: FetchLike = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = (init?.method ?? 'GET').toUpperCase();
    const headersObj = (init?.headers ?? {}) as Record<string, string>;

    assert.strictEqual(
      headersObj.Authorization,
      `Bearer ${testPrivateKey}`,
      'Expected Chapa Authorization Bearer header'
    );

    const verifyMatch = new RegExp('/payments/([^/]+)/verify$').exec(url);
    if (method === 'GET' && verifyMatch) {
      const txRef = decodeURIComponent(verifyMatch[1]);
      verifyCalls.push(txRef);

      const queue = verifyScenariosByTxRef.get(txRef);
      const scenario =
        queue && queue.length > 0
          ? queue.shift()!
          : defaultVerifyFallback.get(txRef);

      if (!scenario) {
        return new Response(
          JSON.stringify({ status: 'failed', message: 'Not found' }),
          { status: 404, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (scenario.kind === 'timeout') {
        await new Promise((_resolve, reject) => {
          const onAbort = () => {
            const abortErr = new Error('The operation was aborted');
            abortErr.name = 'AbortError';
            reject(abortErr);
          };
          if (init?.signal?.aborted) {
            onAbort();
            return;
          }
          init?.signal?.addEventListener('abort', onAbort, { once: true });
        });
      }

      if (scenario.kind === 'verify_response') {
        return new Response(JSON.stringify(scenario.body), {
          status: scenario.status ?? 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    throw new Error(`Unexpected mocked Chapa fetch call: ${method} ${url}`);
  };

  const mockChapaClient = createChapaClient({
    privateKey: testPrivateKey,
    timeoutMs: 80,
    fetchImpl: mockFetch,
  });

  const app = createApp({
    paymentsDeps: {
      chapaClient: mockChapaClient,
    },
  });

  const server: http.Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const unconfiguredApp = createApp({
    paymentsDeps: {
      chapaClient: createChapaClient({ privateKey: '' }),
    },
  });
  const unconfiguredServer: http.Server = await new Promise((resolve) => {
    const s = unconfiguredApp.listen(0, '127.0.0.1', () => resolve(s));
  });
  const unconfiguredBaseUrl = `http://127.0.0.1:${(unconfiguredServer.address() as AddressInfo).port}`;

  const pgQueryWarnings: string[] = [];
  const onWarning = (warning: Error) => {
    if (warning.message.includes('already executing a query')) {
      pgQueryWarnings.push(warning.message);
    }
  };
  process.on('warning', onWarning);

  await directClient.connect();

  const getPaymentNotifications = async (paymentId: string) => {
    const res = await directClient.query<{
      id: string;
      recipient_user_id: string;
      notification_type: string;
      title: string;
      related_entity_id: string | null;
    }>(
      `SELECT id, recipient_user_id, notification_type, title, related_entity_id
       FROM public.notifications
       WHERE related_entity_type = 'payment' AND related_entity_id = $1
       ORDER BY created_at ASC, id ASC`,
      [paymentId]
    );
    return res.rows;
  };

  try {
    // Seed users
    const adminUser = await createAndSignInSupabaseUser(
      `admin-pay-${suffix}@example.com`,
      `Admin Pay ${suffix}`
    );
    createdUserIds.push(adminUser.id);
    await directClient.query(`UPDATE public.users SET role = 'admin' WHERE id = $1`, [
      adminUser.id,
    ]);

    const inactiveAdmin = await createAndSignInSupabaseUser(
      `inactive-admin-pay-${suffix}@example.com`,
      `Inactive Admin ${suffix}`
    );
    createdUserIds.push(inactiveAdmin.id);
    await directClient.query(
      `UPDATE public.users SET role = 'admin', account_status = 'suspended' WHERE id = $1`,
      [inactiveAdmin.id]
    );

    const customerOne = await createAndSignInSupabaseUser(
      `cust1-pay-${suffix}@example.com`,
      `Abebe Customer ${suffix}`
    );
    createdUserIds.push(customerOne.id);

    const customerTwo = await createAndSignInSupabaseUser(
      `cust2-pay-${suffix}@example.com`,
      `Makeda Buyer ${suffix}`
    );
    createdUserIds.push(customerTwo.id);

    const artisanUser = await createAndSignInSupabaseUser(
      `artisan-pay-${suffix}@example.com`,
      `Artisan Seller ${suffix}`
    );
    createdUserIds.push(artisanUser.id);
    await directClient.query(`UPDATE public.users SET role = 'artisan' WHERE id = $1`, [
      artisanUser.id,
    ]);

    const catRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.categories (name, slug, is_active, display_order)
       VALUES ($1, $2, TRUE, 999) RETURNING id`,
      [`Admin Pay Cat ${suffix}`, `admin-pay-cat-${suffix}`]
    );
    createdCategoryIds.push(catRes.rows[0].id);

    const apRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.artisan_profiles (
         user_id, business_name, slug, craft_specialty, region, city,
         verification_status, is_accepting_orders, verified_at
       ) VALUES ($1, $2, $3, 'Weaving', 'Addis Ababa', 'Bole', 'approved', TRUE, now())
       RETURNING id`,
      [artisanUser.id, `Pay Shop ${suffix}`, `pay-shop-${suffix}`]
    );
    const artisanProfileId = apRes.rows[0].id;

    const prodRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.products (
         artisan_profile_id, category_id, name, slug, description,
         base_price_etb, origin_region, status, published_at
       ) VALUES ($1, $2, $3, $4, 'Handwoven cotton shawl', 1250.50, 'Addis Ababa', 'published', now())
       RETURNING id`,
      [artisanProfileId, catRes.rows[0].id, `Pay Shawl ${suffix}`, `pay-shawl-${suffix}`]
    );
    const productId = prodRes.rows[0].id;

    const varRes = await directClient.query<{ id: string }>(
      `UPDATE public.product_variants
       SET price_etb = 1250.50, stock_quantity = 40, is_available = TRUE
       WHERE product_id = $1 AND is_default = TRUE
       RETURNING id`,
      [productId]
    );
    const variantId = varRes.rows[0].id;

    // Seed orders
    const order1Res = await directClient.query<{ id: string; order_reference: string }>(
      `INSERT INTO public.orders (
         order_reference, customer_id, order_status,
         subtotal_etb, delivery_fee_etb, total_etb, total_quantity, currency, placed_at
       ) VALUES ($1, $2, 'pending', 2500.00, 150.00, 2650.00, 2, 'ETB', now())
       RETURNING id, order_reference`,
      [`APAY-${suffix}-01`, customerOne.id]
    );
    const order1Id = order1Res.rows[0].id;
    const order1Ref = order1Res.rows[0].order_reference;
    createdOrderIds.push(order1Id);

    const order2Res = await directClient.query<{ id: string; order_reference: string }>(
      `INSERT INTO public.orders (
         order_reference, customer_id, order_status,
         subtotal_etb, delivery_fee_etb, total_etb, total_quantity, currency, placed_at
       ) VALUES ($1, $2, 'confirmed', 1250.50, 0.00, 1250.50, 1, 'ETB', now())
       RETURNING id, order_reference`,
      [`APAY-${suffix}-02`, customerTwo.id]
    );
    const order2Id = order2Res.rows[0].id;
    const order2Ref = order2Res.rows[0].order_reference;
    createdOrderIds.push(order2Id);

    const cancelledOrderRes = await directClient.query<{ id: string; order_reference: string }>(
      `INSERT INTO public.orders (
         order_reference, customer_id, order_status, cancellation_reason, cancelled_at,
         subtotal_etb, delivery_fee_etb, total_etb, total_quantity, currency, placed_at
       ) VALUES ($1, $2, 'cancelled', 'Cancelled before payment', now(), 1250.50, 0.00, 1250.50, 1, 'ETB', now())
       RETURNING id, order_reference`,
      [`APAY-${suffix}-CANCEL`, customerOne.id]
    );
    const cancelledOrderId = cancelledOrderRes.rows[0].id;
    const cancelledOrderRef = cancelledOrderRes.rows[0].order_reference;
    createdOrderIds.push(cancelledOrderId);

    // Seed payments for queue/detail filters
    const paymentA = await directClient.query<{ id: string }>(
      `INSERT INTO public.payments (
         order_id, customer_id, provider, tx_ref, provider_reference,
         amount_etb, currency, payment_status, is_server_verified, verified_at,
         requires_refund_review, raw_verification_payload
       ) VALUES ($1, $2, 'chapa', $3, $4, 2650.00, 'ETB', 'succeeded', TRUE, now(), FALSE, '{}'::jsonb)
       RETURNING id`,
      [order1Id, customerOne.id, `TX-${suffix}-A`, `CHAPA-A-${suffix}`]
    );
    const paymentAId = paymentA.rows[0].id;

    const paymentB = await directClient.query<{ id: string }>(
      `INSERT INTO public.payments (
         order_id, customer_id, provider, tx_ref, provider_reference,
         amount_etb, currency, payment_status, is_server_verified,
         requires_refund_review, raw_verification_payload
       ) VALUES ($1, $2, 'manual_planned', $3, NULL, 1250.50, 'ETB', 'initiated', FALSE, FALSE, '{}'::jsonb)
       RETURNING id`,
      [order2Id, customerTwo.id, `TX-${suffix}-B`]
    );
    const paymentBId = paymentB.rows[0].id;

    const paymentC = await directClient.query<{ id: string }>(
      `INSERT INTO public.payments (
         order_id, customer_id, provider, tx_ref, provider_reference,
         amount_etb, currency, payment_status, is_server_verified, verified_at,
         requires_refund_review, refund_review_reason, refund_review_flagged_at,
         refunded_at, refunded_by, refund_reference, refund_notes, raw_verification_payload
       ) VALUES ($1, $2, 'other', $3, NULL, 1250.50, 'ETB', 'refunded', TRUE, now(), TRUE, 'Late success after cancellation', now(), now(), $4, 'REF-ADMIN-TEST', 'Refunded in test', '{}'::jsonb)
       RETURNING id`,
      [cancelledOrderId, customerOne.id, `TX-${suffix}-C`, adminUser.id]
    );
    const paymentCId = paymentC.rows[0].id;

    // A. Authentication and authorization
    {
      const unauth = await apiRequest(baseUrl, 'GET', '/api/v1/admin/payments');
      assert.strictEqual(unauth.status, 401);

      const cust = await apiRequest(baseUrl, 'GET', '/api/v1/admin/payments', {
        token: customerOne.accessToken,
      });
      assert.strictEqual(cust.status, 403);

      const artisan = await apiRequest(baseUrl, 'GET', '/api/v1/admin/payments', {
        token: artisanUser.accessToken,
      });
      assert.strictEqual(artisan.status, 403);

      const inactive = await apiRequest(baseUrl, 'GET', '/api/v1/admin/payments', {
        token: inactiveAdmin.accessToken,
      });
      assert.strictEqual(inactive.status, 403);

      const admin = await apiRequest(baseUrl, 'GET', '/api/v1/admin/payments', {
        token: adminUser.accessToken,
      });
      assert.strictEqual(admin.status, 200);
      pass('A. Authentication and authorization');
    }

    // B. Queue filters and search
    {
      const defaultRes = await apiRequest(baseUrl, 'GET', '/api/v1/admin/payments', {
        token: adminUser.accessToken,
      });
      assert.strictEqual(defaultRes.status, 200);
      assert.ok(Array.isArray(defaultRes.json.data.payments));
      assert.ok(defaultRes.json.data.pagination);

      const chapaRes = await apiRequest(
        baseUrl,
        'GET',
        '/api/v1/admin/payments?provider=chapa',
        { token: adminUser.accessToken }
      );
      assert.ok(chapaRes.json.data.payments.some((p: any) => p.id === paymentAId));

      const manualRes = await apiRequest(
        baseUrl,
        'GET',
        '/api/v1/admin/payments?provider=manual_planned',
        { token: adminUser.accessToken }
      );
      assert.ok(manualRes.json.data.payments.some((p: any) => p.id === paymentBId));

      const otherRes = await apiRequest(
        baseUrl,
        'GET',
        '/api/v1/admin/payments?provider=other',
        { token: adminUser.accessToken }
      );
      assert.ok(otherRes.json.data.payments.some((p: any) => p.id === paymentCId));

      const statusRes = await apiRequest(
        baseUrl,
        'GET',
        '/api/v1/admin/payments?payment_status=refunded',
        { token: adminUser.accessToken }
      );
      assert.ok(statusRes.json.data.payments.some((p: any) => p.id === paymentCId));

      const verifiedTrue = await apiRequest(
        baseUrl,
        'GET',
        '/api/v1/admin/payments?is_server_verified=true',
        { token: adminUser.accessToken }
      );
      assert.ok(verifiedTrue.json.data.payments.some((p: any) => p.id === paymentAId));

      const verifiedFalse = await apiRequest(
        baseUrl,
        'GET',
        '/api/v1/admin/payments?is_server_verified=false',
        { token: adminUser.accessToken }
      );
      assert.ok(verifiedFalse.json.data.payments.some((p: any) => p.id === paymentBId));

      const refundTrue = await apiRequest(
        baseUrl,
        'GET',
        '/api/v1/admin/payments?requires_refund_review=true',
        { token: adminUser.accessToken }
      );
      assert.ok(refundTrue.json.data.payments.some((p: any) => p.id === paymentCId));

      const refundFalse = await apiRequest(
        baseUrl,
        'GET',
        '/api/v1/admin/payments?requires_refund_review=false',
        { token: adminUser.accessToken }
      );
      assert.ok(refundFalse.json.data.payments.some((p: any) => p.id === paymentAId));

      // Search variants
      const byOrderRef = await apiRequest(
        baseUrl,
        'GET',
        `/api/v1/admin/payments?search=${encodeURIComponent(order1Ref)}`,
        { token: adminUser.accessToken }
      );
      assert.ok(byOrderRef.json.data.payments.some((p: any) => p.id === paymentAId));

      const byTxRef = await apiRequest(
        baseUrl,
        'GET',
        `/api/v1/admin/payments?search=${encodeURIComponent(`TX-${suffix}-B`)}`,
        { token: adminUser.accessToken }
      );
      assert.ok(byTxRef.json.data.payments.some((p: any) => p.id === paymentBId));

      const byProviderRef = await apiRequest(
        baseUrl,
        'GET',
        `/api/v1/admin/payments?search=${encodeURIComponent(`CHAPA-A-${suffix}`)}`,
        { token: adminUser.accessToken }
      );
      assert.ok(byProviderRef.json.data.payments.some((p: any) => p.id === paymentAId));

      const byCustomerName = await apiRequest(
        baseUrl,
        'GET',
        `/api/v1/admin/payments?search=${encodeURIComponent('Abebe Customer')}`,
        { token: adminUser.accessToken }
      );
      assert.ok(byCustomerName.json.data.payments.some((p: any) => p.id === paymentAId));

      const byCustomerEmail = await apiRequest(
        baseUrl,
        'GET',
        `/api/v1/admin/payments?search=${encodeURIComponent(`cust1-pay-${suffix}@example.com`)}`,
        { token: adminUser.accessToken }
      );
      assert.ok(byCustomerEmail.json.data.payments.some((p: any) => p.id === paymentAId));

      // Wildcard escaping and SQL injection-like input should not crash or wildcard-match everything
      const wildcardRes = await apiRequest(
        baseUrl,
        'GET',
        `/api/v1/admin/payments?search=${encodeURIComponent('%')}`,
        { token: adminUser.accessToken }
      );
      assert.strictEqual(wildcardRes.status, 200);

      const sqlInjectionRes = await apiRequest(
        baseUrl,
        'GET',
        `/api/v1/admin/payments?search=${encodeURIComponent("' OR 1=1 --")}`,
        { token: adminUser.accessToken }
      );
      assert.strictEqual(sqlInjectionRes.status, 200);

      // Invalid filters
      const invalidProvider = await apiRequest(
        baseUrl,
        'GET',
        '/api/v1/admin/payments?provider=bitcoin',
        { token: adminUser.accessToken }
      );
      assert.strictEqual(invalidProvider.status, 400);

      const invalidStatus = await apiRequest(
        baseUrl,
        'GET',
        '/api/v1/admin/payments?payment_status=unknown',
        { token: adminUser.accessToken }
      );
      assert.strictEqual(invalidStatus.status, 400);

      const invalidBool = await apiRequest(
        baseUrl,
        'GET',
        '/api/v1/admin/payments?is_server_verified=maybe',
        { token: adminUser.accessToken }
      );
      assert.strictEqual(invalidBool.status, 400);

      const invalidPage = await apiRequest(
        baseUrl,
        'GET',
        '/api/v1/admin/payments?page=0',
        { token: adminUser.accessToken }
      );
      assert.strictEqual(invalidPage.status, 400);

      const invalidLimit = await apiRequest(
        baseUrl,
        'GET',
        '/api/v1/admin/payments?limit=101',
        { token: adminUser.accessToken }
      );
      assert.strictEqual(invalidLimit.status, 400);

      const page2 = await apiRequest(
        baseUrl,
        'GET',
        '/api/v1/admin/payments?page=2&limit=1',
        { token: adminUser.accessToken }
      );
      assert.strictEqual(page2.status, 200);

      // Safe fields check
      const leakedKeys = [
        'raw_verification_payload',
        'idempotency_key',
      ];
      for (const p of defaultRes.json.data.payments) {
        for (const key of leakedKeys) {
          assert.ok(!(key in p), `Leaked private field ${key}`);
        }
      }
      pass('B. Admin payment queue');
    }

    // C. Payment detail
    {
      const detail = await apiRequest(
        baseUrl,
        'GET',
        `/api/v1/admin/payments/${paymentAId}`,
        { token: adminUser.accessToken }
      );
      assert.strictEqual(detail.status, 200);
      const payment = detail.json.data.payment;
      assert.strictEqual(payment.id, paymentAId);
      assert.strictEqual(payment.order.id, order1Id);
      assert.strictEqual(payment.order.order_reference, order1Ref);
      assert.strictEqual(payment.customer.id, customerOne.id);
      assert.strictEqual(payment.customer.full_name, `Abebe Customer ${suffix}`);
      assert.ok(!('raw_verification_payload' in payment));
      assert.ok(!('idempotency_key' in payment));

      const unknown = await apiRequest(
        baseUrl,
        'GET',
        `/api/v1/admin/payments/00000000-0000-0000-0000-000000000000`,
        { token: adminUser.accessToken }
      );
      assert.strictEqual(unknown.status, 404);

      const malformed = await apiRequest(
        baseUrl,
        'GET',
        '/api/v1/admin/payments/not-a-uuid',
        { token: adminUser.accessToken }
      );
      assert.strictEqual(malformed.status, 400);
      pass('C. Payment detail');
    }

    // D. Reverify request body validation
    {
      const noBody = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/admin/payments/${paymentBId}/verify`,
        { token: adminUser.accessToken }
      );
      assert.strictEqual(noBody.status, 409); // non-Chapa short-circuit after body accepted

      const emptyBody = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/admin/payments/${paymentBId}/verify`,
        { token: adminUser.accessToken, body: {} }
      );
      assert.strictEqual(emptyBody.status, 409);

      for (const body of [null, [], 'string', 42, { unexpected: true }]) {
        const res = await apiRequest(
          baseUrl,
          'POST',
          `/api/v1/admin/payments/${paymentBId}/verify`,
          { token: adminUser.accessToken, body }
        );
        assert.strictEqual(res.status, 400, `Expected 400 for body ${JSON.stringify(body)}`);
      }

      const malformedId = await apiRequest(
        baseUrl,
        'POST',
        '/api/v1/admin/payments/not-a-uuid/verify',
        { token: adminUser.accessToken, body: {} }
      );
      assert.strictEqual(malformedId.status, 400);

      const unknownId = await apiRequest(
        baseUrl,
        'POST',
        '/api/v1/admin/payments/00000000-0000-0000-0000-000000000000/verify',
        { token: adminUser.accessToken, body: {} }
      );
      assert.strictEqual(unknownId.status, 404);
      pass('D. Reverify request validation');
    }

    // E. Provider restrictions
    {
      const verifyCallsBefore = verifyCalls.length;
      const nonChapa = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/admin/payments/${paymentBId}/verify`,
        { token: adminUser.accessToken, body: {} }
      );
      assert.strictEqual(nonChapa.status, 409);
      assert.strictEqual(nonChapa.json.error.code, 'UNSUPPORTED_PAYMENT_PROVIDER');
      assert.strictEqual(verifyCalls.length, verifyCallsBefore);

      // Already succeeded/refunded short-circuit without provider calls
      const directChapaSucceeded = await directClient.query<{ id: string }>(
        `INSERT INTO public.payments (
           order_id, customer_id, provider, tx_ref, amount_etb, currency,
           payment_status, is_server_verified, verified_at, raw_verification_payload
         ) VALUES ($1, $2, 'chapa', $3, 1250.50, 'ETB', 'succeeded', TRUE, now(), '{}'::jsonb)
         RETURNING id`,
        [order2Id, customerTwo.id, `TX-${suffix}-SUCC`]
      );
      const succeededId = directChapaSucceeded.rows[0].id;
      createdOrderIds.push(); // already tracked order

      const succRes = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/admin/payments/${succeededId}/verify`,
        { token: adminUser.accessToken, body: {} }
      );
      assert.strictEqual(succRes.status, 200);
      assert.strictEqual(succRes.json.data.verification.outcome, 'already_verified');
      assert.strictEqual(verifyCalls.length, verifyCallsBefore);

      const refundedResId = await directClient.query<{ id: string }>(
        `INSERT INTO public.payments (
           order_id, customer_id, provider, tx_ref, amount_etb, currency,
           payment_status, is_server_verified, verified_at,
           refunded_at, refunded_by, refund_reference, refund_notes, raw_verification_payload
         ) VALUES ($1, $2, 'chapa', $3, 1250.50, 'ETB', 'refunded', TRUE, now(), now(), $4, 'REF-ADMIN-TEST2', 'Refunded in test', '{}'::jsonb)
         RETURNING id`,
        [order2Id, customerTwo.id, `TX-${suffix}-REF`, adminUser.id]
      );
      const refundedId = refundedResId.rows[0].id;

      const refRes = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/admin/payments/${refundedId}/verify`,
        { token: adminUser.accessToken, body: {} }
      );
      assert.strictEqual(refRes.status, 200);
      assert.strictEqual(refRes.json.data.verification.outcome, 'already_refunded');
      assert.strictEqual(verifyCalls.length, verifyCallsBefore);
      pass('E. Provider restrictions');
    }

    // F. Chapa provider error handling
    {
      const makeChapaPayment = async (txRef: string) => {
        const orderRes = await directClient.query<{ id: string }>(
          `INSERT INTO public.orders (
             order_reference, customer_id, order_status,
             subtotal_etb, delivery_fee_etb, total_etb, total_quantity, currency, placed_at
           ) VALUES ($1, $2, 'pending', 1250.50, 0.00, 1250.50, 1, 'ETB', now())
           RETURNING id`,
          [`APAY-${suffix}-F-${txRef}`, customerTwo.id]
        );
        const orderId = orderRes.rows[0].id;
        createdOrderIds.push(orderId);
        const r = await directClient.query<{ id: string }>(
          `INSERT INTO public.payments (
             order_id, customer_id, provider, tx_ref, amount_etb, currency,
             payment_status, is_server_verified, raw_verification_payload
           ) VALUES ($1, $2, 'chapa', $3, 1250.50, 'ETB', 'initiated', FALSE, '{}'::jsonb)
           RETURNING id`,
          [orderId, customerTwo.id, txRef]
        );
        return r.rows[0].id;
      };

      // Provider not found -> 404, DB unchanged
      const nfTx = `TX-${suffix}-NF`;
      const nfId = await makeChapaPayment(nfTx);
      verifyScenariosByTxRef.set(nfTx, [
        { kind: 'verify_response', status: 404, body: { status: 'failed', message: 'Not found' } },
      ]);
      const beforeNf = await directClient.query<{ payment_status: string }>(
        `SELECT payment_status FROM public.payments WHERE id = $1`,
        [nfId]
      );
      const nfRes = await apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${nfId}/verify`, {
        token: adminUser.accessToken,
        body: {},
      });
      assert.strictEqual(nfRes.status, 404);
      assert.strictEqual(nfRes.json.error.code, 'PROVIDER_PAYMENT_NOT_FOUND');
      const afterNf = await directClient.query<{ payment_status: string }>(
        `SELECT payment_status FROM public.payments WHERE id = $1`,
        [nfId]
      );
      assert.strictEqual(afterNf.rows[0].payment_status, beforeNf.rows[0].payment_status);

      // Unsupported statuses fail closed -> 502
      for (const status of ['REFUNDED', 'REVERSED']) {
        const tx = `TX-${suffix}-UNS-${status}`;
        const id = await makeChapaPayment(tx);
        verifyScenariosByTxRef.set(tx, [
          {
            kind: 'verify_response',
            status: 200,
            body: {
              status: 'success',
              data: {
                chapa_reference: `CH-${status}`,
                merchant_reference: tx,
                amount: 125050,
                currency: 'ETB',
                status,
              },
            },
          },
        ]);
        const res = await apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${id}/verify`, {
          token: adminUser.accessToken,
          body: {},
        });
        assert.strictEqual(res.status, 502);
        assert.strictEqual(res.json.error.code, 'UNSUPPORTED_PROVIDER_STATUS');
      }

      // Timeout -> 504
      const timeoutTx = `TX-${suffix}-TIMEOUT`;
      const timeoutId = await makeChapaPayment(timeoutTx);
      verifyScenariosByTxRef.set(timeoutTx, [{ kind: 'timeout' }]);
      const timeoutRes = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/admin/payments/${timeoutId}/verify`,
        { token: adminUser.accessToken, body: {} }
      );
      assert.strictEqual(timeoutRes.status, 504);
      assert.strictEqual(timeoutRes.json.error.code, 'PAYMENT_GATEWAY_TIMEOUT');

      // Missing config -> 503
      const missingTx = `TX-${suffix}-MISSING`;
      const missingId = await makeChapaPayment(missingTx);
      const missingRes = await apiRequest(
        unconfiguredBaseUrl,
        'POST',
        `/api/v1/admin/payments/${missingId}/verify`,
        { token: adminUser.accessToken, body: {} }
      );
      assert.strictEqual(missingRes.status, 503);
      assert.strictEqual(missingRes.json.error.code, 'PAYMENT_GATEWAY_NOT_CONFIGURED');

      // Provider 5xx -> 502
      const fiveTx = `TX-${suffix}-5XX`;
      const fiveId = await makeChapaPayment(fiveTx);
      verifyScenariosByTxRef.set(fiveTx, [
        { kind: 'verify_response', status: 500, body: { status: 'error', message: 'boom' } },
      ]);
      const fiveRes = await apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${fiveId}/verify`, {
        token: adminUser.accessToken,
        body: {},
      });
      assert.strictEqual(fiveRes.status, 502);
      assert.strictEqual(fiveRes.json.error.code, 'PAYMENT_GATEWAY_ERROR');
      pass('F. Chapa provider error handling');
    }

    // G. Verification and reconciliation
    {
      const makePayment = async (txRef: string, amount = 1250.5) => {
        const orderRes = await directClient.query<{ id: string }>(
          `INSERT INTO public.orders (
             order_reference, customer_id, order_status,
             subtotal_etb, delivery_fee_etb, total_etb, total_quantity, currency, placed_at
           ) VALUES ($1, $2, 'pending', $3, 0.00, $3, 1, 'ETB', now())
           RETURNING id`,
          [`APAY-${suffix}-G-${txRef}`, customerTwo.id, amount]
        );
        const orderId = orderRes.rows[0].id;
        createdOrderIds.push(orderId);
        const r = await directClient.query<{ id: string }>(
          `INSERT INTO public.payments (
             order_id, customer_id, provider, tx_ref, amount_etb, currency,
             payment_status, is_server_verified, raw_verification_payload
           ) VALUES ($1, $2, 'chapa', $3, $4, 'ETB', 'initiated', FALSE, '{}'::jsonb)
           RETURNING id`,
          [orderId, customerTwo.id, txRef, amount]
        );
        return r.rows[0].id;
      };

      // Successful verification
      const okTx = `TX-${suffix}-OK`;
      const okId = await makePayment(okTx);
      const okOrderIdRes = await directClient.query<{ order_id: string }>(
        `SELECT order_id FROM public.payments WHERE id = $1`,
        [okId]
      );
      const okOrderId = okOrderIdRes.rows[0].order_id;
      await directClient.query(
        `INSERT INTO public.order_items (
           order_id, product_id, product_variant_id, artisan_profile_id,
           product_name_snapshot, artisan_name_snapshot, variant_title_snapshot,
           selected_variations_snapshot, quantity, unit_price_etb, line_total_etb
         ) VALUES ($1, $2, $3, $4, $5, $6, 'Default', '{}'::jsonb, 1, 1250.50, 1250.50)`,
        [
          okOrderId,
          productId,
          variantId,
          artisanProfileId,
          `Pay Shawl ${suffix}`,
          `Pay Shop ${suffix}`,
        ]
      );
      verifyScenariosByTxRef.set(okTx, [
        {
          kind: 'verify_response',
          body: {
            status: 'success',
            data: {
              chapa_reference: `CH-OK-${suffix}`,
              merchant_reference: okTx,
              amount: 125050,
              currency: 'ETB',
              status: 'SUCCESS',
            },
          },
        },
      ]);
      const okRes = await apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${okId}/verify`, {
        token: adminUser.accessToken,
        body: {},
      });
      assert.strictEqual(okRes.status, 200);
      assert.strictEqual(okRes.json.data.verification.payment_status, 'succeeded');
      assert.strictEqual(okRes.json.data.verification.is_server_verified, true);

      const okNotifs = await getPaymentNotifications(okId);
      assert.strictEqual(okNotifs.length, 1, 'first admin verification must create one notification');
      assert.strictEqual(okNotifs[0].notification_type, 'payment_succeeded');
      assert.strictEqual(okNotifs[0].recipient_user_id, customerTwo.id);

      const okArtisanNotifs = await directClient.query<{
        recipient_user_id: string;
        notification_type: string;
        title: string;
        related_entity_id: string | null;
      }>(
        `SELECT recipient_user_id, notification_type, title, related_entity_id
         FROM public.notifications
         WHERE idempotency_key LIKE $1`,
        [`new_order_received:${okOrderId}:%`]
      );
      assert.strictEqual(okArtisanNotifs.rows.length, 1, 'first admin verification must notify artisan once');
      assert.strictEqual(okArtisanNotifs.rows[0].recipient_user_id, artisanUser.id);
      assert.strictEqual(okArtisanNotifs.rows[0].notification_type, 'new_order');
      assert.strictEqual(okArtisanNotifs.rows[0].title, 'New order received');
      assert.strictEqual(okArtisanNotifs.rows[0].related_entity_id, okOrderId);

      const okCustomerArtisanStyle = await directClient.query<{ c: string }>(
        `SELECT COUNT(*)::text AS c
         FROM public.notifications
         WHERE recipient_user_id = $1 AND title = 'New order received'`,
        [customerTwo.id]
      );
      assert.strictEqual(Number(okCustomerArtisanStyle.rows[0].c), 0);

      // Admin re-verification must not create a duplicate notification.
      const okReverifyRes = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/admin/payments/${okId}/verify`,
        { token: adminUser.accessToken, body: {} }
      );
      assert.strictEqual(okReverifyRes.status, 200);
      assert.strictEqual(okReverifyRes.json.data.verification.outcome, 'already_verified');
      const okNotifsAfter = await getPaymentNotifications(okId);
      assert.strictEqual(okNotifsAfter.length, 1);

      // Admin re-verification must not duplicate artisan notifications either.
      const okReverifyArtisan = await directClient.query<{ c: string }>(
        `SELECT COUNT(*)::text AS c
         FROM public.notifications
         WHERE idempotency_key LIKE $1`,
        [`new_order_received:${okOrderId}:%`]
      );
      assert.strictEqual(Number(okReverifyArtisan.rows[0].c), 1);

      // Merchant reference mismatch
      const refTx = `TX-${suffix}-REFMISMATCH`;
      const refId = await makePayment(refTx);
      verifyScenariosByTxRef.set(refTx, [
        {
          kind: 'verify_response',
          body: {
            status: 'success',
            data: {
              chapa_reference: `CH-REF-${suffix}`,
              merchant_reference: 'WRONG-REF',
              amount: 125050,
              currency: 'ETB',
              status: 'SUCCESS',
            },
          },
        },
      ]);
      const refRes = await apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${refId}/verify`, {
        token: adminUser.accessToken,
        body: {},
      });
      assert.strictEqual(refRes.status, 502);
      assert.strictEqual(refRes.json.error.code, 'PAYMENT_REFERENCE_MISMATCH');

      // Currency mismatch
      const curTx = `TX-${suffix}-CUR`;
      const curId = await makePayment(curTx);
      verifyScenariosByTxRef.set(curTx, [
        {
          kind: 'verify_response',
          body: {
            status: 'success',
            data: {
              chapa_reference: `CH-CUR-${suffix}`,
              merchant_reference: curTx,
              amount: 125050,
              currency: 'USD',
              status: 'SUCCESS',
            },
          },
        },
      ]);
      const curRes = await apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${curId}/verify`, {
        token: adminUser.accessToken,
        body: {},
      });
      assert.strictEqual(curRes.status, 502);
      assert.strictEqual(curRes.json.error.code, 'PAYMENT_CURRENCY_MISMATCH');

      // Underpayment
      const underTx = `TX-${suffix}-UNDER`;
      const underId = await makePayment(underTx);
      verifyScenariosByTxRef.set(underTx, [
        {
          kind: 'verify_response',
          body: {
            status: 'success',
            data: {
              chapa_reference: `CH-UNDER-${suffix}`,
              merchant_reference: underTx,
              amount: 120000,
              currency: 'ETB',
              status: 'SUCCESS',
            },
          },
        },
      ]);
      const underRes = await apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${underId}/verify`, {
        token: adminUser.accessToken,
        body: {},
      });
      assert.strictEqual(underRes.status, 502);
      assert.strictEqual(underRes.json.error.code, 'PAYMENT_AMOUNT_MISMATCH');

      // Valid service fee
      const feeTx = `TX-${suffix}-FEE`;
      const feeId = await makePayment(feeTx);
      verifyScenariosByTxRef.set(feeTx, [
        {
          kind: 'verify_response',
          body: {
            status: 'success',
            data: {
              chapa_reference: `CH-FEE-${suffix}`,
              merchant_reference: feeTx,
              amount: 128176,
              service_fee: 3126,
              currency: 'ETB',
              status: 'SUCCESS',
            },
          },
        },
      ]);
      const feeRes = await apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${feeId}/verify`, {
        token: adminUser.accessToken,
        body: {},
      });
      assert.strictEqual(feeRes.status, 200);
      assert.strictEqual(feeRes.json.data.verification.payment_status, 'succeeded');

      // Invalid service fee (equal amount) -> mismatch
      const badFeeTx = `TX-${suffix}-BADFEE`;
      const badFeeId = await makePayment(badFeeTx);
      verifyScenariosByTxRef.set(badFeeTx, [
        {
          kind: 'verify_response',
          body: {
            status: 'success',
            data: {
              chapa_reference: `CH-BADFEE-${suffix}`,
              merchant_reference: badFeeTx,
              amount: 125050,
              service_fee: 125050,
              currency: 'ETB',
              status: 'SUCCESS',
            },
          },
        },
      ]);
      const badFeeRes = await apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${badFeeId}/verify`, {
        token: adminUser.accessToken,
        body: {},
      });
      assert.strictEqual(badFeeRes.status, 502);
      assert.strictEqual(badFeeRes.json.error.code, 'PAYMENT_AMOUNT_MISMATCH');

      // Unsupported provider status from provider
      const unsTx = `TX-${suffix}-UNSPROV`;
      const unsId = await makePayment(unsTx);
      verifyScenariosByTxRef.set(unsTx, [
        {
          kind: 'verify_response',
          body: {
            status: 'success',
            data: {
              chapa_reference: `CH-UNSPROV-${suffix}`,
              merchant_reference: unsTx,
              amount: 125050,
              currency: 'ETB',
              status: 'REFUNDED',
            },
          },
        },
      ]);
      const unsRes = await apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${unsId}/verify`, {
        token: adminUser.accessToken,
        body: {},
      });
      assert.strictEqual(unsRes.status, 502);
      assert.strictEqual(unsRes.json.error.code, 'UNSUPPORTED_PROVIDER_STATUS');

      // Invalid unknown provider status (not regex-safe? use long/invalid)
      const invalidStatusTx = `TX-${suffix}-INVALIDSTATUS`;
      const invalidStatusId = await makePayment(invalidStatusTx);
      verifyScenariosByTxRef.set(invalidStatusTx, [
        {
          kind: 'verify_response',
          body: {
            status: 'success',
            data: {
              chapa_reference: `CH-INVALIDSTATUS-${suffix}`,
              merchant_reference: invalidStatusTx,
              amount: 125050,
              currency: 'ETB',
              status: 'TOTALLY_UNKNOWN_STATUS',
            },
          },
        },
      ]);
      const invalidStatusRes = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/admin/payments/${invalidStatusId}/verify`,
        { token: adminUser.accessToken, body: {} }
      );
      assert.strictEqual(invalidStatusRes.status, 502);
      assert.strictEqual(invalidStatusRes.json.error.code, 'UNSUPPORTED_PROVIDER_STATUS');
      pass('G. Verification and reconciliation');
    }

    // H. Cancelled order late payment
    {
      const lateTx = `TX-${suffix}-LATE`;
      const latePaymentRes = await directClient.query<{ id: string }>(
        `INSERT INTO public.payments (
           order_id, customer_id, provider, tx_ref, amount_etb, currency,
           payment_status, is_server_verified, raw_verification_payload
         ) VALUES ($1, $2, 'chapa', $3, 1250.50, 'ETB', 'initiated', FALSE, '{}'::jsonb)
         RETURNING id`,
        [cancelledOrderId, customerOne.id, lateTx]
      );
      const latePaymentId = latePaymentRes.rows[0].id;

      verifyScenariosByTxRef.set(lateTx, [
        {
          kind: 'verify_response',
          body: {
            status: 'success',
            data: {
              chapa_reference: `CH-LATE-${suffix}`,
              merchant_reference: lateTx,
              amount: 125050,
              currency: 'ETB',
              status: 'SUCCESS',
            },
          },
        },
      ]);

      const lateRes = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/admin/payments/${latePaymentId}/verify`,
        { token: adminUser.accessToken, body: {} }
      );
      assert.strictEqual(lateRes.status, 200);
      assert.strictEqual(lateRes.json.data.verification.payment_status, 'succeeded');
      assert.strictEqual(lateRes.json.data.verification.order_status, 'cancelled');
      assert.strictEqual(lateRes.json.data.verification.requires_refund_review, true);
      assert.strictEqual(lateRes.json.data.payment.requires_refund_review, true);
      assert.ok(!JSON.stringify(lateRes.json).includes(rawPayloadSentinel));

      const lateNotifs = await getPaymentNotifications(latePaymentId);
      assert.strictEqual(lateNotifs.length, 2, 'cancelled-order late success must create two notifications');
      assert.deepStrictEqual(
        lateNotifs.map((n) => n.notification_type).sort(),
        ['payment_succeeded', 'system']
      );
      assert.strictEqual(lateNotifs[0].recipient_user_id, customerOne.id);
      assert.strictEqual(lateNotifs[1].recipient_user_id, customerOne.id);
      assert.ok(lateNotifs.some((n) => n.title === 'Refund review required'));

      const cancelledArtisanNotifs = await directClient.query<{ c: string }>(
        `SELECT COUNT(*)::text AS c
         FROM public.notifications
         WHERE related_entity_id = $1
           AND notification_type = 'new_order'
           AND title = 'New order received'`,
        [cancelledOrderId]
      );
      assert.strictEqual(
        Number(cancelledArtisanNotifs.rows[0].c),
        0,
        'cancelled order must not notify artisans'
      );
      pass('H. Cancelled-order late payment');
    }

    // I. Concurrent verification
    {
      const concTx = `TX-${suffix}-CONC`;
      const concOrderRes = await directClient.query<{ id: string }>(
        `INSERT INTO public.orders (
           order_reference, customer_id, order_status,
           subtotal_etb, delivery_fee_etb, total_etb, total_quantity, currency, placed_at
         ) VALUES ($1, $2, 'pending', 1250.50, 0.00, 1250.50, 1, 'ETB', now())
         RETURNING id`,
        [`APAY-${suffix}-CONC`, customerTwo.id]
      );
      const concOrderId = concOrderRes.rows[0].id;
      createdOrderIds.push(concOrderId);
      const concPaymentRes = await directClient.query<{ id: string }>(
        `INSERT INTO public.payments (
           order_id, customer_id, provider, tx_ref, amount_etb, currency,
           payment_status, is_server_verified, raw_verification_payload
         ) VALUES ($1, $2, 'chapa', $3, 1250.50, 'ETB', 'initiated', FALSE, '{}'::jsonb)
         RETURNING id`,
        [concOrderId, customerTwo.id, concTx]
      );
      const concPaymentId = concPaymentRes.rows[0].id;

      verifyScenariosByTxRef.set(concTx, [
        {
          kind: 'verify_response',
          body: {
            status: 'success',
            data: {
              chapa_reference: `CH-CONC-${suffix}`,
              merchant_reference: concTx,
              amount: 125050,
              currency: 'ETB',
              status: 'SUCCESS',
            },
          },
        },
        {
          kind: 'verify_response',
          body: {
            status: 'success',
            data: {
              chapa_reference: `CH-CONC-${suffix}`,
              merchant_reference: concTx,
              amount: 125050,
              currency: 'ETB',
              status: 'SUCCESS',
            },
          },
        },
      ]);

      const [r1, r2] = await Promise.all([
        apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${concPaymentId}/verify`, {
          token: adminUser.accessToken,
          body: {},
        }),
        apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${concPaymentId}/verify`, {
          token: adminUser.accessToken,
          body: {},
        }),
      ]);
      assert.ok(r1.status === 200 && r2.status === 200, `Concurrent results: ${r1.status}, ${r2.status}`);
      const dbConc = await directClient.query<{ c: string }>(
        `SELECT COUNT(*)::text AS c FROM public.payments WHERE tx_ref = $1 AND payment_status = 'succeeded'`,
        [concTx]
      );
      assert.strictEqual(dbConc.rows[0].c, '1');
      pass('I. Concurrent verification');
    }

    assert.strictEqual(
      pgQueryWarnings.length,
      0,
      `Expected no pg concurrent query warnings, saw: ${pgQueryWarnings.join('; ')}`
    );
    pass('No pg concurrent client.query() warnings emitted');

    console.log('\nAll Phase 3 Admin Payments API tests passed cleanly!');
  } finally {
    process.off('warning', onWarning);
    if (createdUserIds.length > 0) {
      await directClient
        .query(`DELETE FROM public.notifications WHERE recipient_user_id = ANY($1::uuid[])`, [
          createdUserIds,
        ])
        .catch(() => {});
    }
    if (createdOrderIds.length > 0) {
      await directClient
        .query(`DELETE FROM public.notifications WHERE related_entity_id = ANY($1::uuid[])`, [
          createdOrderIds,
        ])
        .catch(() => {});
    }
    if (createdOrderIds.length > 0) {
      await directClient
        .query(`DELETE FROM public.order_items WHERE order_id = ANY($1::uuid[])`, [
          createdOrderIds,
        ])
        .catch(() => {});
      await directClient
        .query(`DELETE FROM public.payments WHERE order_id = ANY($1::uuid[])`, [
          createdOrderIds,
        ])
        .catch(() => {});
      await directClient
        .query(`DELETE FROM public.orders WHERE id = ANY($1::uuid[])`, [createdOrderIds])
        .catch(() => {});
    }
    // Cleanup direct-insert payments not tied to tracked orders (order2 reused) is handled by order deletion.
    for (const userId of createdUserIds) {
      await directClient
        .query(`DELETE FROM public.addresses WHERE user_id = $1`, [userId])
        .catch(() => {});
      await directClient
        .query(
          `DELETE FROM public.product_variants
           WHERE product_id IN (
             SELECT id FROM public.products
             WHERE artisan_profile_id IN (SELECT id FROM public.artisan_profiles WHERE user_id = $1)
           )`,
          [userId]
        )
        .catch(() => {});
      await directClient
        .query(
          `DELETE FROM public.products
           WHERE artisan_profile_id IN (SELECT id FROM public.artisan_profiles WHERE user_id = $1)`,
          [userId]
        )
        .catch(() => {});
      await directClient
        .query(`DELETE FROM public.artisan_profiles WHERE user_id = $1`, [userId])
        .catch(() => {});
      await directClient
        .query(`DELETE FROM public.users WHERE id = $1`, [userId])
        .catch(() => {});
      await deleteSupabaseUser(userId);
    }
    if (createdCategoryIds.length > 0) {
      await directClient
        .query(`DELETE FROM public.categories WHERE id = ANY($1::uuid[])`, [
          createdCategoryIds,
        ])
        .catch(() => {});
    }
    await directClient.end().catch(() => {});
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    if (unconfiguredServer)
      await new Promise<void>((resolve) => unconfiguredServer.close(() => resolve()));
    if (closePool) await pool.end().catch(() => {});
  }
}

if (require.main === module) {
  runPhase3AdminPaymentsTests(true).catch((err) => {
    console.error(
      'Phase 3 Admin Payments API test suite failed:',
      err instanceof Error ? err.message : err
    );
    process.exit(1);
  });
}
