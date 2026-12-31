import assert from 'assert';
import crypto from 'crypto';
import http from 'http';
import { AddressInfo } from 'net';

import { createDirectClient } from '../../database/scripts/dbClient';
import { createApp } from '../app';
import { pool } from '../config/db';
import { env } from '../config/env';
import {
  apiRequest,
  createAndSignInSupabaseUser,
  deleteSupabaseUser,
} from './testHelpers';

const ALLOWED_ORDER_KEYS = [
  'id',
  'order_reference',
  'customer_id',
  'order_status',
  'subtotal_etb',
  'delivery_fee_etb',
  'total_etb',
  'total_quantity',
  'currency',
  'idempotency_key',
  'cancellation_reason',
  'cancelled_at',
  'placed_at',
  'created_at',
  'updated_at',
].sort();

const ALLOWED_ITEM_KEYS = [
  'id',
  'product_id',
  'product_variant_id',
  'artisan_profile_id',
  'product_name_snapshot',
  'artisan_name_snapshot',
  'variant_title_snapshot',
  'selected_variations_snapshot',
  'image_url_snapshot',
  'quantity',
  'unit_price_etb',
  'line_total_etb',
  'review',
].sort();

const ALLOWED_PAYMENT_KEYS = [
  'id',
  'provider',
  'tx_ref',
  'provider_reference',
  'amount_etb',
  'currency',
  'payment_status',
  'is_server_verified',
  'verified_at',
  'failure_reason',
  'created_at',
  'updated_at',
].sort();

const ALLOWED_DELIVERY_KEYS = [
  'id',
  'delivery_partner',
  'tracking_number',
  'delivery_status',
  'estimated_fee_etb',
  'dispatched_at',
  'delivered_at',
  'created_at',
  'updated_at',
].sort();

const ALLOWED_TRACKING_EVENT_KEYS = [
  'id',
  'event_status',
  'location',
  'description',
  'occurred_at',
  'created_at',
].sort();

