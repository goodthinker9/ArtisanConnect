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
  verifyChapaWebhookSignature,
} from '../modules/payments/payments.service';
import {
  apiRequest,
  createAndSignInSupabaseUser,
  deleteSupabaseUser,
} from './testHelpers';

type MockVerifyScenario =
  | {
      kind: 'verify_response';
      status?: number;
      body: unknown;
    }
  | {
      kind: 'timeout';
    };

type MockHostedScenario =
  | {
      kind: 'success';
      checkoutUrl?: string;
    }
  | {
      kind: 'http_error';
      status: number;
      body: unknown;
    }
  | {
      kind: 'malformed_json';
    }
  | {
      kind: 'timeout';
    };

function signWebhookBody(rawBody: string, secret: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(Buffer.from(rawBody, 'utf8'))
    .digest('hex');
}

function signChapaSecretHeader(secret: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(secret, 'utf8')
    .digest('hex');
}

async function rawWebhookPost(
  baseUrl: string,
  rawBody: string,
  headers?: Record<string, string>
): Promise<{ status: number; json: Record<string, any> }> {
  const resp = await fetch(`${baseUrl}/api/v1/webhooks/chapa`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(headers ?? {}),
    },
    body: rawBody,
  });
  const json = (await resp.json()) as Record<string, any>;
  return { status: resp.status, json };
}

