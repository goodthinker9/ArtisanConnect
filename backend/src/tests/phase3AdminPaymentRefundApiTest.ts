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

export async function runPhase3AdminPaymentRefundTests(
  closePool = false
): Promise<void> {
  const suffix = crypto.randomBytes(4).toString('hex');
  const createdUserIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const directClient = createDirectClient();

  const pass = (label: string) => console.log(`[PASS] ${label}`);

  const mockFetch: FetchLike = async () => {
    throw new Error('Unexpected Chapa request during refund test');
  };
  const mockChapaClient = createChapaClient({
    privateKey: `CHASECK_REFUND_TEST_${suffix}`,
    timeoutMs: 80,
    fetchImpl: mockFetch,
  });

  const app = createApp({ paymentsDeps: { chapaClient: mockChapaClient } });

  const server: http.Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  await directClient.connect();

  try {
    // Seed users
    const adminUser = await createAndSignInSupabaseUser(
      `admin-refund-${suffix}@example.com`,
      `Admin Refund ${suffix}`
    );
    createdUserIds.push(adminUser.id);
    await directClient.query(`UPDATE public.users SET role = 'admin' WHERE id = $1`, [
      adminUser.id,
    ]);

    const inactiveAdmin = await createAndSignInSupabaseUser(
      `inactive-admin-refund-${suffix}@example.com`,
      `Inactive Admin Refund ${suffix}`
    );
    createdUserIds.push(inactiveAdmin.id);
    await directClient.query(
      `UPDATE public.users SET role = 'admin', account_status = 'suspended' WHERE id = $1`,
      [inactiveAdmin.id]
    );

    const customerOne = await createAndSignInSupabaseUser(
      `cust1-refund-${suffix}@example.com`,
      `Customer One ${suffix}`
    );
    createdUserIds.push(customerOne.id);

    const customerTwo = await createAndSignInSupabaseUser(
      `cust2-refund-${suffix}@example.com`,
      `Customer Two ${suffix}`
    );
    createdUserIds.push(customerTwo.id);

    const artisanUser = await createAndSignInSupabaseUser(
      `artisan-refund-${suffix}@example.com`,
      `Artisan Refund ${suffix}`
    );
    createdUserIds.push(artisanUser.id);
    await directClient.query(`UPDATE public.users SET role = 'artisan' WHERE id = $1`, [
      artisanUser.id,
    ]);

    // Category + product + variant (for order context, optional)
    const catRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.categories (name, slug, is_active, display_order)
       VALUES ($1, $2, TRUE, 999) RETURNING id`,
      [`Refund Cat ${suffix}`, `refund-cat-${suffix}`]
    );
    createdCategoryIds.push(catRes.rows[0].id);

    const apRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.artisan_profiles (
         user_id, business_name, slug, craft_specialty, region, city,
         verification_status, is_accepting_orders, verified_at
       ) VALUES ($1, $2, $3, 'Weaving', 'Addis Ababa', 'Bole', 'approved', TRUE, now())
       RETURNING id`,
      [artisanUser.id, `Refund Shop ${suffix}`, `refund-shop-${suffix}`]
    );
    const artisanProfileId = apRes.rows[0].id;

    const prodRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.products (
         artisan_profile_id, category_id, name, slug, description,
         base_price_etb, origin_region, status, published_at
       ) VALUES ($1, $2, $3, $4, 'Refund test item', 1250.50, 'Addis Ababa', 'published', now())
       RETURNING id`,
      [artisanProfileId, catRes.rows[0].id, `Refund Shawl ${suffix}`, `refund-shawl-${suffix}`]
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

    // Helper to create a cancelled order with a payment
    const makeCancelledOrder = async (
      customer: { id: string },
      payment: {
        provider: string;
        payment_status: string;
        is_server_verified: boolean;
        verified_at: string | null;
        requires_refund_review: boolean;
        refund_review_reason: string | null;
        refund_review_flagged_at: string | null;
        refunded: boolean;
        txRef: string;
      }
    ): Promise<{ orderId: string; paymentId: string }> => {
      const orderRes = await directClient.query<{ id: string }>(
        `INSERT INTO public.orders (
           order_reference, customer_id, order_status, cancellation_reason, cancelled_at,
           subtotal_etb, delivery_fee_etb, total_etb, total_quantity, currency, placed_at
         ) VALUES ($1, $2, 'cancelled', 'Cancelled for refund test', now(), 1250.50, 0.00, 1250.50, 1, 'ETB', now())
         RETURNING id`,
        [`REFUND-${suffix}-${payment.txRef}`, customer.id]
      );
      const orderId = orderRes.rows[0].id;
      createdOrderIds.push(orderId);

      let sql = '';
      const params: unknown[] = [];
      if (payment.refunded) {
        sql = `INSERT INTO public.payments (
           order_id, customer_id, provider, tx_ref, provider_reference,
           amount_etb, currency, payment_status, is_server_verified, verified_at,
           requires_refund_review, refund_review_reason, refund_review_flagged_at,
           refunded_at, refunded_by, refund_reference, refund_notes, raw_verification_payload
         ) VALUES ($1, $2, $3, $4, $5, 1250.50, 'ETB', 'refunded', TRUE, now(),
           FALSE, NULL, NULL, now(), $6, 'REF-EXISTING', 'Already refunded', '{}'::jsonb)
         RETURNING id`;
        params.push(orderId, customer.id, payment.provider, payment.txRef, `CHAPA-${payment.txRef}`, adminUser.id);
      } else if (payment.is_server_verified) {
        sql = `INSERT INTO public.payments (
           order_id, customer_id, provider, tx_ref, provider_reference,
           amount_etb, currency, payment_status, is_server_verified, verified_at,
           requires_refund_review, refund_review_reason, refund_review_flagged_at,
           raw_verification_payload
         ) VALUES ($1, $2, $3, $4, $5, 1250.50, 'ETB', $6, TRUE, now(),
           $7, $8, $9, '{}'::jsonb)
         RETURNING id`;
        params.push(
          orderId,
          customer.id,
          payment.provider,
          payment.txRef,
          `CHAPA-${payment.txRef}`,
          payment.payment_status,
          payment.requires_refund_review,
          payment.refund_review_reason,
          payment.refund_review_flagged_at
        );
      } else {
        sql = `INSERT INTO public.payments (
           order_id, customer_id, provider, tx_ref, provider_reference,
           amount_etb, currency, payment_status, is_server_verified, verified_at,
           requires_refund_review, raw_verification_payload
         ) VALUES ($1, $2, $3, $4, $5, 1250.50, 'ETB', $6, FALSE, NULL,
           FALSE, '{}'::jsonb)
         RETURNING id`;
        params.push(
          orderId,
          customer.id,
          payment.provider,
          payment.txRef,
          null,
          payment.payment_status
        );
      }

      const res = await directClient.query<{ id: string }>(sql, params);
      return { orderId, paymentId: res.rows[0].id };
    };

    // Eligible payment with review flag true (chapa)
    const eligibleTrue = await makeCancelledOrder(customerOne, {
      provider: 'chapa',
      payment_status: 'succeeded',
      is_server_verified: true,
      verified_at: 'now',
      requires_refund_review: true,
      refund_review_reason: 'Late success after cancellation',
      refund_review_flagged_at: 'now',
      refunded: false,
      txRef: `TX-${suffix}-ELIG-TRUE`,
    });

    // Eligible payment with review flag false (other provider)
    const eligibleFalse = await makeCancelledOrder(customerTwo, {
      provider: 'other',
      payment_status: 'succeeded',
      is_server_verified: true,
      verified_at: 'now',
      requires_refund_review: false,
      refund_review_reason: null,
      refund_review_flagged_at: null,
      refunded: false,
      txRef: `TX-${suffix}-ELIG-FALSE`,
    });

    // Eligible payments for each provider type
    const providerPayments: { provider: string; paymentId: string }[] = [];
    for (const prov of ['chapa', 'manual_planned', 'other']) {
      const r = await makeCancelledOrder(customerOne, {
        provider: prov,
        payment_status: 'succeeded',
        is_server_verified: true,
        verified_at: 'now',
        requires_refund_review: true,
        refund_review_reason: 'Review reason',
        refund_review_flagged_at: 'now',
        refunded: false,
        txRef: `TX-${suffix}-PROV-${prov}`,
      });
      providerPayments.push({ provider: prov, paymentId: r.paymentId });
    }

    // Not succeeded payment
    const notSucceeded = await makeCancelledOrder(customerOne, {
      provider: 'chapa',
      payment_status: 'initiated',
      is_server_verified: false,
      verified_at: null,
      requires_refund_review: false,
      refund_review_reason: null,
      refund_review_flagged_at: null,
      refunded: false,
      txRef: `TX-${suffix}-NOTSUCC`,
    });

    // Already refunded
    const alreadyRefunded = await makeCancelledOrder(customerOne, {
      provider: 'chapa',
      payment_status: 'refunded',
      is_server_verified: true,
      verified_at: 'now',
      requires_refund_review: false,
      refund_review_reason: null,
      refund_review_flagged_at: null,
      refunded: true,
      txRef: `TX-${suffix}-ALREADYREF`,
    });

    // Concurrency eligible payment
    const concEligible = await makeCancelledOrder(customerTwo, {
      provider: 'chapa',
      payment_status: 'succeeded',
      is_server_verified: true,
      verified_at: 'now',
      requires_refund_review: true,
      refund_review_reason: 'Conc review',
      refund_review_flagged_at: 'now',
      refunded: false,
      txRef: `TX-${suffix}-CONC`,
    });

    // Non-cancelled order with succeeded verified payment
    const nonCancelledOrderRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.orders (
         order_reference, customer_id, order_status,
         subtotal_etb, delivery_fee_etb, total_etb, total_quantity, currency, placed_at
       ) VALUES ($1, $2, 'confirmed', 1250.50, 0.00, 1250.50, 1, 'ETB', now())
       RETURNING id`,
      [`REFUND-${suffix}-NONCANC`, customerOne.id]
    );
    const nonCancelledOrderId = nonCancelledOrderRes.rows[0].id;
    createdOrderIds.push(nonCancelledOrderId);
    const nonCancelledPaymentRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.payments (
         order_id, customer_id, provider, tx_ref, provider_reference,
         amount_etb, currency, payment_status, is_server_verified, verified_at,
         requires_refund_review, raw_verification_payload
       ) VALUES ($1, $2, 'chapa', $3, $4, 1250.50, 'ETB', 'succeeded', TRUE, now(), FALSE, '{}'::jsonb)
       RETURNING id`,
      [nonCancelledOrderId, customerOne.id, `TX-${suffix}-NONCANC`, `CHAPA-NONCANC-${suffix}`]
    );
    const nonCancelledPaymentId = nonCancelledPaymentRes.rows[0].id;

    // A. Authentication and authorization
    {
      const unauth = await apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${eligibleTrue.paymentId}/refund`, {
        body: { refund_reference: 'REF-TEST-123', refund_notes: 'Refund recorded in test' },
      });
      assert.strictEqual(unauth.status, 401);

      const cust = await apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${eligibleTrue.paymentId}/refund`, {
        token: customerOne.accessToken,
        body: { refund_reference: 'REF-TEST-123', refund_notes: 'Refund recorded in test' },
      });
      assert.strictEqual(cust.status, 403);

      const artisan = await apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${eligibleTrue.paymentId}/refund`, {
        token: artisanUser.accessToken,
        body: { refund_reference: 'REF-TEST-123', refund_notes: 'Refund recorded in test' },
      });
      assert.strictEqual(artisan.status, 403);

      const inactive = await apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${eligibleTrue.paymentId}/refund`, {
        token: inactiveAdmin.accessToken,
        body: { refund_reference: 'REF-TEST-123', refund_notes: 'Refund recorded in test' },
      });
      assert.strictEqual(inactive.status, 403);
      pass('A. Authentication and authorization');
    }

    // B. Validation
    {
      const pid = eligibleFalse.paymentId;
      const base = { refund_reference: 'REF-TEST-123', refund_notes: 'Refund recorded in test' };

      // missing body
      const noBody = await apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${pid}/refund`, {
        token: adminUser.accessToken,
      });
      assert.strictEqual(noBody.status, 400);

      // empty body
      const emptyBody = await apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${pid}/refund`, {
        token: adminUser.accessToken,
        body: {},
      });
      assert.strictEqual(emptyBody.status, 400);

      for (const body of [null, [], 'string', 42, { unexpected: true }, { refund_reference: 'abc' }, { refund_notes: 'valid notes here' }]) {
        const res = await apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${pid}/refund`, {
          token: adminUser.accessToken,
          body,
        });
        assert.strictEqual(res.status, 400, `Expected 400 for body ${JSON.stringify(body)}`);
      }

      // too short / too long / whitespace
      const cases = [
        { refund_reference: 'ab', refund_notes: 'Valid notes here' },
        { refund_reference: 'a'.repeat(129), refund_notes: 'Valid notes here' },
        { refund_reference: 'VALID-REF-123', refund_notes: 'no' },
        { refund_reference: 'VALID-REF-123', refund_notes: 'a'.repeat(501) },
        { refund_reference: '   ', refund_notes: 'Valid notes here' },
        { refund_reference: 'VALID-REF-123', refund_notes: '   ' },
      ];
      for (const c of cases) {
        const res = await apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${pid}/refund`, {
          token: adminUser.accessToken,
          body: c,
        });
        assert.strictEqual(res.status, 400, `Expected 400 for ${JSON.stringify(c)}`);
      }

      // invalid uuid
      const badId = await apiRequest(baseUrl, 'POST', '/api/v1/admin/payments/not-a-uuid/refund', {
        token: adminUser.accessToken,
        body: base,
      });
      assert.strictEqual(badId.status, 400);

      // unknown payment
      const unknown = await apiRequest(baseUrl, 'POST', '/api/v1/admin/payments/00000000-0000-0000-0000-000000000000/refund', {
        token: adminUser.accessToken,
        body: base,
      });
      assert.strictEqual(unknown.status, 404);

      // extra field
      const extra = await apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${pid}/refund`, {
        token: adminUser.accessToken,
        body: { ...base, extra: 'x' },
      });
      assert.strictEqual(extra.status, 400);
      pass('B. Validation');
    }

    // C. Eligibility
    {
      // not succeeded
      const ns = await apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${notSucceeded.paymentId}/refund`, {
        token: adminUser.accessToken,
        body: { refund_reference: 'REF-NS-123', refund_notes: 'Should fail not succeeded' },
      });
      assert.strictEqual(ns.status, 409);

      // order not cancelled
      const nc = await apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${nonCancelledPaymentId}/refund`, {
        token: adminUser.accessToken,
        body: { refund_reference: 'REF-NC-123', refund_notes: 'Should fail not cancelled' },
      });
      assert.strictEqual(nc.status, 409);

      // already refunded
      const ar = await apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${alreadyRefunded.paymentId}/refund`, {
        token: adminUser.accessToken,
        body: { refund_reference: 'REF-AR-123', refund_notes: 'Should fail already refunded' },
      });
      assert.strictEqual(ar.status, 409);
      assert.strictEqual(ar.json.error.code, 'PAYMENT_ALREADY_REFUNDED');

      // provider types allowed (no restriction)
      for (const pp of providerPayments) {
        // just check endpoint accepts (will be recorded in D for one of them? We'll use separate eligibleFalse for success)
      }
      pass('C. Eligibility');
    }

    // D. Successful recording (eligibleTrue)
    {
      const beforeChapaCalls = 0;
      const ref = '  REF-SUCCESS-123  ';
      const notes = '  Refund settled via external dashboard  ';
      const res = await apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${eligibleTrue.paymentId}/refund`, {
        token: adminUser.accessToken,
        body: { refund_reference: ref, refund_notes: notes },
      });
      assert.strictEqual(res.status, 200);
      assert.ok(res.json.data.payment);
      assert.ok(res.json.data.history_id);

      const payment = res.json.data.payment;
      assert.strictEqual(payment.payment_status, 'refunded');
      assert.strictEqual(payment.refund_reference, 'REF-SUCCESS-123');
      assert.strictEqual(payment.refund_notes, 'Refund settled via external dashboard');
      assert.strictEqual(payment.requires_refund_review, false);
      assert.strictEqual(payment.refund_review_reason, null);
      assert.strictEqual(payment.refund_review_flagged_at, null);
      assert.ok(payment.refunded_at);
      assert.strictEqual(payment.refunded_by, adminUser.id);
      assert.ok(!('raw_verification_payload' in payment));
      assert.ok(!('idempotency_key' in payment));
      assert.strictEqual(payment.order.order_status, 'cancelled');

      // DB verification
      const dbPay = await directClient.query<{
        payment_status: string;
        refund_reference: string;
        refund_notes: string;
        refunded_by: string;
        requires_refund_review: boolean;
        refund_review_reason: string | null;
        refund_review_flagged_at: string | null;
        raw_verification_payload: any;
      }>(
        `SELECT payment_status, refund_reference, refund_notes, refunded_by,
                requires_refund_review, refund_review_reason, refund_review_flagged_at,
                raw_verification_payload
         FROM public.payments WHERE id = $1`,
        [eligibleTrue.paymentId]
      );
      assert.strictEqual(dbPay.rows[0].payment_status, 'refunded');
      assert.strictEqual(dbPay.rows[0].refund_reference, 'REF-SUCCESS-123');
      assert.strictEqual(dbPay.rows[0].refund_notes, 'Refund settled via external dashboard');
      assert.strictEqual(dbPay.rows[0].refunded_by, adminUser.id);
      assert.strictEqual(dbPay.rows[0].requires_refund_review, false);
      assert.strictEqual(dbPay.rows[0].refund_review_reason, null);
      assert.strictEqual(dbPay.rows[0].refund_review_flagged_at, null);

      // history count
      const histCount = await directClient.query<{ c: string }>(
        `SELECT COUNT(*)::text AS c FROM public.order_status_history WHERE order_id = $1 AND action_type = 'refund_recorded'`,
        [eligibleTrue.orderId]
      );
      assert.strictEqual(histCount.rows[0].c, '1');

      const hist = await directClient.query<{ notes: string; reason: string }>(
        `SELECT notes, reason FROM public.order_status_history WHERE order_id = $1 AND action_type = 'refund_recorded'`,
        [eligibleTrue.orderId]
      );
      assert.ok(hist.rows[0].notes.includes('REF-SUCCESS-123'));
      assert.ok(hist.rows[0].notes.includes('Refund settled via external dashboard'));
      assert.ok(hist.rows[0].notes.includes('Late success after cancellation'));
      assert.ok(hist.rows[0].reason.includes('REF-SUCCESS-123'));

      // history_id matches
      const histById = await directClient.query<{ id: string }>(
        `SELECT id FROM public.order_status_history WHERE id = $1`,
        [res.json.data.history_id]
      );
      assert.strictEqual(histById.rows.length, 1);

      // raw payload intact (service never touches it)
      assert.deepStrictEqual(dbPay.rows[0].raw_verification_payload, {});
      pass('D. Successful recording');
    }

    // E. Eligible payment with review flag false (other provider)
    {
      const res = await apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${eligibleFalse.paymentId}/refund`, {
        token: adminUser.accessToken,
        body: { refund_reference: 'REF-FALSE-123', refund_notes: 'Flag false refund' },
      });
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.json.data.payment.payment_status, 'refunded');
      assert.strictEqual(res.json.data.payment.requires_refund_review, false);
      pass('E. Refund with review flag false');
    }

    // F. Provider types allowed
    {
      for (const pp of providerPayments) {
        const res = await apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${pp.paymentId}/refund`, {
          token: adminUser.accessToken,
          body: { refund_reference: `REF-PROV-${pp.provider}`, refund_notes: `Refund for ${pp.provider}` },
        });
        assert.strictEqual(res.status, 200, `Expected 200 for provider ${pp.provider}`);
        assert.strictEqual(res.json.data.payment.payment_status, 'refunded');
      }
      pass('F. Provider types allowed');
    }

    // G. Concurrency
    {
      const [r1, r2] = await Promise.all([
        apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${concEligible.paymentId}/refund`, {
          token: adminUser.accessToken,
          body: { refund_reference: 'REF-CONC-A', refund_notes: 'Concurrent refund A' },
        }),
        apiRequest(baseUrl, 'POST', `/api/v1/admin/payments/${concEligible.paymentId}/refund`, {
          token: adminUser.accessToken,
          body: { refund_reference: 'REF-CONC-B', refund_notes: 'Concurrent refund B' },
        }),
      ]);
      const statuses = [r1.status, r2.status].sort();
      assert.deepStrictEqual(statuses, [200, 409]);
      const conflict = r1.status === 409 ? r1 : r2;
      assert.strictEqual(conflict.json.error.code, 'PAYMENT_ALREADY_REFUNDED');

      const dbPay = await directClient.query<{ payment_status: string; requires_refund_review: boolean }>(
        `SELECT payment_status, requires_refund_review FROM public.payments WHERE id = $1`,
        [concEligible.paymentId]
      );
      assert.strictEqual(dbPay.rows[0].payment_status, 'refunded');
      assert.strictEqual(dbPay.rows[0].requires_refund_review, false);

      const histCount = await directClient.query<{ c: string }>(
        `SELECT COUNT(*)::text AS c FROM public.order_status_history WHERE order_id = $1 AND action_type = 'refund_recorded'`,
        [concEligible.orderId]
      );
      assert.strictEqual(histCount.rows[0].c, '1');
      pass('G. Concurrency');
    }

    // H. Error mapping does not misclassify unrelated P0001? (basic: invalid body handled by zod 400)
    {
      // ensure raw payload not readable by admin
      const detail = await apiRequest(baseUrl, 'GET', `/api/v1/admin/payments/${alreadyRefunded.paymentId}`, {
        token: adminUser.accessToken,
      });
      assert.strictEqual(detail.status, 200);
      assert.ok(!('raw_verification_payload' in detail.json.data.payment));
      assert.ok(!('idempotency_key' in detail.json.data.payment));
      pass('H. Security checks');
    }

    console.log('\nAll Phase 3 Admin Payment Refund API tests passed cleanly!');
  } finally {
    // Cleanup order_status_history (append-only) for touched orders
    if (createdOrderIds.length > 0) {
      try {
        await directClient.query('BEGIN');
        await directClient.query(
          `ALTER TABLE public.order_status_history DISABLE TRIGGER trg_prevent_order_status_history_mutation`
        );
        await directClient.query(
          `DELETE FROM public.order_status_history WHERE order_id = ANY($1::uuid[])`,
          [createdOrderIds]
        );
        await directClient.query(
          `ALTER TABLE public.order_status_history ENABLE TRIGGER trg_prevent_order_status_history_mutation`
        );
        await directClient.query('COMMIT');
      } catch {
        await directClient.query('ROLLBACK').catch(() => {});
      }
      await directClient
        .query(`DELETE FROM public.payments WHERE order_id = ANY($1::uuid[])`, [createdOrderIds])
        .catch(() => {});
      await directClient
        .query(`DELETE FROM public.orders WHERE id = ANY($1::uuid[])`, [createdOrderIds])
        .catch(() => {});
    }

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
        .query(`DELETE FROM public.categories WHERE id = ANY($1::uuid[])`, [createdCategoryIds])
        .catch(() => {});
    }
    await directClient.end().catch(() => {});
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    if (closePool) await pool.end().catch(() => {});
  }
}

if (require.main === module) {
  runPhase3AdminPaymentRefundTests(true).catch((err) => {
    console.error(
      'Phase 3 Admin Payment Refund API test suite failed:',
      err instanceof Error ? err.message : err
    );
    process.exit(1);
  });
}