export async function runPhase3CustomerOrdersTests(closePool = false): Promise<void> {
  const suffix = crypto.randomBytes(4).toString('hex');
  const createdUserIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdOrderIds: string[] = [];
  const directClient = createDirectClient();
  let server: http.Server | null = null;

  const pass = (label: string) => console.log(`[PASS] ${label}`);
  const pgQueryWarnings: string[] = [];
  const onWarning = (warning: Error) => {
    if (warning.message.includes('already executing a query')) {
      pgQueryWarnings.push(warning.message);
    }
  };
  process.on('warning', onWarning);

  try {
    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    await directClient.connect();

    // Seed active & inactive categories
    const activeCatRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.categories (name, slug, is_active, display_order)
       VALUES ($1, $2, TRUE, 991)
       RETURNING id`,
      [`Cust Orders Active Cat ${suffix}`, `cust-orders-active-cat-${suffix}`]
    );
    const activeCategoryId = activeCatRes.rows[0].id;
    createdCategoryIds.push(activeCategoryId);

    const inactiveCatRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.categories (name, slug, is_active, display_order)
       VALUES ($1, $2, FALSE, 992)
       RETURNING id`,
      [`Cust Orders Inactive Cat ${suffix}`, `cust-orders-inactive-cat-${suffix}`]
    );
    const inactiveCategoryId = inactiveCatRes.rows[0].id;
    createdCategoryIds.push(inactiveCategoryId);

    // Seed users
    const customerA = await createAndSignInSupabaseUser(
      `phase3-cust-orders-a-${suffix}@example.com`,
      `Customer Alpha ${suffix}`
    );
    createdUserIds.push(customerA.id);

    const customerB = await createAndSignInSupabaseUser(
      `phase3-cust-orders-b-${suffix}@example.com`,
      `Customer Beta ${suffix}`
    );
    createdUserIds.push(customerB.id);

    const suspendedCustomer = await createAndSignInSupabaseUser(
      `phase3-cust-orders-susp-${suffix}@example.com`,
      `Customer Suspended ${suffix}`
    );
    createdUserIds.push(suspendedCustomer.id);
    await directClient.query(
      `UPDATE public.users SET account_status = 'suspended' WHERE id = $1`,
      [suspendedCustomer.id]
    );

    const adminUser = await createAndSignInSupabaseUser(
      `phase3-cust-orders-admin-${suffix}@example.com`,
      `Orders Admin ${suffix}`
    );
    createdUserIds.push(adminUser.id);
    await directClient.query(`UPDATE public.users SET role = 'admin' WHERE id = $1`, [
      adminUser.id,
    ]);

    const artisanOneUser = await createAndSignInSupabaseUser(
      `phase3-cust-orders-art1-${suffix}@example.com`,
      `Artisan One ${suffix}`
    );
    createdUserIds.push(artisanOneUser.id);
    await directClient.query(`UPDATE public.users SET role = 'artisan' WHERE id = $1`, [
      artisanOneUser.id,
    ]);

    const artisanOneProfileRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.artisan_profiles (
         user_id, business_name, slug, craft_specialty, region, city,
         verification_status, is_accepting_orders, verified_at
       )
       VALUES ($1, $2, $3, 'Handloom Weaving', 'Addis Ababa', 'Bole', 'approved', TRUE, timezone('utc', now()))
       RETURNING id`,
      [artisanOneUser.id, `Loom Studio One ${suffix}`, `loom-studio-one-${suffix}`]
    );
    const artisanOneProfileId = artisanOneProfileRes.rows[0].id;

    const artisanTwoUser = await createAndSignInSupabaseUser(
      `phase3-cust-orders-art2-${suffix}@example.com`,
      `Artisan Two ${suffix}`
    );
    createdUserIds.push(artisanTwoUser.id);
    await directClient.query(`UPDATE public.users SET role = 'artisan' WHERE id = $1`, [
      artisanTwoUser.id,
    ]);

    const artisanTwoProfileRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.artisan_profiles (
         user_id, business_name, slug, craft_specialty, region, city,
         verification_status, is_accepting_orders, verified_at
       )
       VALUES ($1, $2, $3, 'Pottery', 'Oromia', 'Adama', 'approved', TRUE, timezone('utc', now()))
       RETURNING id`,
      [artisanTwoUser.id, `Clay Studio Two ${suffix}`, `clay-studio-two-${suffix}`]
    );
    const artisanTwoProfileId = artisanTwoProfileRes.rows[0].id;

    // Seed Product 1 (Artisan 1) with image, option, and default variant (price 1450, stock 10)
    const prodOneRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.products (
         artisan_profile_id, category_id, name, slug, description,
         base_price_etb, origin_region, status, published_at
       )
       VALUES ($1, $2, $3, $4, 'Handwoven cotton scarf', 1450.00, 'Addis Ababa', 'published', timezone('utc', now()))
       RETURNING id`,
      [artisanOneProfileId, activeCategoryId, `Tibeb Scarf ${suffix}`, `tibeb-scarf-${suffix}`]
    );
    const productOneId = prodOneRes.rows[0].id;

    const imageOnePath = `tests/${productOneId}/primary-scarf.jpg`;
    await directClient.query(
      `INSERT INTO public.product_images (
         product_id, storage_bucket, storage_path, alt_text, display_order, is_primary
       )
       VALUES ($1, 'product-images', $2, 'Primary scarf', 0, TRUE)`,
      [productOneId, imageOnePath]
    );

    const optRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.product_options (product_id, name, is_required, display_order)
       VALUES ($1, 'Color', TRUE, 0) RETURNING id`,
      [productOneId]
    );
    const colorOptionId = optRes.rows[0].id;

    const optValRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.product_option_values (option_id, value, display_order)
       VALUES ($1, 'Ivory & Gold', 0) RETURNING id`,
      [colorOptionId]
    );
    const ivoryValId = optValRes.rows[0].id;

    const varOneRes = await directClient.query<{ id: string }>(
      `UPDATE public.product_variants
       SET price_etb = 1450.00, stock_quantity = 10, is_available = TRUE
       WHERE product_id = $1 AND is_default = TRUE
       RETURNING id`,
      [productOneId]
    );
    const variantOneId = varOneRes.rows[0].id;

    await directClient.query(
      `INSERT INTO public.variant_option_values (variant_id, option_id, option_value_id)
       VALUES ($1, $2, $3)`,
      [variantOneId, colorOptionId, ivoryValId]
    );

    // Seed Product 2 (Artisan 2) with image and default variant (price 800, stock 6)
    const prodTwoRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.products (
         artisan_profile_id, category_id, name, slug, description,
         base_price_etb, origin_region, status, published_at
       )
       VALUES ($1, $2, $3, $4, 'Black clay coffee jebena', 800.00, 'Oromia', 'published', timezone('utc', now()))
       RETURNING id`,
      [artisanTwoProfileId, activeCategoryId, `Clay Jebena ${suffix}`, `clay-jebena-${suffix}`]
    );
    const productTwoId = prodTwoRes.rows[0].id;

    const imageTwoPath = `tests/${productTwoId}/primary-jebena.png`;
    await directClient.query(
      `INSERT INTO public.product_images (
         product_id, storage_bucket, storage_path, alt_text, display_order, is_primary
       )
       VALUES ($1, 'product-images', $2, 'Primary jebena', 0, TRUE)`,
      [productTwoId, imageTwoPath]
    );

    const varTwoRes = await directClient.query<{ id: string }>(
      `UPDATE public.product_variants
       SET price_etb = 800.00, stock_quantity = 6, is_available = TRUE
       WHERE product_id = $1 AND is_default = TRUE
       RETURNING id`,
      [productTwoId]
    );
    const variantTwoId = varTwoRes.rows[0].id;

    // Seed saved addresses for Customer A and Customer B
    const addrARes = await directClient.query<{ id: string }>(
      `INSERT INTO public.addresses (
         user_id, label, recipient_name, phone_number, region, city, street_address, delivery_instructions, is_default
       )
       VALUES ($1, 'Home', 'Alpha Recipient', '+251911223344', 'Addis Ababa', 'Bole', 'Bole Road House 14', 'Call on arrival', TRUE)
       RETURNING id`,
      [customerA.id]
    );
    const customerAAddressId = addrARes.rows[0].id;

    const addrBRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.addresses (
         user_id, label, recipient_name, phone_number, region, city, street_address, is_default
       )
       VALUES ($1, 'Office', 'Beta Recipient', '+251922334455', 'Oromia', 'Adama', 'Main Street 88', TRUE)
       RETURNING id`,
      [customerB.id]
    );
    const customerBAddressId = addrBRes.rows[0].id;

    const fakeUuid = '00000000-0000-4000-8000-000000000001';

    // =========================================================
    // 1. Authentication & Authorization Guards
    // =========================================================
    for (const [method, path, body] of [
      ['POST', '/api/v1/orders', { address_id: customerAAddressId }],
      ['GET', '/api/v1/orders', undefined],
      ['GET', `/api/v1/orders/${fakeUuid}`, undefined],
    ] as const) {
      const noToken = await apiRequest(baseUrl, method, path, { body });
      assert.strictEqual(noToken.status, 401);

      const artisanDenied = await apiRequest(baseUrl, method, path, {
        token: artisanOneUser.accessToken,
        body,
      });
      assert.strictEqual(artisanDenied.status, 403);
      assert.strictEqual(artisanDenied.json.error.code, 'FORBIDDEN_ROLE');

      const adminDenied = await apiRequest(baseUrl, method, path, {
        token: adminUser.accessToken,
        body,
      });
      assert.strictEqual(adminDenied.status, 403);
      assert.strictEqual(adminDenied.json.error.code, 'FORBIDDEN_ROLE');

      const suspendedDenied = await apiRequest(baseUrl, method, path, {
        token: suspendedCustomer.accessToken,
        body,
      });
      assert.strictEqual(suspendedDenied.status, 403);
      assert.strictEqual(suspendedDenied.json.error.code, 'ACCOUNT_INACTIVE');
    }
    pass('Auth guards reject unauthenticated, artisan, admin, and suspended customer across all endpoints');

    // =========================================================
    // 2. Request Validation
    // =========================================================
    const validInline = {
      recipient_name: 'Inline Buyer',
      phone_number: '+251911556677',
      region: 'Addis Ababa',
      city: 'Yeka',
      street_address: 'Signal Street House 7',
      delivery_instructions: 'Ring bell twice',
    };

    const validationCases: Array<{ label: string; body: Record<string, unknown> }> = [
      { label: 'missing address', body: {} },
      {
        label: 'both address_id and delivery_address',
        body: { address_id: customerAAddressId, delivery_address: validInline },
      },
      { label: 'invalid address UUID', body: { address_id: 'not-a-uuid' } },
      {
        label: 'invalid inline address',
        body: {
          delivery_address: {
            recipient_name: 'A',
            phone_number: 'bad-phone',
            region: 'X',
            city: 'Y',
            street_address: '123',
          },
        },
      },
      {
        label: 'unknown top-level price/status/customer fields',
        body: {
          address_id: customerAAddressId,
          customer_id: customerB.id,
          total_etb: 1,
          order_status: 'delivered',
        },
      },
      {
        label: 'unknown nested delivery_address field',
        body: {
          delivery_address: { ...validInline, is_default: true },
        },
      },
      {
        label: 'empty idempotency_key',
        body: { address_id: customerAAddressId, idempotency_key: '   ' },
      },
      {
        label: 'oversized idempotency_key',
        body: { address_id: customerAAddressId, idempotency_key: 'k'.repeat(129) },
      },
    ];

    for (const tc of validationCases) {
      const res = await apiRequest(baseUrl, 'POST', '/api/v1/orders', {
        token: customerA.accessToken,
        body: tc.body,
      });
      assert.strictEqual(res.status, 400, `${tc.label}: expected 400, got ${res.status}`);
      assert.strictEqual(res.json.error.code, 'VALIDATION_ERROR');
    }

    const badOrderIdRes = await apiRequest(
      baseUrl,
      'GET',
      '/api/v1/orders/not-a-valid-uuid',
      { token: customerA.accessToken }
    );
    assert.strictEqual(badOrderIdRes.status, 400);
    assert.strictEqual(badOrderIdRes.json.error.code, 'VALIDATION_ERROR');
    pass('Strict Zod validation rejects invalid payloads, unknown fields, bad keys, and invalid UUID params');

    // =========================================================
    // 3. Failure Atomicity & Checkout Blockers
    // =========================================================
    const emptyCartOrderRes = await apiRequest(baseUrl, 'POST', '/api/v1/orders', {
      token: customerA.accessToken,
      body: { address_id: customerAAddressId },
    });
    assert.strictEqual(emptyCartOrderRes.status, 409);
    assert.strictEqual(emptyCartOrderRes.json.error.code, 'CART_EMPTY');

    // Add 2 units of Variant 1 + 1 unit of Variant 2 to Customer A cart via real Cart API
    const add1 = await apiRequest(baseUrl, 'POST', '/api/v1/cart/items', {
      token: customerA.accessToken,
      body: { product_variant_id: variantOneId, quantity: 2 },
    });
    assert.strictEqual(add1.status, 201);

    const add2 = await apiRequest(baseUrl, 'POST', '/api/v1/cart/items', {
      token: customerA.accessToken,
      body: { product_variant_id: variantTwoId, quantity: 1 },
    });
    assert.strictEqual(add2.status, 201);

    const assertCartAndStockUnchanged = async (expectedStockOne = 10, expectedStockTwo = 6) => {
      const stockCheck = await directClient.query<{ id: string; stock_quantity: number }>(
        `SELECT id, stock_quantity FROM public.product_variants WHERE id = ANY($1::uuid[])`,
        [[variantOneId, variantTwoId]]
      );
      const stockMap = new Map(stockCheck.rows.map((r) => [r.id, r.stock_quantity]));
      assert.strictEqual(stockMap.get(variantOneId), expectedStockOne);
      assert.strictEqual(stockMap.get(variantTwoId), expectedStockTwo);

      const activeCartCheck = await directClient.query<{ id: string }>(
        `SELECT id FROM public.carts WHERE customer_id = $1 AND status = 'active'`,
        [customerA.id]
      );
      assert.strictEqual(activeCartCheck.rows.length, 1);
    };

    // Foreign address rejected (404)
    const foreignAddrRes = await apiRequest(baseUrl, 'POST', '/api/v1/orders', {
      token: customerA.accessToken,
      body: { address_id: customerBAddressId },
    });
    assert.strictEqual(foreignAddrRes.status, 404);
    assert.strictEqual(foreignAddrRes.json.error.code, 'ADDRESS_NOT_FOUND');
    await assertCartAndStockUnchanged();

    // Unpublished product (409 ITEM_UNAVAILABLE)
    await directClient.query(`UPDATE public.products SET status = 'archived' WHERE id = $1`, [
      productOneId,
    ]);
    const unpubRes = await apiRequest(baseUrl, 'POST', '/api/v1/orders', {
      token: customerA.accessToken,
      body: { address_id: customerAAddressId },
    });
    assert.strictEqual(unpubRes.status, 409);
    assert.strictEqual(unpubRes.json.error.code, 'ITEM_UNAVAILABLE');
    await assertCartAndStockUnchanged();
    await directClient.query(`UPDATE public.products SET status = 'published' WHERE id = $1`, [
      productOneId,
    ]);

    // Inactive category (409 ITEM_UNAVAILABLE)
    await directClient.query(`UPDATE public.products SET category_id = $1 WHERE id = $2`, [
      inactiveCategoryId,
      productOneId,
    ]);
    const inactiveCatOrderRes = await apiRequest(baseUrl, 'POST', '/api/v1/orders', {
      token: customerA.accessToken,
      body: { address_id: customerAAddressId },
    });
    assert.strictEqual(inactiveCatOrderRes.status, 409);
    assert.strictEqual(inactiveCatOrderRes.json.error.code, 'ITEM_UNAVAILABLE');
    await assertCartAndStockUnchanged();
    await directClient.query(`UPDATE public.products SET category_id = $1 WHERE id = $2`, [
      activeCategoryId,
      productOneId,
    ]);

    // Paused artisan (409 ARTISAN_NOT_ACCEPTING_ORDERS)
    await directClient.query(
      `UPDATE public.artisan_profiles SET is_accepting_orders = FALSE WHERE id = $1`,
      [artisanOneProfileId]
    );
    const pausedArtisanRes = await apiRequest(baseUrl, 'POST', '/api/v1/orders', {
      token: customerA.accessToken,
      body: { address_id: customerAAddressId },
    });
    assert.strictEqual(pausedArtisanRes.status, 409);
    assert.strictEqual(pausedArtisanRes.json.error.code, 'ARTISAN_NOT_ACCEPTING_ORDERS');
    await assertCartAndStockUnchanged();
    await directClient.query(
      `UPDATE public.artisan_profiles SET is_accepting_orders = TRUE WHERE id = $1`,
      [artisanOneProfileId]
    );

    // Unavailable variant (409 ITEM_UNAVAILABLE)
    await directClient.query(
      `UPDATE public.product_variants SET is_available = FALSE WHERE id = $1`,
      [variantOneId]
    );
    const unavailVarRes = await apiRequest(baseUrl, 'POST', '/api/v1/orders', {
      token: customerA.accessToken,
      body: { address_id: customerAAddressId },
    });
    assert.strictEqual(unavailVarRes.status, 409);
    assert.strictEqual(unavailVarRes.json.error.code, 'ITEM_UNAVAILABLE');
    await assertCartAndStockUnchanged();
    await directClient.query(
      `UPDATE public.product_variants SET is_available = TRUE WHERE id = $1`,
      [variantOneId]
    );

    // Insufficient stock (409 INSUFFICIENT_STOCK) - Variant 1 cart qty is 2, drop stock to 1
    await directClient.query(
      `UPDATE public.product_variants SET stock_quantity = 1 WHERE id = $1`,
      [variantOneId]
    );
    const lowStockRes = await apiRequest(baseUrl, 'POST', '/api/v1/orders', {
      token: customerA.accessToken,
      body: { address_id: customerAAddressId },
    });
    assert.strictEqual(lowStockRes.status, 409);
    assert.strictEqual(lowStockRes.json.error.code, 'INSUFFICIENT_STOCK');
    await assertCartAndStockUnchanged(1, 6);
    await directClient.query(
      `UPDATE public.product_variants SET stock_quantity = 10 WHERE id = $1`,
      [variantOneId]
    );
    pass('All checkout failure cases reject cleanly and preserve cart and stock atomically');

    // =========================================================
    // 4. Successful Saved-Address Multi-Artisan Order + Idempotency
    // =========================================================
    const idemKeyA = `checkout-alpha-${suffix}`;
    const createSavedRes = await apiRequest(baseUrl, 'POST', '/api/v1/orders', {
      token: customerA.accessToken,
      body: {
        address_id: customerAAddressId,
        idempotency_key: idemKeyA,
      },
    });
    assert.strictEqual(createSavedRes.status, 201);
    const createdData = createSavedRes.json.data;
    const orderOneId = createdData.order.id as string;
    createdOrderIds.push(orderOneId);

    // Notification: exactly one new_order notification for this order to customer A
    const notifListA = await apiRequest(baseUrl, 'GET', '/api/v1/notifications', {
      token: customerA.accessToken,
    });
    assert.strictEqual(notifListA.status, 200);
    const orderNotifs = (notifListA.json.data.notifications as Array<Record<string, any>>).filter(
      (n) => n.related_entity_id === orderOneId
    );
    assert.strictEqual(orderNotifs.length, 1, 'expected exactly one new_order notification');
    assert.strictEqual(orderNotifs[0].notification_type, 'new_order');
    assert.strictEqual(orderNotifs[0].related_entity_type, 'order');
    assert.strictEqual(orderNotifs[0].related_entity_id, orderOneId);

    // Cross-customer isolation: customer B cannot see customer A's notification
    const notifListB = await apiRequest(baseUrl, 'GET', '/api/v1/notifications', {
      token: customerB.accessToken,
    });
    assert.strictEqual(notifListB.status, 200);
    assert.ok(
      !(notifListB.json.data.notifications as Array<Record<string, any>>).some(
        (n) => n.related_entity_id === orderOneId
      ),
      'customer B must not see customer A notification'
    );

    // Idempotency: re-invoking notify_order_created does not create a duplicate
    await directClient.query('BEGIN');
    await directClient.query("SET LOCAL ROLE service_role");
    await directClient.query(
      `SELECT set_config('request.jwt.claims', $1, true)`,
      [JSON.stringify({ role: 'service_role' })]
    );
    await directClient.query('SELECT public.notify_order_created($1::uuid)', [orderOneId]);
    await directClient.query('COMMIT');
    const notifAfter = await apiRequest(baseUrl, 'GET', '/api/v1/notifications', {
      token: customerA.accessToken,
    });
    const orderNotifsAfter = (notifAfter.json.data.notifications as Array<Record<string, any>>).filter(
      (n) => n.related_entity_id === orderOneId
    );
    assert.strictEqual(orderNotifsAfter.length, 1, 'idempotent re-invocation must not duplicate');

    assert.deepStrictEqual(Object.keys(createdData.order).sort(), ALLOWED_ORDER_KEYS);
    assert.strictEqual(createdData.order.customer_id, customerA.id);
    assert.strictEqual(createdData.order.order_status, 'pending');
    assert.strictEqual(createdData.order.subtotal_etb, 3700); // 2*1450 + 1*800
    assert.strictEqual(createdData.order.delivery_fee_etb, 0);
    assert.strictEqual(createdData.order.total_etb, 3700);
    assert.strictEqual(createdData.order.total_quantity, 3);
    assert.strictEqual(createdData.order.currency, 'ETB');
    assert.strictEqual(createdData.order.idempotency_key, idemKeyA);
    assert.ok(createdData.order.order_reference.startsWith('AC-'));

    assert.strictEqual(createdData.items.length, 2);
    const expectedBasePublic = `${env.SUPABASE_URL.replace(/\/+$/, '')}/storage/v1/object/public`;
    const itemByProduct = new Map<string, Record<string, any>>();
    for (const item of createdData.items as Array<Record<string, any>>) {
      assert.deepStrictEqual(Object.keys(item).sort(), ALLOWED_ITEM_KEYS);
      itemByProduct.set(item.product_id, item);
    }

    const itemOne = itemByProduct.get(productOneId)!;
    assert.strictEqual(itemOne.artisan_profile_id, artisanOneProfileId);
    assert.strictEqual(itemOne.quantity, 2);
    assert.strictEqual(itemOne.unit_price_etb, 1450);
    assert.strictEqual(itemOne.line_total_etb, 2900);
    assert.deepStrictEqual(itemOne.selected_variations_snapshot, { Color: 'Ivory & Gold' });
    assert.strictEqual(
      itemOne.image_url_snapshot,
      `${expectedBasePublic}/product-images/${imageOnePath}`
    );

    const itemTwo = itemByProduct.get(productTwoId)!;
    assert.strictEqual(itemTwo.artisan_profile_id, artisanTwoProfileId);
    assert.strictEqual(itemTwo.quantity, 1);
    assert.strictEqual(itemTwo.unit_price_etb, 800);
    assert.strictEqual(itemTwo.line_total_etb, 800);
    assert.strictEqual(
      itemTwo.image_url_snapshot,
      `${expectedBasePublic}/product-images/${imageTwoPath}`
    );

    assert.deepStrictEqual(createdData.address, {
      recipient_name: 'Alpha Recipient',
      phone_number: '+251911223344',
      region: 'Addis Ababa',
      city: 'Bole',
      street_address: 'Bole Road House 14',
      delivery_instructions: 'Call on arrival',
    });

    // Verify stock deducted & cart converted with historical cart_items preserved
    await assertCartAndStockUnchanged(8, 5).catch(() => {}); // expect converted, check directly below
    const postStockRes = await directClient.query<{ id: string; stock_quantity: number }>(
      `SELECT id, stock_quantity FROM public.product_variants WHERE id = ANY($1::uuid[])`,
      [[variantOneId, variantTwoId]]
    );
    const postStockMap = new Map(postStockRes.rows.map((r) => [r.id, r.stock_quantity]));
    assert.strictEqual(postStockMap.get(variantOneId), 8);
    assert.strictEqual(postStockMap.get(variantTwoId), 5);

    const convertedCartRes = await directClient.query<{ id: string; status: string }>(
      `SELECT c.id, c.status FROM public.orders o JOIN public.carts c ON c.id = o.cart_id WHERE o.id = $1`,
      [orderOneId]
    );
    assert.strictEqual(convertedCartRes.rows[0].status, 'converted');
    const preservedCartItemsRes = await directClient.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM public.cart_items WHERE cart_id = $1`,
      [convertedCartRes.rows[0].id]
    );
    assert.strictEqual(Number(preservedCartItemsRes.rows[0].cnt), 2);

    const emptyCartNow = await apiRequest(baseUrl, 'GET', '/api/v1/cart', {
      token: customerA.accessToken,
    });
    assert.strictEqual(emptyCartNow.status, 200);
    assert.strictEqual(emptyCartNow.json.data.cart.id, null);
    assert.strictEqual(emptyCartNow.json.data.cart.items.length, 0);

    // Mutate live product price & saved address after checkout; order detail must preserve snapshots
    await directClient.query(`UPDATE public.product_variants SET price_etb = 9999.00 WHERE id = $1`, [
      variantOneId,
    ]);
    await directClient.query(
      `UPDATE public.addresses SET street_address = 'Changed Later Address 999' WHERE id = $1`,
      [customerAAddressId]
    );

    const snapshotCheckRes = await apiRequest(baseUrl, 'GET', `/api/v1/orders/${orderOneId}`, {
      token: customerA.accessToken,
    });
    assert.strictEqual(snapshotCheckRes.status, 200);
    assert.strictEqual(snapshotCheckRes.json.data.address.street_address, 'Bole Road House 14');
    assert.strictEqual(
      snapshotCheckRes.json.data.items.find((i: Record<string, any>) => i.product_id === productOneId)
        .unit_price_etb,
      1450
    );
    await directClient.query(`UPDATE public.product_variants SET price_etb = 1450.00 WHERE id = $1`, [
      variantOneId,
    ]);
    pass('Saved-address multi-artisan order creation, pricing, snapshots, stock deduction, and cart conversion verified');

    // Idempotent replay with same key and same request
    const replayRes = await apiRequest(baseUrl, 'POST', '/api/v1/orders', {
      token: customerA.accessToken,
      body: {
        address_id: customerAAddressId,
        idempotency_key: idemKeyA,
      },
    });
    assert.strictEqual(replayRes.status, 201);
    assert.strictEqual(replayRes.json.data.order.id, orderOneId);
    assert.strictEqual(replayRes.json.data.order.order_reference, createdData.order.order_reference);

    // Same key with conflicting address/payload -> 409 IDEMPOTENCY_CONFLICT
    const conflictPayloadRes = await apiRequest(baseUrl, 'POST', '/api/v1/orders', {
      token: customerA.accessToken,
      body: {
        delivery_address: validInline,
        idempotency_key: idemKeyA,
      },
    });
    assert.strictEqual(conflictPayloadRes.status, 409);
    assert.strictEqual(conflictPayloadRes.json.error.code, 'IDEMPOTENCY_CONFLICT');

    // New active cart conflict: add item to new cart and reuse idemKeyA -> 409 IDEMPOTENCY_CONFLICT
    const reAddRes = await apiRequest(baseUrl, 'POST', '/api/v1/cart/items', {
      token: customerA.accessToken,
      body: { product_variant_id: variantTwoId, quantity: 1 },
    });
    assert.strictEqual(reAddRes.status, 201);

    const newCartConflictRes = await apiRequest(baseUrl, 'POST', '/api/v1/orders', {
      token: customerA.accessToken,
      body: {
        address_id: customerAAddressId,
        idempotency_key: idemKeyA,
      },
    });
    assert.strictEqual(newCartConflictRes.status, 409);
    assert.strictEqual(newCartConflictRes.json.error.code, 'IDEMPOTENCY_CONFLICT');
    pass('Idempotency replay and payload/new-cart conflict protections verified');

    // =========================================================
    // 5. Inline Address Order + Concurrent HTTP Idempotency
    // =========================================================
    const addrCountBefore = await directClient.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM public.addresses WHERE user_id = $1`,
      [customerA.id]
    );
    const concurrentIdemKey = `concurrent-inline-${suffix}`;

    const concurrentOrders = await Promise.all(
      Array.from({ length: 3 }, () =>
        apiRequest(baseUrl, 'POST', '/api/v1/orders', {
          token: customerA.accessToken,
          body: {
            delivery_address: validInline,
            idempotency_key: concurrentIdemKey,
          },
        })
      )
    );
    for (const r of concurrentOrders) {
      assert.strictEqual(r.status, 201, `Expected 201, got ${r.status}`);
    }
    const distinctIds = Array.from(
      new Set(concurrentOrders.map((r) => r.json.data.order.id as string))
    );
    assert.strictEqual(distinctIds.length, 1);
    const inlineOrderId = distinctIds[0];
    createdOrderIds.push(inlineOrderId);

    // Stock on Variant 2 should be deducted once (from 5 down to 4)
    const afterInlineStock = await directClient.query<{ stock_quantity: number }>(
      `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
      [variantTwoId]
    );
    assert.strictEqual(afterInlineStock.rows[0].stock_quantity, 4);

    // Saved addresses count unchanged and source_address_id IS NULL
    const addrCountAfter = await directClient.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM public.addresses WHERE user_id = $1`,
      [customerA.id]
    );
    assert.strictEqual(addrCountAfter.rows[0].cnt, addrCountBefore.rows[0].cnt);
    const inlineSrcRes = await directClient.query<{ source_address_id: string | null }>(
      `SELECT source_address_id FROM public.order_addresses WHERE order_id = $1`,
      [inlineOrderId]
    );
    assert.strictEqual(inlineSrcRes.rows[0].source_address_id, null);
    assert.deepStrictEqual(concurrentOrders[0].json.data.address, {
      recipient_name: 'Inline Buyer',
      phone_number: '+251911556677',
      region: 'Addis Ababa',
      city: 'Yeka',
      street_address: 'Signal Street House 7',
      delivery_instructions: 'Ring bell twice',
    });
    pass('Concurrent HTTP checkout requests with same idempotency_key create 1 inline order and deduct stock once');

    // Create a 3rd order for Customer A (delivered) and 1 order for Customer B (isolation)
    assert.strictEqual(
      (
        await apiRequest(baseUrl, 'POST', '/api/v1/cart/items', {
          token: customerA.accessToken,
          body: { product_variant_id: variantTwoId, quantity: 1 },
        })
      ).status,
      201
    );
    const thirdOrderRes = await apiRequest(baseUrl, 'POST', '/api/v1/orders', {
      token: customerA.accessToken,
      body: { address_id: customerAAddressId },
    });
    assert.strictEqual(thirdOrderRes.status, 201);
    const thirdOrderId = thirdOrderRes.json.data.order.id as string;
    createdOrderIds.push(thirdOrderId);

    // Customer B creates 1 order
    assert.strictEqual(
      (
        await apiRequest(baseUrl, 'POST', '/api/v1/cart/items', {
          token: customerB.accessToken,
          body: { product_variant_id: variantTwoId, quantity: 1 },
        })
      ).status,
      201
    );
    const customerBOrderRes = await apiRequest(baseUrl, 'POST', '/api/v1/orders', {
      token: customerB.accessToken,
      body: { address_id: customerBAddressId },
    });
    assert.strictEqual(customerBOrderRes.status, 201);
    const customerBOrderId = customerBOrderRes.json.data.order.id as string;
    createdOrderIds.push(customerBOrderId);

    // Update thirdOrder status & timestamps + attach payment/delivery/tracking sentinels on orderOneId
    await directClient.query(
      `UPDATE public.orders
       SET order_status = 'delivered',
           placed_at = timezone('utc', now()) + interval '10 seconds'
       WHERE id = $1`,
      [thirdOrderId]
    );
    await directClient.query(
      `UPDATE public.orders
       SET placed_at = timezone('utc', now()) - interval '2 minutes'
       WHERE id = $1`,
      [orderOneId]
    );

    const secretSentinel = `CHAPA_INTERNAL_SECRET_${suffix}`;
    const unverifiedRefSentinel = `UNVERIFIED_PROVIDER_REF_${suffix}`;
    const verifiedRef = `VERIFIED_PROVIDER_REF_${suffix}`;
    const deliveryInternalNote = `INTERNAL_DISPATCH_NOTE_${suffix}`;

    await directClient.query(
      `INSERT INTO public.payments (
         order_id, customer_id, provider, tx_ref, provider_reference,
         amount_etb, currency, payment_status, is_server_verified, verified_at,
         failure_reason, raw_verification_payload, created_at
       )
       VALUES
         (
           $1, $2, 'chapa', $3, $4,
           3700.00, 'ETB', 'failed', FALSE, NULL,
           'Timeout', $6::jsonb, timezone('utc', now()) - interval '2 minutes'
         ),
         (
           $1, $2, 'chapa', $5, $7,
           3700.00, 'ETB', 'succeeded', TRUE, timezone('utc', now()) - interval '1 minute',
           NULL, $6::jsonb, timezone('utc', now()) - interval '1 minute'
         )`,
      [
        orderOneId,
        customerA.id,
        `tx-fail-${suffix}`,
        unverifiedRefSentinel,
        `tx-ok-${suffix}`,
        JSON.stringify({ secret_token: secretSentinel }),
        verifiedRef,
      ]
    );

    const deliveryRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.deliveries (
         order_id, delivery_partner, tracking_number, delivery_status,
         estimated_fee_etb, dispatched_at, notes
       )
       VALUES (
         $1, 'Addis Courier', $2, 'in_transit',
         120.00, timezone('utc', now()) - interval '20 minutes', $3
       )
       RETURNING id`,
      [orderOneId, `CUST-TRK-${suffix}`, deliveryInternalNote]
    );
    const deliveryId = deliveryRes.rows[0].id;

    await directClient.query(
      `INSERT INTO public.delivery_tracking_events (
         delivery_id, event_status, location, description, recorded_by, occurred_at
       )
       VALUES (
         $1, 'in_transit', 'Bole Hub', 'Departed Bole sorting hub', $2, timezone('utc', now()) - interval '10 minutes'
       )`,
      [deliveryId, adminUser.id]
    );

    // =========================================================
    // 6. Order History, Filtering, Search, Pagination & Ownership
    // =========================================================
    const historyPage1 = await apiRequest(
      baseUrl,
      'GET',
      '/api/v1/orders?page=1&limit=2',
      { token: customerA.accessToken }
    );
    assert.strictEqual(historyPage1.status, 200);
    assert.strictEqual(historyPage1.json.data.pagination.total, 3);
    assert.strictEqual(historyPage1.json.data.pagination.total_pages, 2);
    assert.strictEqual(historyPage1.json.data.orders.length, 2);
    assert.strictEqual(historyPage1.json.data.orders[0].id, thirdOrderId); // latest placed_at

    const historyPage2 = await apiRequest(
      baseUrl,
      'GET',
      '/api/v1/orders?page=2&limit=2',
      { token: customerA.accessToken }
    );
    assert.strictEqual(historyPage2.status, 200);
    assert.strictEqual(historyPage2.json.data.orders.length, 1);
    assert.strictEqual(historyPage2.json.data.orders[0].id, orderOneId); // earliest placed_at
    assert.strictEqual(historyPage2.json.data.orders[0].payment_status, 'succeeded');
    assert.strictEqual(historyPage2.json.data.orders[0].delivery_status, 'in_transit');

    const deliveredFilter = await apiRequest(
      baseUrl,
      'GET',
      '/api/v1/orders?status=delivered',
      { token: customerA.accessToken }
    );
    assert.strictEqual(deliveredFilter.status, 200);
    assert.strictEqual(deliveredFilter.json.data.orders.length, 1);
    assert.strictEqual(deliveredFilter.json.data.orders[0].id, thirdOrderId);

    const searchByRef = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/orders?search=${encodeURIComponent(createdData.order.order_reference)}`,
      { token: customerA.accessToken }
    );
    assert.strictEqual(searchByRef.status, 200);
    assert.strictEqual(searchByRef.json.data.orders.length, 1);
    assert.strictEqual(searchByRef.json.data.orders[0].id, orderOneId);

    const wildcardSearch = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/orders?search=${encodeURIComponent('%_NO_MATCH_%')}`,
      { token: customerA.accessToken }
    );
    assert.strictEqual(wildcardSearch.status, 200);
    assert.strictEqual(wildcardSearch.json.data.orders.length, 0);

    // Customer B sees only Customer B's order
    const custBHistory = await apiRequest(baseUrl, 'GET', '/api/v1/orders', {
      token: customerB.accessToken,
    });
    assert.strictEqual(custBHistory.status, 200);
    assert.strictEqual(custBHistory.json.data.orders.length, 1);
    assert.strictEqual(custBHistory.json.data.orders[0].id, customerBOrderId);

    // Foreign order access -> 404 ORDER_NOT_FOUND
    const foreignDetailRes = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/orders/${customerBOrderId}`,
      { token: customerA.accessToken }
    );
    assert.strictEqual(foreignDetailRes.status, 404);
    assert.strictEqual(foreignDetailRes.json.error.code, 'ORDER_NOT_FOUND');

    const missingOrderRes = await apiRequest(baseUrl, 'GET', `/api/v1/orders/${fakeUuid}`, {
      token: customerA.accessToken,
    });
    assert.strictEqual(missingOrderRes.status, 404);
    assert.strictEqual(missingOrderRes.json.error.code, 'ORDER_NOT_FOUND');
    pass('Order history filtering, search, pagination, descending sort, and cross-customer isolation verified');

    // =========================================================
    // 7. Response Security & Allowlist Verification
    // =========================================================
    const fullDetailRes = await apiRequest(baseUrl, 'GET', `/api/v1/orders/${orderOneId}`, {
      token: customerA.accessToken,
    });
    assert.strictEqual(fullDetailRes.status, 200);
    const detail = fullDetailRes.json.data;

    assert.strictEqual(detail.payments.length, 2);
    for (const p of detail.payments as Array<Record<string, any>>) {
      assert.deepStrictEqual(Object.keys(p).sort(), ALLOWED_PAYMENT_KEYS);
      if (p.is_server_verified) {
        assert.strictEqual(p.provider_reference, verifiedRef);
      } else {
        assert.strictEqual(p.provider_reference, null);
      }
    }

    assert.ok(detail.delivery);
    assert.deepStrictEqual(Object.keys(detail.delivery).sort(), ALLOWED_DELIVERY_KEYS);
    assert.strictEqual(detail.tracking_events.length, 1);
    assert.deepStrictEqual(
      Object.keys(detail.tracking_events[0]).sort(),
      ALLOWED_TRACKING_EVENT_KEYS
    );

    const serializedHistory = JSON.stringify(historyPage2.json);
    const serializedDetail = JSON.stringify(fullDetailRes.json);
    for (const forbidden of [
      'raw_verification_payload',
      'idempotency_request_hash',
      'cart_id',
      'recorded_by',
      secretSentinel,
      unverifiedRefSentinel,
      deliveryInternalNote,
      adminUser.id,
    ]) {
      assert.ok(!serializedHistory.includes(forbidden), `History leaked ${forbidden}`);
      assert.ok(!serializedDetail.includes(forbidden), `Detail leaked ${forbidden}`);
    }
    pass('Sensitive payment, hash, internal delivery note, and staff tracking fields are strictly excluded');

    // =========================================================
    // 8. Notification Savepoint Failure Handling
    // =========================================================
    const failCustomer = await createAndSignInSupabaseUser(
      `phase3-cust-orders-notifyfail-${suffix}@example.com`,
      `Customer Notify Fail ${suffix}`
    );
    createdUserIds.push(failCustomer.id);

    const addFailCartRes = await apiRequest(baseUrl, 'POST', '/api/v1/cart/items', {
      token: failCustomer.accessToken,
      body: { product_variant_id: variantTwoId, quantity: 1 },
    });
    assert.strictEqual(addFailCartRes.status, 201);

    const failTriggerName = `trg_test_fail_notify_${suffix}`;
    const failFunctionName = `raise_test_fail_notify_${suffix}`;
    await directClient.query(
      `CREATE OR REPLACE FUNCTION public.${failFunctionName}()
       RETURNS trigger
       LANGUAGE plpgsql
       AS $fn$
       BEGIN
         IF NEW.recipient_user_id = '${failCustomer.id}'::uuid THEN
           RAISE EXCEPTION 'Injected notification failure for savepoint test';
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

    const originalConsoleError = console.error;
    const capturedErrors: Array<unknown[]> = [];
    console.error = (...args: unknown[]) => {
      capturedErrors.push(args);
    };

    let failOrderRes: { status: number; json: Record<string, any> } | undefined;
    try {
      failOrderRes = await apiRequest(baseUrl, 'POST', '/api/v1/orders', {
        token: failCustomer.accessToken,
        body: { delivery_address: validInline },
      });
    } finally {
      console.error = originalConsoleError;
      await directClient
        .query(`DROP TRIGGER IF EXISTS ${failTriggerName} ON public.notifications`)
        .catch(() => {});
      await directClient
        .query(`DROP FUNCTION IF EXISTS public.${failFunctionName}()`)
        .catch(() => {});
    }

    assert.ok(failOrderRes, 'order creation response missing');
    assert.strictEqual(failOrderRes!.status, 201, 'order creation must succeed despite notification failure');
    const failOrderId = failOrderRes!.json.data.order.id as string;
    createdOrderIds.push(failOrderId);

    // Order committed to database.
    const committedOrderRes = await directClient.query<{ id: string }>(
      `SELECT id FROM public.orders WHERE id = $1`,
      [failOrderId]
    );
    assert.strictEqual(committedOrderRes.rows.length, 1, 'order must exist after commit');

    // No partial notification inserted for this order.
    const notificationCountRes = await directClient.query<{ c: string }>(
      `SELECT COUNT(*)::text AS c
       FROM public.notifications
       WHERE related_entity_id = $1
          OR idempotency_key = $2`,
      [failOrderId, `order_created:${failOrderId}`]
    );
    assert.strictEqual(
      Number(notificationCountRes.rows[0].c),
      0,
      'no notification may be inserted when notify_order_created fails'
    );

    // Normal order response shape preserved.
    assert.strictEqual(failOrderRes!.json.data.order.customer_id, failCustomer.id);
    assert.strictEqual(failOrderRes!.json.data.order.order_status, 'pending');

    // Transaction remained usable: follow-up read succeeds.
    const followUpDetailRes = await apiRequest(baseUrl, 'GET', `/api/v1/orders/${failOrderId}`, {
      token: failCustomer.accessToken,
    });
    assert.strictEqual(followUpDetailRes.status, 200);

    // Failure was logged without secrets or customer data.
    const serializedLogs = JSON.stringify(capturedErrors);
    assert.ok(
      capturedErrors.some((entry) =>
        String(entry[0] ?? '').includes('Notification failed (best-effort)')
      ),
      'notification failure must be logged'
    );
    assert.ok(serializedLogs.includes(failOrderId), 'log should include order id');
    assert.ok(
      !serializedLogs.includes(failCustomer.email),
      'log must not expose customer email'
    );
    pass('Notification savepoint failure preserves successful order creation and logs concise error');

    assert.strictEqual(
      pgQueryWarnings.length,
      0,
      `Expected no pg concurrent query warnings, saw: ${pgQueryWarnings.join('; ')}`
    );
    pass('Zero pg concurrent PoolClient.query() warnings emitted');

    console.log('\nAll Phase 3 Customer Orders API tests passed cleanly!');
  } finally {
    process.off('warning', onWarning);
    await directClient
      .query(`DROP TRIGGER IF EXISTS trg_test_fail_notify_${suffix} ON public.notifications`)
      .catch(() => {});
    await directClient
      .query(`DROP FUNCTION IF EXISTS public.raise_test_fail_notify_${suffix}()`)
      .catch(() => {});
    await directClient
      .query(`DELETE FROM public.notifications WHERE recipient_user_id = ANY($1::uuid[])`, [
        createdUserIds,
      ])
      .catch(() => {});
    await directClient
      .query(`DELETE FROM public.notifications WHERE related_entity_id = ANY($1::uuid[])`, [
        createdOrderIds,
      ])
      .catch(() => {});
    if (createdOrderIds.length > 0) {
      await directClient
        .query(
          `DELETE FROM public.delivery_tracking_events
           WHERE delivery_id IN (SELECT id FROM public.deliveries WHERE order_id = ANY($1::uuid[]))`,
          [createdOrderIds]
        )
        .catch(() => {});
      await directClient
        .query(`DELETE FROM public.deliveries WHERE order_id = ANY($1::uuid[])`, [
          createdOrderIds,
        ])
        .catch(() => {});
      await directClient
        .query(`DELETE FROM public.payments WHERE order_id = ANY($1::uuid[])`, [
          createdOrderIds,
        ])
        .catch(() => {});
      await directClient
        .query(`DELETE FROM public.order_addresses WHERE order_id = ANY($1::uuid[])`, [
          createdOrderIds,
        ])
        .catch(() => {});
      await directClient
        .query(`DELETE FROM public.order_items WHERE order_id = ANY($1::uuid[])`, [
          createdOrderIds,
        ])
        .catch(() => {});
      await directClient
        .query(`DELETE FROM public.orders WHERE id = ANY($1::uuid[])`, [createdOrderIds])
        .catch(() => {});
    }

    for (const userId of createdUserIds) {
      await directClient
        .query(
          `DELETE FROM public.cart_items
           WHERE cart_id IN (SELECT id FROM public.carts WHERE customer_id = $1)`,
          [userId]
        )
        .catch(() => {});
      await directClient
        .query(`DELETE FROM public.carts WHERE customer_id = $1`, [userId])
        .catch(() => {});
      await directClient
        .query(`DELETE FROM public.addresses WHERE user_id = $1`, [userId])
        .catch(() => {});
      await directClient
        .query(
          `DELETE FROM public.product_images
           WHERE product_id IN (
             SELECT id FROM public.products
             WHERE artisan_profile_id IN (SELECT id FROM public.artisan_profiles WHERE user_id = $1)
           )`,
          [userId]
        )
        .catch(() => {});
      await directClient
        .query(
          `DELETE FROM public.variant_option_values
           WHERE variant_id IN (
             SELECT pv.id FROM public.product_variants pv
             JOIN public.products p ON p.id = pv.product_id
             WHERE p.artisan_profile_id IN (SELECT id FROM public.artisan_profiles WHERE user_id = $1)
           )`,
          [userId]
        )
        .catch(() => {});
      await directClient
        .query(
          `DELETE FROM public.product_option_values
           WHERE option_id IN (
             SELECT po.id FROM public.product_options po
             JOIN public.products p ON p.id = po.product_id
             WHERE p.artisan_profile_id IN (SELECT id FROM public.artisan_profiles WHERE user_id = $1)
           )`,
          [userId]
        )
        .catch(() => {});
      await directClient
        .query(
          `DELETE FROM public.product_options
           WHERE product_id IN (
             SELECT id FROM public.products
             WHERE artisan_profile_id IN (SELECT id FROM public.artisan_profiles WHERE user_id = $1)
           )`,
          [userId]
        )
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
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    if (closePool) await pool.end().catch(() => {});
  }
}

if (require.main === module) {
  runPhase3CustomerOrdersTests(true).catch((err) => {
    console.error(
      'Phase 3 Customer Orders API test suite failed:',
      err instanceof Error ? err.message : err
    );
    process.exit(1);
  });
}