export async function runPhase3CustomerPaymentsTests(
  closePool = false
): Promise<void> {
  const suffix = crypto.randomBytes(4).toString('hex');
  const createdUserIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdOrderIds: string[] = [];
  const directClient = createDirectClient();

  const testPrivateKey = `CHASECK_TEST_SENTINEL_${suffix}`;
  const testWebhookSecret = `CHAPA_WH_SECRET_SENTINEL_${suffix}`;
  const rawPayloadSentinel = `RAW_CHAPA_SENSITIVE_TOKEN_${suffix}`;

  let nextHostedScenario: MockHostedScenario = { kind: 'success' };
  const hostedCalls: Array<{
    url: string;
    idempotencyKey: string | null;
    body: Record<string, any>;
  }> = [];

  const verifyScenariosByTxRef = new Map<string, MockVerifyScenario[]>();
  const defaultVerifyFallback = new Map<string, MockVerifyScenario>();
  const verifyCalls: string[] = [];

  const mockFetch: FetchLike = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = (init?.method ?? 'GET').toUpperCase();
    const headersObj = (init?.headers ?? {}) as Record<string, string>;

    assert.strictEqual(
      headersObj.Authorization,
      `Bearer ${testPrivateKey}`,
      'Expected Chapa Authorization Bearer header with testPrivateKey'
    );

    if (method === 'POST' && url.endsWith('/payments/hosted')) {
      const parsedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, any>;
      hostedCalls.push({
        url,
        idempotencyKey: headersObj['Idempotency-Key'] ?? null,
        body: parsedBody,
      });

      const scenario = nextHostedScenario;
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
      if (scenario.kind === 'malformed_json') {
        return new Response('<html>502 Bad Gateway</html>', {
          status: 502,
          headers: { 'Content-Type': 'text/html' },
        });
      }
      if (scenario.kind === 'http_error') {
        return new Response(JSON.stringify(scenario.body), {
          status: scenario.status,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (scenario.kind !== 'success') {
        throw new Error(`Unexpected scenario state: ${scenario.kind}`);
      }

      const checkoutUrl =
        scenario.checkoutUrl ??
        `https://checkout.chapa.global/checkout/payment/test-${parsedBody.merchant_reference}`;
      return new Response(
        JSON.stringify({
          status: 'success',
          message: 'Hosted Link',
          data: {
            checkout_url: checkoutUrl,
            created_at: '2026-12-21T06:00:00Z',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const verifyMatch = /\/payments\/([^/]+)\/verify$/.exec(url);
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
      webhookSecret: testWebhookSecret,
    },
  });

  const server: http.Server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  // Capture console logs/errors inside try/finally so uncaught setup errors still log normally.
  const capturedLogs: string[] = [];
  const origConsoleError = console.error;
  const origConsoleLog = console.log;

  await directClient.connect();

  const getPaymentNotifications = async (paymentId: string) => {
    const res = await directClient.query<{
      id: string;
      recipient_user_id: string;
      notification_type: string;
      title: string;
      body: string;
      related_entity_type: string | null;
      related_entity_id: string | null;
      metadata: Record<string, unknown>;
      idempotency_key: string | null;
    }>(
      `SELECT id, recipient_user_id, notification_type, title, body,
              related_entity_type, related_entity_id, metadata, idempotency_key
       FROM public.notifications
       WHERE related_entity_type = 'payment' AND related_entity_id = $1
       ORDER BY created_at ASC, id ASC`,
      [paymentId]
    );
    return res.rows;
  };

  const getArtisanOrderNotifications = async (orderId: string) => {
    const res = await directClient.query<{
      id: string;
      recipient_user_id: string;
      notification_type: string;
      title: string;
      body: string;
      related_entity_type: string | null;
      related_entity_id: string | null;
      metadata: Record<string, unknown>;
      idempotency_key: string | null;
    }>(
      `SELECT id, recipient_user_id, notification_type, title, body,
              related_entity_type, related_entity_id, metadata, idempotency_key
       FROM public.notifications
       WHERE idempotency_key LIKE $1
       ORDER BY recipient_user_id ASC, id ASC`,
      [`new_order_received:${orderId}:%`]
    );
    return res.rows;
  };

  try {
    console.error = (...args: unknown[]) => {
      capturedLogs.push(
        args
          .map((a) => (typeof a === 'string' ? a : JSON.stringify(a)))
          .join(' ')
      );
    };
    // 1. Seed users (customer A, customer B, suspended customer C, artisan) & product
    const customerA = await createAndSignInSupabaseUser(
      `pay-ca-${suffix}@example.com`,
      'Abebe Bikila'
    );
    const customerB = await createAndSignInSupabaseUser(
      `pay-cb-${suffix}@example.com`,
      'Tirunesh Dibaba'
    );
    const suspendedCust = await createAndSignInSupabaseUser(
      `pay-susp-${suffix}@example.com`,
      'Suspended User'
    );
    const artisanUser = await createAndSignInSupabaseUser(
      `pay-art-${suffix}@example.com`,
      'Master Weaver'
    );
    const artisanTwoUser = await createAndSignInSupabaseUser(
      `pay-art2-${suffix}@example.com`,
      'Second Weaver'
    );
    const unrelatedArtisanUser = await createAndSignInSupabaseUser(
      `pay-art-unrelated-${suffix}@example.com`,
      'Unrelated Weaver'
    );
    createdUserIds.push(
      customerA.id,
      customerB.id,
      suspendedCust.id,
      artisanUser.id,
      artisanTwoUser.id,
      unrelatedArtisanUser.id
    );

    await directClient.query(
      `UPDATE public.users SET account_status = 'suspended' WHERE id = $1`,
      [suspendedCust.id]
    );
    await directClient.query(
      `UPDATE public.users SET role = 'artisan' WHERE id = ANY($1::uuid[])`,
      [[artisanUser.id, artisanTwoUser.id, unrelatedArtisanUser.id]]
    );
    await directClient.query(
      `UPDATE public.users SET phone_number = '+251911223344' WHERE id = $1`,
      [customerA.id]
    );

    const catRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.categories (name, slug, is_active, display_order)
       VALUES ($1, $2, TRUE, 995) RETURNING id`,
      [`Payment Test Cat ${suffix}`, `pay-test-cat-${suffix}`]
    );
    createdCategoryIds.push(catRes.rows[0].id);

    const apRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.artisan_profiles (
         user_id, business_name, slug, craft_specialty, region, city,
         verification_status, is_accepting_orders, verified_at
       )
       VALUES ($1, $2, $3, 'Weaving', 'Addis Ababa', 'Bole', 'approved', TRUE, now())
       RETURNING id`,
      [artisanUser.id, `Pay Shop ${suffix}`, `pay-shop-${suffix}`]
    );
    const artisanOneProfileId = apRes.rows[0].id;

    const apTwoRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.artisan_profiles (
         user_id, business_name, slug, craft_specialty, region, city,
         verification_status, is_accepting_orders, verified_at
       )
       VALUES ($1, $2, $3, 'Weaving', 'Addis Ababa', 'Bole', 'approved', TRUE, now())
       RETURNING id`,
      [artisanTwoUser.id, `Pay Shop Two ${suffix}`, `pay-shop-two-${suffix}`]
    );
    const artisanTwoProfileId = apTwoRes.rows[0].id;

    await directClient.query(
      `INSERT INTO public.artisan_profiles (
         user_id, business_name, slug, craft_specialty, region, city,
         verification_status, is_accepting_orders, verified_at
       )
       VALUES ($1, $2, $3, 'Weaving', 'Addis Ababa', 'Bole', 'approved', TRUE, now())`,
      [unrelatedArtisanUser.id, `Pay Shop Unrelated ${suffix}`, `pay-shop-unrelated-${suffix}`]
    );

    const prodRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.products (
         artisan_profile_id, category_id, name, slug, description,
         base_price_etb, origin_region, status, published_at
       )
       VALUES ($1, $2, $3, $4, 'Handwoven cotton shawl', 1250.50, 'Addis Ababa', 'published', now())
       RETURNING id`,
      [artisanOneProfileId, catRes.rows[0].id, `Pay Shawl ${suffix}`, `pay-shawl-${suffix}`]
    );

    const varRes = await directClient.query<{ id: string }>(
      `UPDATE public.product_variants
       SET price_etb = 1250.50, stock_quantity = 40, is_available = TRUE
       WHERE product_id = $1 AND is_default = TRUE
       RETURNING id`,
      [prodRes.rows[0].id]
    );
    const variantId = varRes.rows[0].id;

    const createArtisanProduct = async (
      artisanProfileId: string,
      name: string,
      slug: string
    ): Promise<string> => {
      const productRes = await directClient.query<{ id: string }>(
        `INSERT INTO public.products (
           artisan_profile_id, category_id, name, slug, description,
           base_price_etb, origin_region, status, published_at
         )
         VALUES ($1, $2, $3, $4, 'Handwoven cotton shawl', 1250.50, 'Addis Ababa', 'published', now())
         RETURNING id`,
        [artisanProfileId, catRes.rows[0].id, name, slug]
      );
      const variantRes = await directClient.query<{ id: string }>(
        `UPDATE public.product_variants
         SET price_etb = 1250.50, stock_quantity = 40, is_available = TRUE
         WHERE product_id = $1 AND is_default = TRUE
         RETURNING id`,
        [productRes.rows[0].id]
      );
      return variantRes.rows[0].id;
    };

    const variantTwoId = await createArtisanProduct(
      artisanTwoProfileId,
      `Pay Shawl Two ${suffix}`,
      `pay-shawl-two-${suffix}`
    );
    const variantThreeId = await createArtisanProduct(
      artisanTwoProfileId,
      `Pay Shawl Three ${suffix}`,
      `pay-shawl-three-${suffix}`
    );

    const createOrderViaApi = async (
      token: string,
      keySuffix: string
    ): Promise<{ id: string; order_reference: string; total_etb: number }> => {
      const addCart = await apiRequest(baseUrl, 'POST', '/api/v1/cart/items', {
        token,
        body: { product_variant_id: variantId, quantity: 1 },
      });
      assert.strictEqual(addCart.status, 201);

      const orderResp = await apiRequest(baseUrl, 'POST', '/api/v1/orders', {
        token,
        body: {
          delivery_address: {
            recipient_name: 'Abebe Bikila',
            phone_number: '+251911223344',
            region: 'Addis Ababa',
            city: 'Bole',
            street_address: 'Cameroon Street 22',
          },
          idempotency_key: `ord-${suffix}-${keySuffix}`,
        },
      });
      assert.strictEqual(orderResp.status, 201);
      const order = orderResp.json.data.order;
      createdOrderIds.push(order.id);
      return {
        id: order.id,
        order_reference: order.order_reference,
        total_etb: order.total_etb,
      };
    };

    const createOrderWithItems = async (
      token: string,
      keySuffix: string,
      items: Array<{ variantId: string; quantity: number }>
    ): Promise<{ id: string; order_reference: string; total_etb: number }> => {
      for (const item of items) {
        const addCart = await apiRequest(baseUrl, 'POST', '/api/v1/cart/items', {
          token,
          body: { product_variant_id: item.variantId, quantity: item.quantity },
        });
        assert.strictEqual(addCart.status, 201);
      }
      const orderResp = await apiRequest(baseUrl, 'POST', '/api/v1/orders', {
        token,
        body: {
          delivery_address: {
            recipient_name: 'Abebe Bikila',
            phone_number: '+251911223344',
            region: 'Addis Ababa',
            city: 'Bole',
            street_address: 'Cameroon Street 22',
          },
          idempotency_key: `ord-${suffix}-${keySuffix}`,
        },
      });
      assert.strictEqual(orderResp.status, 201);
      const order = orderResp.json.data.order;
      createdOrderIds.push(order.id);
      return {
        id: order.id,
        order_reference: order.order_reference,
        total_etb: order.total_etb,
      };
    };

    const orderA1 = await createOrderViaApi(customerA.accessToken, 'a1');
    assert.strictEqual(orderA1.total_etb, 1250.5);

    // 2. Unauthenticated, inactive customer, cross-customer, and validation checks (#2, #3, #4, #5, #6)
    const unauthInit = await apiRequest(baseUrl, 'POST', '/api/v1/payments/initiate', {
      body: { order_id: orderA1.id, idempotency_key: 'unauth' },
    });
    assert.strictEqual(unauthInit.status, 401);

    const suspInit = await apiRequest(baseUrl, 'POST', '/api/v1/payments/initiate', {
      token: suspendedCust.accessToken,
      body: { order_id: orderA1.id, idempotency_key: 'susp' },
    });
    assert.strictEqual(suspInit.status, 403);
    assert.strictEqual(suspInit.json.error.code, 'ACCOUNT_INACTIVE');

    const crossInit = await apiRequest(baseUrl, 'POST', '/api/v1/payments/initiate', {
      token: customerB.accessToken,
      body: { order_id: orderA1.id, idempotency_key: 'cross' },
    });
    assert.strictEqual(crossInit.status, 404);

    // Client-supplied amount / currency rejected (#5)
    const tamperAmount = await apiRequest(baseUrl, 'POST', '/api/v1/payments/initiate', {
      token: customerA.accessToken,
      body: { order_id: orderA1.id, amount: 100, currency: 'USD' },
    });
    assert.strictEqual(tamperAmount.status, 400);

    // Invalid order ID & invalid idempotency key rejected (#6)
    const badUuid = await apiRequest(baseUrl, 'POST', '/api/v1/payments/initiate', {
      token: customerA.accessToken,
      body: { order_id: 'not-a-uuid', idempotency_key: 'k1' },
    });
    assert.strictEqual(badUuid.status, 400);

    const badIdem = await apiRequest(baseUrl, 'POST', '/api/v1/payments/initiate', {
      token: customerA.accessToken,
      body: { order_id: orderA1.id, idempotency_key: '   ' },
    });
    assert.strictEqual(badIdem.status, 400);

    // 2b. Return URL strict HTTPS validation (#6 return URL tests)
    for (const badReturnUrl of [
      'artisanconnect://payment',
      'exp://192.168.1.20:8081/--/payment',
      'http://example.com/payment',
      'https://user:pass@example.com/payment',
      'not-a-url',
      'https://',
    ]) {
      const badReturnRes = await apiRequest(baseUrl, 'POST', '/api/v1/payments/initiate', {
        token: customerA.accessToken,
        body: {
          order_id: orderA1.id,
          idempotency_key: 'idem-bad-return',
          return_url: badReturnUrl,
        },
      });
      assert.strictEqual(
        badReturnRes.status,
        400,
        `Expected 400 for return_url=${badReturnUrl}, got ${badReturnRes.status}`
      );
    }

    // 3. Provider initiation error & safe error logging (#8, #9 + Chapa 400 safe logging)
    const piiErrorEmail = `victim-${suffix}@example.com`;
    const logsBefore400 = capturedLogs.length;
    nextHostedScenario = {
      kind: 'http_error',
      status: 400,
      body: {
        status: 'error',
        message: `Callback URL invalid for ${piiErrorEmail} using ${testPrivateKey}`,
        error: {
          code: 'INVALID_FORMAT',
          details: {
            email: piiErrorEmail,
            authorization: `Bearer ${testPrivateKey}`,
          },
        },
      },
    };
    const errInit = await apiRequest(baseUrl, 'POST', '/api/v1/payments/initiate', {
      token: customerA.accessToken,
      body: { order_id: orderA1.id, idempotency_key: 'idem-a1-retry' },
    });
    assert.strictEqual(errInit.status, 502);
    assert.strictEqual(errInit.json.error.code, 'PAYMENT_GATEWAY_ERROR');
    assert.ok(!JSON.stringify(errInit.json).includes(piiErrorEmail));
    assert.ok(!JSON.stringify(errInit.json).includes(testPrivateKey));
    const logsAddedOn400 = capturedLogs.slice(logsBefore400).join('\n');
    assert.ok(!logsAddedOn400.includes(piiErrorEmail), 'PII leaked into Chapa error logs!');
    assert.ok(!logsAddedOn400.includes(testPrivateKey), 'Private key leaked into Chapa error logs!');
    if (logsAddedOn400.length > 0) {
      assert.ok(logsAddedOn400.includes('INVALID_FORMAT'));
    }

    // Timeout on replay with same idempotency_key -> 504, still 1 DB row (#9)
    nextHostedScenario = { kind: 'timeout' };
    const timeoutInit = await apiRequest(baseUrl, 'POST', '/api/v1/payments/initiate', {
      token: customerA.accessToken,
      body: { order_id: orderA1.id, idempotency_key: 'idem-a1-retry' },
    });
    assert.strictEqual(timeoutInit.status, 504);
    assert.strictEqual(timeoutInit.json.error.code, 'PAYMENT_GATEWAY_TIMEOUT');

    // Malformed non-JSON response -> 502 (#8)
    nextHostedScenario = { kind: 'malformed_json' };
    const badJsonInit = await apiRequest(baseUrl, 'POST', '/api/v1/payments/initiate', {
      token: customerA.accessToken,
      body: { order_id: orderA1.id, idempotency_key: 'idem-a1-retry' },
    });
    assert.strictEqual(badJsonInit.status, 502);

    // 4. Same idempotency_key succeeds on provider recovery with valid HTTPS return_url without duplicating DB row (#1, #7)
    nextHostedScenario = { kind: 'success' };
    const okInit = await apiRequest(baseUrl, 'POST', '/api/v1/payments/initiate', {
      token: customerA.accessToken,
      body: {
        order_id: orderA1.id,
        idempotency_key: 'idem-a1-retry',
        return_url: 'https://payments.artisanconnect.example/return',
      },
    });
    assert.strictEqual(okInit.status, 200); // replay of the single initiated DB row
    const pay1 = okInit.json.data;
    assert.strictEqual(pay1.order_id, orderA1.id);
    assert.strictEqual(pay1.order_reference, orderA1.order_reference);
    assert.strictEqual(pay1.amount_etb, 1250.5);
    assert.strictEqual(pay1.amount_minor, 125050);
    assert.strictEqual(pay1.currency, 'ETB');
    assert.strictEqual(pay1.payment_status, 'initiated');
    assert.strictEqual(pay1.is_replay, true);
    assert.ok(pay1.tx_ref.length <= 20);
    assert.ok(pay1.checkout_url.startsWith('https://checkout.chapa.global/'));

    // Verify authoritative amount_minor (125050), merchant_reference, and HTTPS return_url sent to Chapa
    const lastHosted = hostedCalls[hostedCalls.length - 1];
    assert.strictEqual(lastHosted.body.amount, 125050);
    assert.strictEqual(lastHosted.body.currency, 'ETB');
    assert.strictEqual(lastHosted.body.merchant_reference, pay1.tx_ref);
    assert.strictEqual(
      lastHosted.body.return_url,
      'https://payments.artisanconnect.example/return'
    );
    assert.strictEqual(lastHosted.idempotencyKey, `ac-${pay1.tx_ref}`);

    // Different idempotency_key on same order while attempt is active -> 409
    const conflictInit = await apiRequest(baseUrl, 'POST', '/api/v1/payments/initiate', {
      token: customerA.accessToken,
      body: { order_id: orderA1.id, idempotency_key: 'idem-a1-different' },
    });
    assert.strictEqual(conflictInit.status, 409);

    const dbAttemptCount = await directClient.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM public.payments WHERE order_id = $1`,
      [orderA1.id]
    );
    assert.strictEqual(dbAttemptCount.rows[0]?.cnt, '1');

    // Fresh order initiates with omitted return_url -> 201 and return_url omitted (#1)
    const orderA2 = await createOrderViaApi(customerA.accessToken, 'a2');
    const freshInit = await apiRequest(baseUrl, 'POST', '/api/v1/payments/initiate', {
      token: customerA.accessToken,
      body: { order_id: orderA2.id, idempotency_key: 'idem-a2-1' },
    });
    assert.strictEqual(freshInit.status, 201);
    assert.strictEqual(freshInit.json.data.is_replay, false);
    assert.strictEqual(hostedCalls[hostedCalls.length - 1]?.body.return_url, undefined);
    const pay2 = freshInit.json.data;

    // 5. Verification checks (#10, #12, #13, #14, #15)
    // Other customer cannot verify customer A's transaction (#10)
    const crossVerify = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/payments/${pay1.tx_ref}/verify`,
      { token: customerB.accessToken }
    );
    assert.strictEqual(crossVerify.status, 404);

    // Merchant-reference mismatch rejected (#13)
    verifyScenariosByTxRef.set(pay1.tx_ref, [
      {
        kind: 'verify_response',
        body: {
          status: 'success',
          data: {
            chapa_reference: `CHAPA-MM-${suffix}`,
            merchant_reference: 'WRONG-REF-999',
            amount: 125050,
            currency: 'ETB',
            status: 'SUCCESS',
          },
        },
      },
      // Amount mismatch rejected (#14)
      {
        kind: 'verify_response',
        body: {
          status: 'success',
          data: {
            chapa_reference: `CHAPA-AMT-${suffix}`,
            merchant_reference: pay1.tx_ref,
            amount: 125049,
            currency: 'ETB',
            status: 'SUCCESS',
          },
        },
      },
      // Currency mismatch rejected (#15)
      {
        kind: 'verify_response',
        body: {
          status: 'success',
          data: {
            chapa_reference: `CHAPA-CUR-${suffix}`,
            merchant_reference: pay1.tx_ref,
            amount: 125050,
            currency: 'USD',
            status: 'SUCCESS',
          },
        },
      },
      // Failed verification records failed without confirming order (#12)
      {
        kind: 'verify_response',
        body: {
          status: 'success',
          data: {
            chapa_reference: `CHAPA-FAIL-${suffix}`,
            merchant_reference: pay1.tx_ref,
            amount: 125050,
            currency: 'ETB',
            status: 'FAILED',
            reason: 'Insufficient balance',
            secret_token: rawPayloadSentinel,
          },
        },
      },
    ]);

    const refMismatch = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/payments/${pay1.tx_ref}/verify`,
      { token: customerA.accessToken }
    );
    assert.strictEqual(refMismatch.status, 502);
    assert.strictEqual(refMismatch.json.error.code, 'PAYMENT_REFERENCE_MISMATCH');

    const amtMismatch = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/payments/${pay1.tx_ref}/verify`,
      { token: customerA.accessToken }
    );
    assert.strictEqual(amtMismatch.status, 502);
    assert.strictEqual(amtMismatch.json.error.code, 'PAYMENT_AMOUNT_MISMATCH');

    const curMismatch = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/payments/${pay1.tx_ref}/verify`,
      { token: customerA.accessToken }
    );
    assert.strictEqual(curMismatch.status, 502);
    assert.strictEqual(curMismatch.json.error.code, 'PAYMENT_CURRENCY_MISMATCH');

    const failedVerify = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/payments/${pay1.tx_ref}/verify`,
      { token: customerA.accessToken }
    );
    assert.strictEqual(failedVerify.status, 200);
    assert.strictEqual(failedVerify.json.data.payment_status, 'failed');
    assert.strictEqual(failedVerify.json.data.is_server_verified, false);
    assert.strictEqual(failedVerify.json.data.order_status, 'pending');
    assert.strictEqual(failedVerify.json.data.provider_reference, null);
    assert.ok(!JSON.stringify(failedVerify.json).includes(rawPayloadSentinel));

    const failedPaymentNotifs = await getPaymentNotifications(pay1.payment_id);
    assert.strictEqual(failedPaymentNotifs.length, 1, 'failed payment must create exactly one notification');
    assert.strictEqual(failedPaymentNotifs[0].notification_type, 'payment_failed');
    assert.strictEqual(failedPaymentNotifs[0].recipient_user_id, customerA.id);
    const failedNotifText = JSON.stringify(failedPaymentNotifs[0]);
    assert.ok(!failedNotifText.includes(rawPayloadSentinel), 'raw provider payload leaked into notification');
    assert.ok(!failedNotifText.includes('Insufficient balance'), 'provider failure reason leaked into notification');

    // Customer retries orderA1 with a new idempotency key after failure, then succeeds (#11)
    const retryInit = await apiRequest(baseUrl, 'POST', '/api/v1/payments/initiate', {
      token: customerA.accessToken,
      body: { order_id: orderA1.id, idempotency_key: 'idem-a1-retry-2' },
    });
    assert.strictEqual(retryInit.status, 201);
    const pay1Retry = retryInit.json.data;
    assert.notStrictEqual(pay1Retry.tx_ref, pay1.tx_ref);

    defaultVerifyFallback.set(pay1Retry.tx_ref, {
      kind: 'verify_response',
      body: {
        status: 'success',
        data: {
          chapa_reference: `CHAPA-OK-${suffix}`,
          merchant_reference: pay1Retry.tx_ref,
          amount: 125050,
          currency: 'ETB',
          status: 'SUCCESS',
          payment_method: 'telebirr',
          internal_gateway_secret: rawPayloadSentinel,
        },
      },
    });

    const okVerify = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/payments/${pay1Retry.tx_ref}/verify`,
      { token: customerA.accessToken }
    );
    assert.strictEqual(okVerify.status, 200);
    assert.strictEqual(okVerify.json.data.payment_status, 'succeeded');
    assert.strictEqual(okVerify.json.data.is_server_verified, true);
    assert.strictEqual(okVerify.json.data.order_status, 'confirmed');
    assert.strictEqual(okVerify.json.data.provider_reference, `CHAPA-OK-${suffix}`);
    assert.strictEqual(okVerify.json.data.outcome, 'confirmed');
    assert.ok(!JSON.stringify(okVerify.json).includes(rawPayloadSentinel));
    assert.ok(!('raw_verification_payload' in okVerify.json.data));

    const succeededPaymentNotifs = await getPaymentNotifications(pay1Retry.payment_id);
    assert.strictEqual(succeededPaymentNotifs.length, 1, 'confirmed payment must create exactly one notification');
    assert.strictEqual(succeededPaymentNotifs[0].notification_type, 'payment_succeeded');
    assert.strictEqual(succeededPaymentNotifs[0].recipient_user_id, customerA.id);
    assert.ok(!JSON.stringify(succeededPaymentNotifs[0]).includes(rawPayloadSentinel));

    // Already-verified payment must not create another notification.
    const alreadyVerifyRes = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/payments/${pay1Retry.tx_ref}/verify`,
      { token: customerA.accessToken }
    );
    assert.strictEqual(alreadyVerifyRes.status, 200);
    assert.strictEqual(alreadyVerifyRes.json.data.outcome, 'already_verified');
    const succeededPaymentNotifsAfter = await getPaymentNotifications(pay1Retry.payment_id);
    assert.strictEqual(succeededPaymentNotifsAfter.length, 1);

    const orderA1ArtisanNotifs = await getArtisanOrderNotifications(orderA1.id);
    assert.strictEqual(orderA1ArtisanNotifs.length, 1, 'confirmed payment must notify the artisan once');
    assert.strictEqual(orderA1ArtisanNotifs[0].recipient_user_id, artisanUser.id);
    assert.strictEqual(orderA1ArtisanNotifs[0].notification_type, 'new_order');
    assert.strictEqual(orderA1ArtisanNotifs[0].title, 'New order received');
    const orderA1ArtisanNotifsAfter = await getArtisanOrderNotifications(orderA1.id);
    assert.strictEqual(orderA1ArtisanNotifsAfter.length, 1, 'already-verified must not duplicate artisan notification');

    // Order detail endpoint also never returns raw payload (#22)
    const orderDetail = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/orders/${orderA1.id}`,
      { token: customerA.accessToken }
    );
    assert.strictEqual(orderDetail.status, 200);
    assert.strictEqual(orderDetail.json.data.order.order_status, 'confirmed');
    assert.ok(!JSON.stringify(orderDetail.json).includes(rawPayloadSentinel));

    // 6. Webhook tests (#16, #17, #18, #19, #20, #21 + x-chapa-signature & chapa-signature compatibility)
    const prettyBody = `{\n  "webhook_type" : "payment",\n  "event" : "payment.success",\n  "status" : "success",\n  "currency" : "ETB",\n  "amount" : "125050",\n  "merchant_reference" : "${pay2.tx_ref}",\n  "chapa_reference" : "CHAPA-WH-${suffix}"\n}`;
    const compactBody = JSON.stringify(JSON.parse(prettyBody));
    const validChapaSecretSig = signChapaSecretHeader(testWebhookSecret);
    const invalidHexSig = 'a'.repeat(64);
    const nonHexSig = 'z'.repeat(64);

    // 6a. Direct verification checks covering all 10 dual-signature matrix combinations
    assert.strictEqual(
      verifyChapaWebhookSignature(
        Buffer.from(prettyBody, 'utf8'),
        { xChapaSignature: signWebhookBody(prettyBody, testWebhookSecret) },
        testWebhookSecret
      ),
      true
    );
    assert.strictEqual(
      verifyChapaWebhookSignature(
        Buffer.from(prettyBody, 'utf8'),
        { chapaSignature: validChapaSecretSig },
        testWebhookSecret
      ),
      true
    );
    assert.strictEqual(
      verifyChapaWebhookSignature(
        Buffer.from(prettyBody, 'utf8'),
        {
          xChapaSignature: signWebhookBody(prettyBody, testWebhookSecret),
          chapaSignature: validChapaSecretSig,
        },
        testWebhookSecret
      ),
      true
    );
    // Both present, only x-chapa-signature valid -> accepted
    assert.strictEqual(
      verifyChapaWebhookSignature(
        Buffer.from(prettyBody, 'utf8'),
        {
          xChapaSignature: signWebhookBody(prettyBody, testWebhookSecret),
          chapaSignature: invalidHexSig,
        },
        testWebhookSecret
      ),
      true
    );
    // Both present, only chapa-signature valid -> accepted
    assert.strictEqual(
      verifyChapaWebhookSignature(
        Buffer.from(prettyBody, 'utf8'),
        {
          xChapaSignature: invalidHexSig,
          chapaSignature: validChapaSecretSig,
        },
        testWebhookSecret
      ),
      true
    );
    // Algorithm cross-swap MUST fail (chapa-signature != raw-body HMAC; x-chapa-signature != secret-self HMAC)
    assert.strictEqual(
      verifyChapaWebhookSignature(
        Buffer.from(prettyBody, 'utf8'),
        { chapaSignature: signWebhookBody(prettyBody, testWebhookSecret) },
        testWebhookSecret
      ),
      false
    );
    assert.strictEqual(
      verifyChapaWebhookSignature(
        Buffer.from(prettyBody, 'utf8'),
        { xChapaSignature: validChapaSecretSig },
        testWebhookSecret
      ),
      false
    );

    // 6b. HTTP Express wire tests for missing, invalid, malformed, modified body, and both-header cases
    // Both headers missing -> 401
    const noSig = await rawWebhookPost(baseUrl, prettyBody);
    assert.strictEqual(noSig.status, 401);

    // Malformed signatures (short, empty, non-hex) -> 401
    const shortSig = await rawWebhookPost(baseUrl, prettyBody, {
      'x-chapa-signature': 'deadbeef',
    });
    assert.strictEqual(shortSig.status, 401);
    const emptyBothSigs = await rawWebhookPost(baseUrl, prettyBody, {
      'x-chapa-signature': '   ',
      'chapa-signature': '',
    });
    assert.strictEqual(emptyBothSigs.status, 401);
    const nonHexSigs = await rawWebhookPost(baseUrl, prettyBody, {
      'x-chapa-signature': nonHexSig,
      'chapa-signature': nonHexSig,
    });
    assert.strictEqual(nonHexSigs.status, 401);

    // Both headers invalid -> 401
    const bothInvalidRes = await rawWebhookPost(baseUrl, prettyBody, {
      'x-chapa-signature': invalidHexSig,
      'chapa-signature': invalidHexSig,
    });
    assert.strictEqual(bothInvalidRes.status, 401);

    // Algorithm cross-swap over HTTP -> 401
    const wrongAlgoChapaSig = await rawWebhookPost(baseUrl, prettyBody, {
      'chapa-signature': signWebhookBody(prettyBody, testWebhookSecret),
    });
    assert.strictEqual(wrongAlgoChapaSig.status, 401);

    // Modified raw body (whitespace difference AND tampered field) -> 401
    const compactSigForPrettyBody = signWebhookBody(compactBody, testWebhookSecret);
    const whitespaceMismatchSig = await rawWebhookPost(baseUrl, prettyBody, {
      'x-chapa-signature': compactSigForPrettyBody,
    });
    assert.strictEqual(whitespaceMismatchSig.status, 401);

    const tamperedAmountBody = prettyBody.replace('"125050"', '"100"');
    const modifiedBodyRes = await rawWebhookPost(baseUrl, tamperedAmountBody, {
      'x-chapa-signature': signWebhookBody(prettyBody, testWebhookSecret),
    });
    assert.strictEqual(modifiedBodyRes.status, 401);

    // Valid signature + invalid payload rejected -> 400 (with x-chapa-signature and with chapa-signature)
    const invalidPayloadRaw = JSON.stringify({
      webhook_type: 'transfer',
      event: 'unknown.event',
      amount: 'not-int',
    });
    const badPayloadRes = await rawWebhookPost(baseUrl, invalidPayloadRaw, {
      'x-chapa-signature': signWebhookBody(invalidPayloadRaw, testWebhookSecret),
    });
    assert.strictEqual(badPayloadRes.status, 400);
    const badPayloadChapaSigRes = await rawWebhookPost(baseUrl, invalidPayloadRaw, {
      'chapa-signature': validChapaSecretSig,
    });
    assert.strictEqual(badPayloadChapaSigRes.status, 400);

    // Valid signature during Chapa verify outage returns retryable 502 and leaves DB unconfirmed (#21)
    const prettySig = signWebhookBody(prettyBody, testWebhookSecret);
    verifyScenariosByTxRef.set(pay2.tx_ref, [
      {
        kind: 'verify_response',
        status: 503,
        body: { status: 'failed', message: 'Temporarily unavailable' },
      },
    ]);
    const outageWebhook = await rawWebhookPost(baseUrl, prettyBody, {
      'x-chapa-signature': prettySig,
    });
    assert.strictEqual(outageWebhook.status, 502);

    const dbOrder2AfterOutage = await directClient.query<{
      order_status: string;
      payment_status: string;
    }>(
      `SELECT o.order_status, p.payment_status
       FROM public.orders o
       JOIN public.payments p ON p.order_id = o.id
       WHERE p.tx_ref = $1`,
      [pay2.tx_ref]
    );
    assert.strictEqual(dbOrder2AfterOutage.rows[0]?.order_status, 'pending');
    assert.strictEqual(dbOrder2AfterOutage.rows[0]?.payment_status, 'initiated');

    // Concurrent webhook (using pretty-printed raw body & signature) + customer verify (#18, #20)
    defaultVerifyFallback.set(pay2.tx_ref, {
      kind: 'verify_response',
      body: {
        status: 'success',
        data: {
          chapa_reference: `CHAPA-WH-${suffix}`,
          merchant_reference: pay2.tx_ref,
          amount: 125050,
          currency: 'ETB',
          status: 'SUCCESS',
          secret_payload: rawPayloadSentinel,
        },
      },
    });

    const [whConcurrent, verifyConcurrent] = await Promise.all([
      rawWebhookPost(baseUrl, prettyBody, { 'x-chapa-signature': prettySig }),
      apiRequest(baseUrl, 'POST', `/api/v1/payments/${pay2.tx_ref}/verify`, {
        token: customerA.accessToken,
      }),
    ]);
    assert.strictEqual(whConcurrent.status, 200);
    assert.strictEqual(verifyConcurrent.status, 200);
    assert.strictEqual(whConcurrent.json.data.payment_status, 'succeeded');
    assert.strictEqual(whConcurrent.json.data.order_status, 'confirmed');
    assert.strictEqual(verifyConcurrent.json.data.payment_status, 'succeeded');
    assert.strictEqual(verifyConcurrent.json.data.order_status, 'confirmed');

    // Duplicate webhook deliveries testing all accepted header combinations (#19 + dual-header HTTP 200 checks):
    // (a) Duplicate with x-chapa-signature only
    const dupWebhook = await rawWebhookPost(baseUrl, prettyBody, {
      'x-chapa-signature': prettySig,
    });
    assert.strictEqual(dupWebhook.status, 200);
    assert.strictEqual(dupWebhook.json.data.payment_status, 'succeeded');
    assert.strictEqual(dupWebhook.json.data.outcome, 'already_verified');

    // (b) Valid chapa-signature only -> 200
    const chapaSigOnlyRes = await rawWebhookPost(baseUrl, prettyBody, {
      'chapa-signature': validChapaSecretSig,
    });
    assert.strictEqual(chapaSigOnlyRes.status, 200);
    assert.strictEqual(chapaSigOnlyRes.json.data.outcome, 'already_verified');

    // (c) Both headers valid -> 200
    const bothValidRes = await rawWebhookPost(baseUrl, prettyBody, {
      'x-chapa-signature': prettySig,
      'chapa-signature': validChapaSecretSig,
    });
    assert.strictEqual(bothValidRes.status, 200);
    assert.strictEqual(bothValidRes.json.data.outcome, 'already_verified');

    // (d) Both present, only x-chapa-signature valid -> 200
    const onlyXValidRes = await rawWebhookPost(baseUrl, prettyBody, {
      'x-chapa-signature': prettySig,
      'chapa-signature': invalidHexSig,
    });
    assert.strictEqual(onlyXValidRes.status, 200);
    assert.strictEqual(onlyXValidRes.json.data.outcome, 'already_verified');

    // (e) Both present, only chapa-signature valid -> 200
    const onlyChapaValidRes = await rawWebhookPost(baseUrl, prettyBody, {
      'x-chapa-signature': invalidHexSig,
      'chapa-signature': validChapaSecretSig,
    });
    assert.strictEqual(onlyChapaValidRes.status, 200);
    assert.strictEqual(onlyChapaValidRes.json.data.outcome, 'already_verified');

    const pay2Notifs = await getPaymentNotifications(pay2.payment_id);
    assert.strictEqual(pay2Notifs.length, 1, 'webhook retries must not create duplicate notifications');
    assert.strictEqual(pay2Notifs[0].notification_type, 'payment_succeeded');
    assert.strictEqual(pay2Notifs[0].recipient_user_id, customerA.id);

    const orderA2ArtisanNotifs = await getArtisanOrderNotifications(orderA2.id);
    assert.strictEqual(orderA2ArtisanNotifs.length, 1, 'webhook retries must not duplicate artisan notification');
    assert.strictEqual(orderA2ArtisanNotifs[0].recipient_user_id, artisanUser.id);

    // 7. Cancelled-order late verified success preserves refund-review flag (#24)
    const orderA3 = await createOrderViaApi(customerA.accessToken, 'a3');
    const initA3 = await apiRequest(baseUrl, 'POST', '/api/v1/payments/initiate', {
      token: customerA.accessToken,
      body: { order_id: orderA3.id, idempotency_key: 'idem-a3-1' },
    });
    assert.strictEqual(initA3.status, 201);
    const pay3 = initA3.json.data;

    await directClient.query(
      `UPDATE public.orders
       SET order_status = 'cancelled', cancellation_reason = 'Cancelled prior to webhook', cancelled_at = now()
       WHERE id = $1`,
      [orderA3.id]
    );

    defaultVerifyFallback.set(pay3.tx_ref, {
      kind: 'verify_response',
      body: {
        status: 'success',
        data: {
          chapa_reference: `CHAPA-CANCEL-LATE-${suffix}`,
          merchant_reference: pay3.tx_ref,
          amount: 125050,
          currency: 'ETB',
          status: 'SUCCESS',
        },
      },
    });

    const cancelRawBody = JSON.stringify({
      webhook_type: 'payment',
      event: 'payment.success',
      status: 'success',
      currency: 'ETB',
      amount: 125050,
      merchant_reference: pay3.tx_ref,
      chapa_reference: `CHAPA-CANCEL-LATE-${suffix}`,
    });
    const cancelWh = await rawWebhookPost(baseUrl, cancelRawBody, {
      'x-chapa-signature': signWebhookBody(cancelRawBody, testWebhookSecret),
    });
    assert.strictEqual(cancelWh.status, 200);
    assert.strictEqual(cancelWh.json.data.payment_status, 'succeeded');
    assert.strictEqual(cancelWh.json.data.order_status, 'cancelled');
    assert.strictEqual(cancelWh.json.data.requires_refund_review, true);
    assert.strictEqual(cancelWh.json.data.outcome, 'flagged_for_refund_review');

    const cancelledLateNotifs = await getPaymentNotifications(pay3.payment_id);
    assert.strictEqual(cancelledLateNotifs.length, 2, 'cancelled-order late success must create two notifications');
    assert.deepStrictEqual(
      cancelledLateNotifs.map((n) => n.notification_type).sort(),
      ['payment_succeeded', 'system']
    );
    assert.strictEqual(cancelledLateNotifs[0].recipient_user_id, customerA.id);
    assert.strictEqual(cancelledLateNotifs[1].recipient_user_id, customerA.id);
    assert.ok(
      cancelledLateNotifs.some((n) => n.title === 'Refund review required'),
      'refund review notification must be created for cancelled-order late success'
    );

    const cancelledArtisanNotifs = await getArtisanOrderNotifications(orderA3.id);
    assert.strictEqual(cancelledArtisanNotifs.length, 0, 'cancelled order must not notify artisans');

    // 8. Chapa service_fee parsing & reconciliation checks (client unit + manual verify + webhook + DB RPC)
    // 8a. ChapaClient verifyPayment unit checks for zero, missing, null, valid, negative, and malformed service_fee
    const unitVerifyClient = createChapaClient({
      privateKey: testPrivateKey,
      timeoutMs: 80,
      fetchImpl: async (input) => {
        const ref = decodeURIComponent(
          String(input).replace(/^.*\/payments\/([^/]+)\/verify$/, '$1')
        );
        const bodyByRef: Record<string, unknown> = {
          'UNIT-ZERO-FEE': {
            status: 'success',
            data: {
              chapa_reference: 'CH-UNIT-ZERO',
              merchant_reference: 'UNIT-ZERO-FEE',
              amount: 315000,
              service_fee: 0,
              currency: 'ETB',
              status: 'SUCCESS',
            },
          },
          'UNIT-MISSING-FEE': {
            status: 'success',
            data: {
              chapa_reference: 'CH-UNIT-MISS',
              merchant_reference: 'UNIT-MISSING-FEE',
              amount: 315000,
              currency: 'ETB',
              status: 'SUCCESS',
            },
          },
          'UNIT-NULL-FEE': {
            status: 'success',
            data: {
              chapa_reference: 'CH-UNIT-NULL',
              merchant_reference: 'UNIT-NULL-FEE',
              amount: 315000,
              service_fee: null,
              currency: 'ETB',
              status: 'SUCCESS',
            },
          },
          'UNIT-WITH-FEE': {
            status: 'success',
            data: {
              chapa_reference: 'CH-UNIT-FEE',
              merchant_reference: 'UNIT-WITH-FEE',
              amount: '322875',
              service_fee: '7875',
              currency: 'ETB',
              status: 'SUCCESS',
            },
          },
          'UNIT-NEG-FEE': {
            status: 'success',
            data: {
              chapa_reference: 'CH-UNIT-NEG',
              merchant_reference: 'UNIT-NEG-FEE',
              amount: 322875,
              service_fee: -100,
              currency: 'ETB',
              status: 'SUCCESS',
            },
          },
          'UNIT-BAD-FEE': {
            status: 'success',
            data: {
              chapa_reference: 'CH-UNIT-BAD',
              merchant_reference: 'UNIT-BAD-FEE',
              amount: 322875,
              service_fee: '12.34',
              currency: 'ETB',
              status: 'SUCCESS',
            },
          },
        };
        return new Response(JSON.stringify(bodyByRef[ref]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    const unitZero = await unitVerifyClient.verifyPayment('UNIT-ZERO-FEE');
    assert.strictEqual(unitZero.amountMinor, 315000);
    assert.strictEqual(unitZero.serviceFeeMinor, 0);

    const unitMissing = await unitVerifyClient.verifyPayment('UNIT-MISSING-FEE');
    assert.strictEqual(unitMissing.amountMinor, 315000);
    assert.strictEqual(unitMissing.serviceFeeMinor, 0);

    const unitNull = await unitVerifyClient.verifyPayment('UNIT-NULL-FEE');
    assert.strictEqual(unitNull.amountMinor, 315000);
    assert.strictEqual(unitNull.serviceFeeMinor, 0);

    const unitWithFee = await unitVerifyClient.verifyPayment('UNIT-WITH-FEE');
    assert.strictEqual(unitWithFee.amountMinor, 322875);
    assert.strictEqual(unitWithFee.serviceFeeMinor, 7875);

    await assert.rejects(
      () => unitVerifyClient.verifyPayment('UNIT-NEG-FEE'),
      (err: unknown) =>
        err instanceof Error &&
        (err as { code?: string }).code === 'PAYMENT_GATEWAY_ERROR'
    );
    await assert.rejects(
      () => unitVerifyClient.verifyPayment('UNIT-BAD-FEE'),
      (err: unknown) =>
        err instanceof Error &&
        (err as { code?: string }).code === 'PAYMENT_GATEWAY_ERROR'
    );

    // 8b. Manual verification reconciliation matrix & safe diagnostics on Order A4 (expectedMinor = 125050)
    const orderA4 = await createOrderViaApi(customerA.accessToken, 'a4-fee-manual');
    const initA4 = await apiRequest(baseUrl, 'POST', '/api/v1/payments/initiate', {
      token: customerA.accessToken,
      body: { order_id: orderA4.id, idempotency_key: 'idem-a4-fee-manual' },
    });
    assert.strictEqual(initA4.status, 201);
    const pay4 = initA4.json.data;

    verifyScenariosByTxRef.set(pay4.tx_ref, [
      // Incorrect fee-adjusted amount (128176 - 1000 = 127176 !== 125050)
      {
        kind: 'verify_response',
        body: {
          status: 'success',
          data: {
            chapa_reference: `CH-FEE-ADJ-${suffix}`,
            merchant_reference: pay4.tx_ref,
            amount: 128176,
            service_fee: 1000,
            currency: 'ETB',
            status: 'SUCCESS',
          },
        },
      },
      // Underpayment with zero fee
      {
        kind: 'verify_response',
        body: {
          status: 'success',
          data: {
            chapa_reference: `CH-UNDER-${suffix}`,
            merchant_reference: pay4.tx_ref,
            amount: 120000,
            service_fee: 0,
            currency: 'ETB',
            status: 'SUCCESS',
          },
        },
      },
      // Underpayment with positive service_fee
      {
        kind: 'verify_response',
        body: {
          status: 'success',
          data: {
            chapa_reference: `CH-UNDER-FEE-${suffix}`,
            merchant_reference: pay4.tx_ref,
            amount: 125050,
            service_fee: 5000,
            currency: 'ETB',
            status: 'SUCCESS',
          },
        },
      },
      // Service fee equal to reported amount
      {
        kind: 'verify_response',
        body: {
          status: 'success',
          data: {
            chapa_reference: `CH-FEE-EQ-${suffix}`,
            merchant_reference: pay4.tx_ref,
            amount: 125050,
            service_fee: 125050,
            currency: 'ETB',
            status: 'SUCCESS',
          },
        },
      },
      // Service fee greater than reported amount
      {
        kind: 'verify_response',
        body: {
          status: 'success',
          data: {
            chapa_reference: `CH-FEE-GT-${suffix}`,
            merchant_reference: pay4.tx_ref,
            amount: 125050,
            service_fee: 200000,
            currency: 'ETB',
            status: 'SUCCESS',
          },
        },
      },
      // Negative service_fee -> PAYMENT_GATEWAY_ERROR
      {
        kind: 'verify_response',
        body: {
          status: 'success',
          data: {
            chapa_reference: `CH-FEE-NEG-${suffix}`,
            merchant_reference: pay4.tx_ref,
            amount: 128176,
            service_fee: -10,
            currency: 'ETB',
            status: 'SUCCESS',
          },
        },
      },
      // Malformed service_fee -> PAYMENT_GATEWAY_ERROR
      {
        kind: 'verify_response',
        body: {
          status: 'success',
          data: {
            chapa_reference: `CH-FEE-MAL-${suffix}`,
            merchant_reference: pay4.tx_ref,
            amount: 128176,
            service_fee: 'not-a-number',
            currency: 'ETB',
            status: 'SUCCESS',
          },
        },
      },
      // Valid amount + customer-paid service_fee (128176 - 3126 = 125050) -> confirmed!
      {
        kind: 'verify_response',
        body: {
          status: 'success',
          message: 'Payment verification result',
          data: {
            chapa_reference: `CH-FEE-OK-${suffix}`,
            merchant_reference: pay4.tx_ref,
            amount: 128176,
            service_fee: 3126,
            currency: 'ETB',
            status: 'SUCCESS',
            secret_token: rawPayloadSentinel,
          },
        },
      },
    ]);

    const logsBeforeFeeMismatch = capturedLogs.length;
    const badFeeAdjRes = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/payments/${pay4.tx_ref}/verify`,
      { token: customerA.accessToken }
    );
    assert.strictEqual(badFeeAdjRes.status, 502);
    assert.strictEqual(badFeeAdjRes.json.error.code, 'PAYMENT_AMOUNT_MISMATCH');

    const mismatchLogOutput = capturedLogs.slice(logsBeforeFeeMismatch).join('\n');
    if (process.env.NODE_ENV !== 'test') {
      assert.ok(mismatchLogOutput.includes('PAYMENT_AMOUNT_MISMATCH'));
      assert.ok(mismatchLogOutput.includes(pay4.tx_ref));
      assert.ok(mismatchLogOutput.includes('125050'));
      assert.ok(mismatchLogOutput.includes('128176'));
      assert.ok(mismatchLogOutput.includes('3126') === false);
      assert.ok(mismatchLogOutput.includes('1000'));
    }
    assert.ok(!mismatchLogOutput.includes(rawPayloadSentinel));
    assert.ok(!mismatchLogOutput.includes(testPrivateKey));

    for (const expectedErrorCode of [
      'PAYMENT_AMOUNT_MISMATCH',
      'PAYMENT_AMOUNT_MISMATCH',
      'PAYMENT_AMOUNT_MISMATCH',
      'PAYMENT_AMOUNT_MISMATCH',
      'PAYMENT_GATEWAY_ERROR',
      'PAYMENT_GATEWAY_ERROR',
    ]) {
      const rejectRes = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/payments/${pay4.tx_ref}/verify`,
        { token: customerA.accessToken }
      );
      assert.strictEqual(rejectRes.status, 502);
      assert.strictEqual(rejectRes.json.error.code, expectedErrorCode);
    }

    const logsBeforeValidFeeVerify = capturedLogs.length;
    const validFeeVerifyRes = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/payments/${pay4.tx_ref}/verify`,
      { token: customerA.accessToken }
    );
    assert.strictEqual(validFeeVerifyRes.status, 200);
    assert.strictEqual(validFeeVerifyRes.json.data.payment_status, 'succeeded');
    assert.strictEqual(validFeeVerifyRes.json.data.is_server_verified, true);
    assert.strictEqual(validFeeVerifyRes.json.data.order_status, 'confirmed');
    assert.strictEqual(validFeeVerifyRes.json.data.amount_etb, 1250.5);
    assert.strictEqual(validFeeVerifyRes.json.data.amount_minor, 125050);
    assert.strictEqual(
      validFeeVerifyRes.json.data.provider_reference,
      `CH-FEE-OK-${suffix}`
    );
    assert.ok(!JSON.stringify(validFeeVerifyRes.json).includes(rawPayloadSentinel));
    assert.ok(!('raw_verification_payload' in validFeeVerifyRes.json.data));
    assert.strictEqual(
      capturedLogs.slice(logsBeforeValidFeeVerify).length,
      0,
      'Expected no diagnostic error logs on successful fee verification'
    );

    const dbPay4Res = await directClient.query<{
      amount_etb: string;
      payment_status: string;
      raw_verification_payload: Record<string, any>;
    }>(
      `SELECT amount_etb, payment_status, raw_verification_payload
       FROM public.payments
       WHERE tx_ref = $1`,
      [pay4.tx_ref]
    );
    assert.strictEqual(dbPay4Res.rows[0]?.payment_status, 'succeeded');
    assert.strictEqual(Number(dbPay4Res.rows[0]?.amount_etb), 1250.5);
    assert.strictEqual(dbPay4Res.rows[0]?.raw_verification_payload?.data?.amount, 128176);
    assert.strictEqual(
      dbPay4Res.rows[0]?.raw_verification_payload?.data?.service_fee,
      3126
    );

    // 8c. End-to-end exact-amount verification with zero fee (Order A5) and null fee (Order A6)
    const orderA5Zero = await createOrderViaApi(customerA.accessToken, 'a5-zero-fee');
    const initA5Zero = await apiRequest(baseUrl, 'POST', '/api/v1/payments/initiate', {
      token: customerA.accessToken,
      body: { order_id: orderA5Zero.id, idempotency_key: 'idem-a5-zero' },
    });
    assert.strictEqual(initA5Zero.status, 201);
    const pay5Zero = initA5Zero.json.data;
    defaultVerifyFallback.set(pay5Zero.tx_ref, {
      kind: 'verify_response',
      body: {
        status: 'success',
        data: {
          chapa_reference: `CH-ZERO-API-${suffix}`,
          merchant_reference: pay5Zero.tx_ref,
          amount: 125050,
          service_fee: 0,
          currency: 'ETB',
          status: 'SUCCESS',
        },
      },
    });
    const zeroVerifyRes = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/payments/${pay5Zero.tx_ref}/verify`,
      { token: customerA.accessToken }
    );
    assert.strictEqual(zeroVerifyRes.status, 200);
    assert.strictEqual(zeroVerifyRes.json.data.payment_status, 'succeeded');
    assert.strictEqual(zeroVerifyRes.json.data.order_status, 'confirmed');

    const orderA6Null = await createOrderViaApi(customerA.accessToken, 'a6-null-fee');
    const initA6Null = await apiRequest(baseUrl, 'POST', '/api/v1/payments/initiate', {
      token: customerA.accessToken,
      body: { order_id: orderA6Null.id, idempotency_key: 'idem-a6-null' },
    });
    assert.strictEqual(initA6Null.status, 201);
    const pay6Null = initA6Null.json.data;
    defaultVerifyFallback.set(pay6Null.tx_ref, {
      kind: 'verify_response',
      body: {
        status: 'success',
        data: {
          chapa_reference: `CH-NULL-API-${suffix}`,
          merchant_reference: pay6Null.tx_ref,
          amount: 125050,
          service_fee: null,
          currency: 'ETB',
          status: 'SUCCESS',
        },
      },
    });
    const nullVerifyRes = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/payments/${pay6Null.tx_ref}/verify`,
      { token: customerA.accessToken }
    );
    assert.strictEqual(nullVerifyRes.status, 200);
    assert.strictEqual(nullVerifyRes.json.data.payment_status, 'succeeded');
    assert.strictEqual(nullVerifyRes.json.data.order_status, 'confirmed');

    // 8d. Webhook path shares exact same service_fee reconciliation (Order A7)
    const orderA7WhFee = await createOrderViaApi(customerA.accessToken, 'a7-wh-fee');
    const initA7WhFee = await apiRequest(baseUrl, 'POST', '/api/v1/payments/initiate', {
      token: customerA.accessToken,
      body: { order_id: orderA7WhFee.id, idempotency_key: 'idem-a7-wh-fee' },
    });
    assert.strictEqual(initA7WhFee.status, 201);
    const pay7Wh = initA7WhFee.json.data;

    verifyScenariosByTxRef.set(pay7Wh.tx_ref, [
      // First webhook attempt with wrong net amount rejects 502 and leaves order pending
      {
        kind: 'verify_response',
        body: {
          status: 'success',
          data: {
            chapa_reference: `CH-WH-FEE-BAD-${suffix}`,
            merchant_reference: pay7Wh.tx_ref,
            amount: 128176,
            service_fee: 1000,
            currency: 'ETB',
            status: 'SUCCESS',
          },
        },
      },
      // Second webhook attempt with reconciled fee (128176 - 3126 = 125050) confirms order
      {
        kind: 'verify_response',
        body: {
          status: 'success',
          data: {
            chapa_reference: `CH-WH-FEE-OK-${suffix}`,
            merchant_reference: pay7Wh.tx_ref,
            amount: 128176,
            service_fee: 3126,
            currency: 'ETB',
            status: 'SUCCESS',
            secret_payload: rawPayloadSentinel,
          },
        },
      },
    ]);

    const feeWhBody = JSON.stringify({
      webhook_type: 'payment',
      event: 'payment.success',
      status: 'success',
      currency: 'ETB',
      amount: 128176,
      service_fee: 3126,
      merchant_reference: pay7Wh.tx_ref,
      chapa_reference: `CH-WH-FEE-OK-${suffix}`,
    });
    const feeWhSig = signWebhookBody(feeWhBody, testWebhookSecret);

    const whBadFeeRes = await rawWebhookPost(baseUrl, feeWhBody, {
      'x-chapa-signature': feeWhSig,
    });
    assert.strictEqual(whBadFeeRes.status, 502);
    assert.strictEqual(whBadFeeRes.json.error.code, 'PAYMENT_AMOUNT_MISMATCH');

    const whOkFeeRes = await rawWebhookPost(baseUrl, feeWhBody, {
      'x-chapa-signature': feeWhSig,
    });
    assert.strictEqual(whOkFeeRes.status, 200);
    assert.strictEqual(whOkFeeRes.json.data.payment_status, 'succeeded');
    assert.strictEqual(whOkFeeRes.json.data.order_status, 'confirmed');
    assert.ok(!JSON.stringify(whOkFeeRes.json).includes(rawPayloadSentinel));

    const dbPay7Res = await directClient.query<{
      amount_etb: string;
      raw_verification_payload: Record<string, any>;
    }>(
      `SELECT amount_etb, raw_verification_payload
       FROM public.payments
       WHERE tx_ref = $1`,
      [pay7Wh.tx_ref]
    );
    assert.strictEqual(Number(dbPay7Res.rows[0]?.amount_etb), 1250.5);
    assert.strictEqual(dbPay7Res.rows[0]?.raw_verification_payload?.data?.amount, 128176);
    assert.strictEqual(
      dbPay7Res.rows[0]?.raw_verification_payload?.data?.service_fee,
      3126
    );

    // 10. Artisan new-order notifications on a newly confirmed payment.
    const artisanNotifyCustomer = await createAndSignInSupabaseUser(
      `pay-artisan-notify-${suffix}@example.com`,
      'Artisan Notify Customer'
    );
    createdUserIds.push(artisanNotifyCustomer.id);

    const artisanNotifyOrder = await createOrderWithItems(
      artisanNotifyCustomer.accessToken,
      'artisan-notify',
      [
        { variantId, quantity: 1 },
        { variantId: variantTwoId, quantity: 1 },
        { variantId: variantThreeId, quantity: 1 },
      ]
    );
    assert.strictEqual(artisanNotifyOrder.total_etb, 3751.5);

    const artisanNotifyInit = await apiRequest(baseUrl, 'POST', '/api/v1/payments/initiate', {
      token: artisanNotifyCustomer.accessToken,
      body: {
        order_id: artisanNotifyOrder.id,
        idempotency_key: `idem-artisan-notify-${suffix}`,
      },
    });
    assert.strictEqual(artisanNotifyInit.status, 201);
    const artisanNotifyPay = artisanNotifyInit.json.data;
    const artisanChapaRef = `CH-ARTISAN-NOTIFY-${suffix}`;
    defaultVerifyFallback.set(artisanNotifyPay.tx_ref, {
      kind: 'verify_response',
      body: {
        status: 'success',
        data: {
          chapa_reference: artisanChapaRef,
          merchant_reference: artisanNotifyPay.tx_ref,
          amount: 375150,
          currency: 'ETB',
          status: 'SUCCESS',
          secret_payload: rawPayloadSentinel,
          provider_secret: testPrivateKey,
        },
      },
    });

    const artisanNotifyVerify = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/payments/${artisanNotifyPay.tx_ref}/verify`,
      { token: artisanNotifyCustomer.accessToken }
    );
    assert.strictEqual(artisanNotifyVerify.status, 200);
    assert.strictEqual(artisanNotifyVerify.json.data.outcome, 'confirmed');
    assert.strictEqual(artisanNotifyVerify.json.data.order_status, 'confirmed');

    const artisanOrderItemCount = await directClient.query<{ c: string }>(
      `SELECT COUNT(*)::text AS c
       FROM public.order_items
       WHERE order_id = $1 AND artisan_profile_id = $2`,
      [artisanNotifyOrder.id, artisanTwoProfileId]
    );
    assert.strictEqual(
      Number(artisanOrderItemCount.rows[0].c),
      2,
      'artisan two must have two order items'
    );

    const multiArtisanNotifs = await getArtisanOrderNotifications(artisanNotifyOrder.id);
    assert.strictEqual(
      multiArtisanNotifs.length,
      2,
      'each eligible artisan must receive exactly one notification'
    );
    const byRecipient = new Map(multiArtisanNotifs.map((n) => [n.recipient_user_id, n]));
    assert.ok(byRecipient.has(artisanUser.id), 'artisan one must be notified');
    assert.ok(byRecipient.has(artisanTwoUser.id), 'artisan two must be notified');
    assert.strictEqual(byRecipient.get(artisanTwoUser.id)?.notification_type, 'new_order');
    assert.strictEqual(byRecipient.get(artisanTwoUser.id)?.title, 'New order received');
    assert.strictEqual(byRecipient.get(artisanTwoUser.id)?.related_entity_type, 'order');
    assert.strictEqual(byRecipient.get(artisanTwoUser.id)?.related_entity_id, artisanNotifyOrder.id);
    assert.ok(!byRecipient.has(unrelatedArtisanUser.id), 'unrelated artisan must not be notified');

    const unrelatedArtisanNotifs = await directClient.query<{ c: string }>(
      `SELECT COUNT(*)::text AS c FROM public.notifications WHERE recipient_user_id = $1`,
      [unrelatedArtisanUser.id]
    );
    assert.strictEqual(Number(unrelatedArtisanNotifs.rows[0].c), 0, 'unrelated artisan must receive nothing');

    const customerArtisanStyleNotifs = await directClient.query<{ c: string }>(
      `SELECT COUNT(*)::text AS c
       FROM public.notifications
       WHERE recipient_user_id = $1 AND title = 'New order received'`,
      [artisanNotifyCustomer.id]
    );
    assert.strictEqual(
      Number(customerArtisanStyleNotifs.rows[0].c),
      0,
      'customer must not receive artisan notification'
    );

    const multiArtisanNotifText = JSON.stringify(multiArtisanNotifs);
    assert.ok(!multiArtisanNotifText.includes(rawPayloadSentinel), 'raw payload leaked into artisan notification');
    assert.ok(!multiArtisanNotifText.includes(testPrivateKey), 'provider key leaked into artisan notification');
    assert.ok(!multiArtisanNotifText.includes(artisanChapaRef), 'provider reference leaked into artisan notification');
    assert.ok(!multiArtisanNotifText.includes(artisanNotifyPay.tx_ref), 'tx_ref leaked into artisan notification');

    const artisanNotifyCustomerPaidNotifs = await getPaymentNotifications(artisanNotifyPay.payment_id);
    assert.strictEqual(artisanNotifyCustomerPaidNotifs.length, 1);
    assert.strictEqual(artisanNotifyCustomerPaidNotifs[0].notification_type, 'payment_succeeded');
    assert.strictEqual(
      artisanNotifyCustomerPaidNotifs[0].recipient_user_id,
      artisanNotifyCustomer.id
    );

    const artisanNotifyAlready = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/payments/${artisanNotifyPay.tx_ref}/verify`,
      { token: artisanNotifyCustomer.accessToken }
    );
    assert.strictEqual(artisanNotifyAlready.status, 200);
    assert.strictEqual(artisanNotifyAlready.json.data.outcome, 'already_verified');
    assert.strictEqual((await getArtisanOrderNotifications(artisanNotifyOrder.id)).length, 2);

    const artisanWebhookBody = JSON.stringify({
      webhook_type: 'payment',
      event: 'payment.success',
      status: 'success',
      currency: 'ETB',
      amount: 375150,
      merchant_reference: artisanNotifyPay.tx_ref,
      chapa_reference: artisanChapaRef,
    });
    const artisanWebhookRes = await rawWebhookPost(baseUrl, artisanWebhookBody, {
      'x-chapa-signature': signWebhookBody(artisanWebhookBody, testWebhookSecret),
    });
    assert.strictEqual(artisanWebhookRes.status, 200);
    assert.strictEqual(artisanWebhookRes.json.data.outcome, 'already_verified');
    assert.strictEqual((await getArtisanOrderNotifications(artisanNotifyOrder.id)).length, 2);

    // 9. Notification insertion failure does not roll back a successful payment transition.
    const notifyFailCustomer = await createAndSignInSupabaseUser(
      `pay-notifyfail-${suffix}@example.com`,
      'Notify Fail Customer'
    );
    createdUserIds.push(notifyFailCustomer.id);

    const notifyFailOrder = await createOrderViaApi(notifyFailCustomer.accessToken, 'notify-fail');
    const notifyFailInit = await apiRequest(baseUrl, 'POST', '/api/v1/payments/initiate', {
      token: notifyFailCustomer.accessToken,
      body: { order_id: notifyFailOrder.id, idempotency_key: `idem-notify-fail-${suffix}` },
    });
    assert.strictEqual(notifyFailInit.status, 201);
    const notifyFailPay = notifyFailInit.json.data;
    defaultVerifyFallback.set(notifyFailPay.tx_ref, {
      kind: 'verify_response',
      body: {
        status: 'success',
        data: {
          chapa_reference: `CH-NOTIFY-FAIL-${suffix}`,
          merchant_reference: notifyFailPay.tx_ref,
          amount: 125050,
          currency: 'ETB',
          status: 'SUCCESS',
          secret_payload: rawPayloadSentinel,
        },
      },
    });

    const failTriggerName = `trg_test_fail_pay_notify_${suffix}`;
    const failFunctionName = `raise_test_fail_pay_notify_${suffix}`;
    await directClient.query(
      `CREATE OR REPLACE FUNCTION public.${failFunctionName}()
       RETURNS trigger
       LANGUAGE plpgsql
       AS $fn$
       BEGIN
         IF NEW.recipient_user_id = '${notifyFailCustomer.id}'::uuid THEN
           RAISE EXCEPTION 'Injected payment notification failure';
         END IF;
         RETURN NEW;
       END;
       $fn$`
    );
    await directClient.query(
      `CREATE TRIGGER ${failTriggerName}
       BEFORE INSERT ON public.notifications
       FOR EACH ROW
       EXECUTE FUNCTION public.${failFunctionName}()`
    );

    const logsBeforeNotifyFail = capturedLogs.length;
    let notifyFailVerifyRes: { status: number; json: Record<string, any> } | undefined;
    try {
      notifyFailVerifyRes = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/payments/${notifyFailPay.tx_ref}/verify`,
        { token: notifyFailCustomer.accessToken }
      );
    } finally {
      await directClient
        .query(`DROP TRIGGER IF EXISTS ${failTriggerName} ON public.notifications`)
        .catch(() => {});
      await directClient
        .query(`DROP FUNCTION IF EXISTS public.${failFunctionName}()`)
        .catch(() => {});
    }

    assert.ok(notifyFailVerifyRes);
    assert.strictEqual(notifyFailVerifyRes!.status, 200);
    assert.strictEqual(notifyFailVerifyRes!.json.data.payment_status, 'succeeded');
    assert.strictEqual(notifyFailVerifyRes!.json.data.order_status, 'confirmed');
    assert.strictEqual(notifyFailVerifyRes!.json.data.outcome, 'confirmed');

    const notifyFailNotifs = await getPaymentNotifications(notifyFailPay.payment_id);
    assert.strictEqual(notifyFailNotifs.length, 0, 'failed notification must not insert a partial row');

    const notifyFailLogs = capturedLogs.slice(logsBeforeNotifyFail).join('\n');
    assert.ok(notifyFailLogs.includes('Payment notification failed (best-effort)'));
    assert.ok(notifyFailLogs.includes(notifyFailPay.payment_id));
    assert.ok(!notifyFailLogs.includes(rawPayloadSentinel));
    assert.ok(!notifyFailLogs.includes(testPrivateKey));

    // Artisan notification failure must not roll back payment confirmation either.
    const artisanFailOrder = await createOrderViaApi(
      notifyFailCustomer.accessToken,
      'artisan-notify-fail'
    );
    const artisanFailInit = await apiRequest(baseUrl, 'POST', '/api/v1/payments/initiate', {
      token: notifyFailCustomer.accessToken,
      body: {
        order_id: artisanFailOrder.id,
        idempotency_key: `idem-artisan-notify-fail-${suffix}`,
      },
    });
    assert.strictEqual(artisanFailInit.status, 201);
    const artisanFailPay = artisanFailInit.json.data;
    defaultVerifyFallback.set(artisanFailPay.tx_ref, {
      kind: 'verify_response',
      body: {
        status: 'success',
        data: {
          chapa_reference: `CH-ARTISAN-FAIL-${suffix}`,
          merchant_reference: artisanFailPay.tx_ref,
          amount: 125050,
          currency: 'ETB',
          status: 'SUCCESS',
          secret_payload: rawPayloadSentinel,
        },
      },
    });

    const artisanFailTriggerName = `trg_test_fail_artisan_notify_${suffix}`;
    const artisanFailFunctionName = `raise_test_fail_artisan_notify_${suffix}`;
    await directClient.query(
      `CREATE OR REPLACE FUNCTION public.${artisanFailFunctionName}()
       RETURNS trigger
       LANGUAGE plpgsql
       AS $fn$
       BEGIN
         IF NEW.recipient_user_id = '${artisanUser.id}'::uuid THEN
           RAISE EXCEPTION 'Injected artisan notification failure';
         END IF;
         RETURN NEW;
       END;
       $fn$`
    );
    await directClient.query(
      `CREATE TRIGGER ${artisanFailTriggerName}
       BEFORE INSERT ON public.notifications
       FOR EACH ROW
       EXECUTE FUNCTION public.${artisanFailFunctionName}()`
    );

    const logsBeforeArtisanFail = capturedLogs.length;
    let artisanFailVerifyRes: { status: number; json: Record<string, any> } | undefined;
    try {
      artisanFailVerifyRes = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/payments/${artisanFailPay.tx_ref}/verify`,
        { token: notifyFailCustomer.accessToken }
      );
    } finally {
      await directClient
        .query(`DROP TRIGGER IF EXISTS ${artisanFailTriggerName} ON public.notifications`)
        .catch(() => {});
      await directClient
        .query(`DROP FUNCTION IF EXISTS public.${artisanFailFunctionName}()`)
        .catch(() => {});
    }

    assert.ok(artisanFailVerifyRes);
    assert.strictEqual(artisanFailVerifyRes!.status, 200);
    assert.strictEqual(artisanFailVerifyRes!.json.data.payment_status, 'succeeded');
    assert.strictEqual(artisanFailVerifyRes!.json.data.order_status, 'confirmed');
    assert.strictEqual(artisanFailVerifyRes!.json.data.outcome, 'confirmed');

    const artisanFailCustomerNotifs = await getPaymentNotifications(artisanFailPay.payment_id);
    assert.strictEqual(
      artisanFailCustomerNotifs.length,
      1,
      'customer payment notification must still succeed'
    );
    assert.strictEqual(artisanFailCustomerNotifs[0].notification_type, 'payment_succeeded');
    assert.strictEqual((await getArtisanOrderNotifications(artisanFailOrder.id)).length, 0);

    const artisanFailLogs = capturedLogs.slice(logsBeforeArtisanFail).join('\n');
    assert.ok(artisanFailLogs.includes('Order notification failed (best-effort)'));
    assert.ok(artisanFailLogs.includes(artisanFailOrder.id));
    assert.ok(artisanFailLogs.includes('notify_order_paid_to_artisans'));
    assert.ok(!artisanFailLogs.includes(rawPayloadSentinel));
    assert.ok(!artisanFailLogs.includes(testPrivateKey));

    // Verify secrets never appeared in any captured console logs (#23)
    const combinedLogs = capturedLogs.join('\n');
    assert.ok(!combinedLogs.includes(testPrivateKey), 'Private key leaked to logs!');
    assert.ok(!combinedLogs.includes(testWebhookSecret), 'Webhook secret leaked to logs!');
    assert.ok(!combinedLogs.includes(rawPayloadSentinel), 'Raw payload leaked to logs!');

    origConsoleLog(
      '[PASS] Phase 3 Customer Payments API tests: all 24 security, lifecycle, raw-body webhook, concurrency, and leak checks passed'
    );
  } finally {
    console.error = origConsoleError;

    await directClient
      .query(`DROP TRIGGER IF EXISTS trg_test_fail_pay_notify_${suffix} ON public.notifications`)
      .catch(() => {});
    await directClient
      .query(`DROP FUNCTION IF EXISTS public.raise_test_fail_pay_notify_${suffix}()`)
      .catch(() => {});
    await directClient
      .query(`DROP TRIGGER IF EXISTS trg_test_fail_artisan_notify_${suffix} ON public.notifications`)
      .catch(() => {});
    await directClient
      .query(`DROP FUNCTION IF EXISTS public.raise_test_fail_artisan_notify_${suffix}()`)
      .catch(() => {});
    if (createdOrderIds.length > 0) {
      await directClient
        .query(`DELETE FROM public.notifications WHERE related_entity_id = ANY($1::uuid[])`, [
          createdOrderIds,
        ])
        .catch(() => {});
    }
    if (createdUserIds.length > 0) {
      await directClient
        .query(`DELETE FROM public.notifications WHERE recipient_user_id = ANY($1::uuid[])`, [
          createdUserIds,
        ])
        .catch(() => {});
      await directClient
        .query(`DELETE FROM public.payments WHERE customer_id = ANY($1::uuid[])`, [
          createdUserIds,
        ])
        .catch(() => {});
      await directClient
        .query(
          `DELETE FROM public.order_addresses WHERE order_id IN (SELECT id FROM public.orders WHERE customer_id = ANY($1::uuid[]))`,
          [createdUserIds]
        )
        .catch(() => {});
      await directClient
        .query(
          `DELETE FROM public.order_items WHERE order_id IN (SELECT id FROM public.orders WHERE customer_id = ANY($1::uuid[]))`,
          [createdUserIds]
        )
        .catch(() => {});
      await directClient
        .query(`DELETE FROM public.orders WHERE customer_id = ANY($1::uuid[])`, [
          createdUserIds,
        ])
        .catch(() => {});
      await directClient
        .query(
          `DELETE FROM public.cart_items WHERE cart_id IN (SELECT id FROM public.carts WHERE customer_id = ANY($1::uuid[]))`,
          [createdUserIds]
        )
        .catch(() => {});
      await directClient
        .query(`DELETE FROM public.carts WHERE customer_id = ANY($1::uuid[])`, [
          createdUserIds,
        ])
        .catch(() => {});
    }
    if (createdCategoryIds.length > 0) {
      await directClient
        .query(
          `DELETE FROM public.product_variants WHERE product_id IN (SELECT id FROM public.products WHERE category_id = ANY($1::uuid[]))`,
          [createdCategoryIds]
        )
        .catch(() => {});
      await directClient
        .query(`DELETE FROM public.products WHERE category_id = ANY($1::uuid[])`, [
          createdCategoryIds,
        ])
        .catch(() => {});
      await directClient
        .query(`DELETE FROM public.categories WHERE id = ANY($1::uuid[])`, [
          createdCategoryIds,
        ])
        .catch(() => {});
    }
    if (createdUserIds.length > 0) {
      await directClient
        .query(`DELETE FROM public.artisan_profiles WHERE user_id = ANY($1::uuid[])`, [
          createdUserIds,
        ])
        .catch(() => {});
    }
    for (const userId of createdUserIds) {
      await deleteSupabaseUser(userId);
    }

    await directClient.end().catch(() => {});
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (closePool) {
      await pool.end().catch(() => {});
    }
  }
}

if (require.main === module) {
  runPhase3CustomerPaymentsTests(true).catch((err) => {
    console.error(
      'Phase 3 customer payments API tests failed:',
      err instanceof Error ? err.message : err
    );
    process.exit(1);
  });
}
