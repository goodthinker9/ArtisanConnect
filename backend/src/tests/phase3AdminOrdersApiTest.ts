import assert from 'assert';
import crypto from 'crypto';
import http from 'http';
import { AddressInfo } from 'net';

import { createDirectClient } from '../../database/scripts/dbClient';
import { createApp } from '../app';
import { pool } from '../config/db';
import {
  apiRequest,
  createAndSignInSupabaseUser,
  deleteSupabaseUser,
} from './testHelpers';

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
  'requires_refund_review',
  'refund_review_reason',
  'refund_review_flagged_at',
  'refunded_at',
  'refunded_by',
  'refund_reference',
  'refund_notes',
  'created_at',
  'updated_at',
].sort();

const ALLOWED_QUEUE_ORDER_KEYS = [
  'id',
  'order_reference',
  'customer_id',
  'customer_full_name',
  'customer_email',
  'order_status',
  'subtotal_etb',
  'delivery_fee_etb',
  'total_etb',
  'total_quantity',
  'currency',
  'delivery_status',
  'payment_status',
  'requires_refund_review',
  'placed_at',
  'created_at',
  'updated_at',
].sort();

const ALLOWED_DETAIL_ORDER_KEYS = [
  'id',
  'order_reference',
  'customer_id',
  'customer',
  'order_status',
  'subtotal_etb',
  'delivery_fee_etb',
  'total_etb',
  'total_quantity',
  'currency',
  'cancellation_reason',
  'cancelled_at',
  'stock_restored_at',
  'placed_at',
  'created_at',
  'updated_at',
].sort();

const ALLOWED_HISTORY_KEYS = [
  'id',
  'previous_status',
  'new_status',
  'action_type',
  'reason',
  'notes',
  'admin_id',
  'admin_full_name',
  'admin_email',
  'created_at',
].sort();

export async function runPhase3AdminOrdersTests(closePool = false): Promise<void> {
  const suffix = crypto.randomBytes(4).toString('hex');
  const createdUserIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdCategoryIds: string[] = [];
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

    const getOrderNotifications = async (orderId: string) => {
      const res = await directClient.query<{
        id: string;
        recipient_user_id: string;
        notification_type: string;
        title: string;
        body: string;
        related_entity_type: string | null;
        related_entity_id: string | null;
        metadata: Record<string, any>;
        idempotency_key: string | null;
      }>(
        `SELECT id, recipient_user_id, notification_type, title, body,
                related_entity_type, related_entity_id, metadata, idempotency_key
         FROM public.notifications
         WHERE (related_entity_type = 'order' AND related_entity_id = $1::uuid)
            OR (metadata->>'order_id' = $1::text)
         ORDER BY created_at ASC, id ASC`,
        [orderId]
      );
      return res.rows;
    };

    // Seed an active category
    const catRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.categories (name, slug, is_active, display_order)
       VALUES ($1, $2, TRUE, 999)
       RETURNING id`,
      [`Orders Test Category ${suffix}`, `orders-test-cat-${suffix}`]
    );
    const categoryId = catRes.rows[0].id;
    createdCategoryIds.push(categoryId);

    // Create test actors
    const adminUser = await createAndSignInSupabaseUser(
      `phase3-orders-admin-${suffix}@example.com`,
      `Orders Admin ${suffix}`
    );
    createdUserIds.push(adminUser.id);
    await directClient.query(`UPDATE public.users SET role = 'admin' WHERE id = $1`, [
      adminUser.id,
    ]);

    const customerOne = await createAndSignInSupabaseUser(
      `phase3-orders-cust1-${suffix}@example.com`,
      `Abebe Customer ${suffix}`
    );
    createdUserIds.push(customerOne.id);
    await directClient.query(
      `UPDATE public.users SET phone_number = '+251911000111' WHERE id = $1`,
      [customerOne.id]
    );

    const customerTwo = await createAndSignInSupabaseUser(
      `phase3-orders-cust2-${suffix}@example.com`,
      `Makeda Buyer ${suffix}`
    );
    createdUserIds.push(customerTwo.id);

    const artisanUser = await createAndSignInSupabaseUser(
      `phase3-orders-artisan-${suffix}@example.com`,
      `Artisan Seller ${suffix}`
    );
    createdUserIds.push(artisanUser.id);

    const artisanProfileRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.artisan_profiles (
         user_id, business_name, slug, craft_specialty, region, city, verification_status, verified_at
       )
       VALUES ($1, $2, $3, 'Handloom Weaving', 'Addis Ababa', 'Bole', 'approved', timezone('utc', now()))
       RETURNING id`,
      [artisanUser.id, `Tibeb Loom ${suffix}`, `tibeb-loom-${suffix}`]
    );
    const artisanProfileId = artisanProfileRes.rows[0].id;
    await directClient.query(`UPDATE public.users SET role = 'artisan' WHERE id = $1`, [
      artisanUser.id,
    ]);

    const productRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.products (
         artisan_profile_id, category_id, name, slug, description, base_price_etb,
         origin_region, status, published_at
       )
       VALUES ($1, $2, $3, $4, 'Handwoven shawl', 1250.00, 'Addis Ababa', 'published', timezone('utc', now()))
       RETURNING id`,
      [artisanProfileId, categoryId, `Live Product ${suffix}`, `live-product-${suffix}`]
    );
    const productId = productRes.rows[0].id;

    const variantRes = await directClient.query<{ id: string }>(
      `UPDATE public.product_variants
       SET sku = $2, price_etb = 1250.00, stock_quantity = 25, is_available = TRUE
       WHERE product_id = $1 AND is_default = TRUE
       RETURNING id`,
      [productId, `SKU-${suffix}`]
    );
    const variantId = variantRes.rows[0].id;

    const addressRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.addresses (
         user_id, label, recipient_name, phone_number, region, city, street_address, delivery_instructions, is_default
       )
       VALUES ($1, 'Home', 'Original Recipient', '+251911223344', 'Addis Ababa', 'Bole', 'Street 12 House 4', 'Call before arrival', TRUE)
       RETURNING id`,
      [customerOne.id]
    );
    const sourceAddressId = addressRes.rows[0].id;

    // Seed 6 orders across all 6 order statuses
    const orderSpecs: Array<{
      ref: string;
      status: string;
      customerId: string;
      minutesAgo: number;
      cancellationReason?: string;
    }> = [
      { ref: `AC-${suffix}-01`, status: 'pending', customerId: customerOne.id, minutesAgo: 1 },
      { ref: `AC-${suffix}-02`, status: 'confirmed', customerId: customerOne.id, minutesAgo: 2 },
      { ref: `AC-${suffix}-03`, status: 'processing', customerId: customerOne.id, minutesAgo: 3 },
      { ref: `AC-${suffix}-04`, status: 'shipped', customerId: customerTwo.id, minutesAgo: 4 },
      { ref: `AC-${suffix}-05`, status: 'delivered', customerId: customerTwo.id, minutesAgo: 5 },
      {
        ref: `AC-${suffix}-06`,
        status: 'cancelled',
        customerId: customerTwo.id,
        minutesAgo: 6,
        cancellationReason: 'Customer changed delivery schedule',
      },
    ];

    for (const spec of orderSpecs) {
      const orderInsert = await directClient.query<{ id: string }>(
        `INSERT INTO public.orders (
           order_reference, customer_id, order_status,
           subtotal_etb, delivery_fee_etb, total_etb, total_quantity, currency,
           cancellation_reason, cancelled_at, placed_at
         )
         VALUES (
           $1, $2, $3,
           2500.00, 150.00, 2650.00, 2, 'ETB',
           $4,
           CASE WHEN $3 = 'cancelled' THEN timezone('utc', now()) ELSE NULL END,
           timezone('utc', now()) - ($5 || ' minutes')::interval
         )
         RETURNING id`,
        [
          spec.ref,
          spec.customerId,
          spec.status,
          spec.cancellationReason ?? null,
          String(spec.minutesAgo),
        ]
      );
      const oid = orderInsert.rows[0].id;
      createdOrderIds.push(oid);

      await directClient.query(
        `INSERT INTO public.order_items (
           order_id, product_id, product_variant_id, artisan_profile_id,
           product_name_snapshot, artisan_name_snapshot, variant_title_snapshot,
           selected_variations_snapshot, quantity, unit_price_etb, line_total_etb
         )
         VALUES ($1, $2, $3, $4, $5, $6, 'Snapshot Variant', $7::jsonb, 2, 1250.00, 2500.00)`,
        [
          oid,
          productId,
          variantId,
          artisanProfileId,
          `Snapshot Shawl ${suffix}`,
          `Snapshot Artisan ${suffix}`,
          JSON.stringify({ Color: 'Ivory & Gold' }),
        ]
      );

      await directClient.query(
        `INSERT INTO public.order_addresses (
           order_id, source_address_id, recipient_name, phone_number,
           region, city, street_address, delivery_instructions
         )
         VALUES ($1, $2, 'Snapshot Recipient', '+251911223344', 'Addis Ababa', 'Bole', 'Snapshot Street 12', 'Call gate guard')`,
        [oid, sourceAddressId]
      );
    }

    const pendingOrderId = createdOrderIds[0]; // AC-${suffix}-01
    const confirmedOrderId = createdOrderIds[1]; // AC-${suffix}-02 (intentionally no delivery row)
    const processingOrderId = createdOrderIds[2]; // AC-${suffix}-03

    // Mutate live product, variant price, and customer saved address AFTER order creation
    // to prove order details always read immutable order snapshots.
    await directClient.query(`UPDATE public.products SET name = $1 WHERE id = $2`, [
      `Mutated Live Product ${suffix}`,
      productId,
    ]);
    await directClient.query(`UPDATE public.product_variants SET price_etb = 9999.00 WHERE id = $1`, [
      variantId,
    ]);
    await directClient.query(
      `UPDATE public.addresses SET street_address = 'Mutated Live Address 999' WHERE id = $1`,
      [sourceAddressId]
    );

    // Seed 2 payment attempts on pendingOrderId with secret sentinels inside raw_verification_payload
    const secretSentinelA = `CHAPA_SECRET_KEY_${suffix}`;
    const secretSentinelB = `Bearer_INTERNAL_GATEWAY_${suffix}`;
    await directClient.query(
      `INSERT INTO public.payments (
         order_id, customer_id, provider, tx_ref, provider_reference,
         amount_etb, currency, payment_status, is_server_verified, verified_at,
         failure_reason, raw_verification_payload, created_at
       )
       VALUES
         (
           $1, $2, 'chapa', $3, NULL,
           2650.00, 'ETB', 'failed', FALSE, NULL,
           'Gateway timeout', $5::jsonb, timezone('utc', now()) - interval '2 minutes'
         ),
         (
           $1, $2, 'chapa', $4, $6,
           2650.00, 'ETB', 'succeeded', TRUE, timezone('utc', now()) - interval '1 minute',
           NULL, $7::jsonb, timezone('utc', now()) - interval '1 minute'
         )`,
      [
        pendingOrderId,
        customerOne.id,
        `tx-fail-${suffix}`,
        `tx-ok-${suffix}`,
        JSON.stringify({
          gateway_secret: secretSentinelA,
          authorization_header: secretSentinelB,
        }),
        `CHAPA-REF-${suffix}`,
        JSON.stringify({
          api_key: secretSentinelA,
          webhook_token: secretSentinelB,
        }),
      ]
    );

    // Seed delivery + out-of-order tracking events on pendingOrderId
    const deliveryInsert = await directClient.query<{ id: string }>(
      `INSERT INTO public.deliveries (
         order_id, delivery_partner, tracking_number, delivery_status,
         estimated_fee_etb, dispatched_at, notes
       )
       VALUES (
         $1, 'Addis Express', $2, 'in_transit',
         150.00, timezone('utc', now()) - interval '30 minutes', 'Fragile woven package'
       )
       RETURNING id`,
      [pendingOrderId, `TRK-${suffix}-01`]
    );
    const pendingDeliveryId = deliveryInsert.rows[0].id;

    // Insert later event first, earlier event second to verify ORDER BY occurred_at ASC
    await directClient.query(
      `INSERT INTO public.delivery_tracking_events (
         delivery_id, event_status, location, description, recorded_by, occurred_at
       )
       VALUES
         ($1, 'in_transit', 'Bole Dispatch Hub', 'Departed central hub', $2, timezone('utc', now()) - interval '10 minutes'),
         ($1, 'assigned', 'Addis Ababa Studio', 'Courier assigned to order', $2, timezone('utc', now()) - interval '25 minutes')`,
      [pendingDeliveryId, adminUser.id]
    );

    // Seed delivery on processingOrderId without tracking events
    await directClient.query(
      `INSERT INTO public.deliveries (order_id, delivery_partner, tracking_number, delivery_status)
       VALUES ($1, 'Regional Courier', $2, 'assigned')`,
      [processingOrderId, `TRK-${suffix}-03`]
    );

    // Snapshot DB timestamps & counts before API reads for data-integrity assertions (tests 29-31)
    const beforeSnapshot = await directClient.query<{
      orders_count: string;
      payments_count: string;
      deliveries_count: string;
      pending_order_updated: string;
    }>(
      `SELECT
         (SELECT COUNT(*)::text FROM public.orders WHERE id = ANY($1::uuid[])) AS orders_count,
         (SELECT COUNT(*)::text FROM public.payments WHERE order_id = $2) AS payments_count,
         (SELECT COUNT(*)::text FROM public.deliveries WHERE order_id = ANY($1::uuid[])) AS deliveries_count,
         (SELECT updated_at::text FROM public.orders WHERE id = $2) AS pending_order_updated`,
      [createdOrderIds, pendingOrderId]
    );

    // =========================================================
    // 1-6. Authorization Tests
    // =========================================================
    const unauthQueue = await apiRequest(baseUrl, 'GET', '/api/v1/admin/orders');
    assert.strictEqual(unauthQueue.status, 401);
    pass('1. Unauthenticated queue request rejected with 401');

    const custQueue = await apiRequest(baseUrl, 'GET', '/api/v1/admin/orders', {
      token: customerOne.accessToken,
    });
    assert.strictEqual(custQueue.status, 403);
    pass('2. Customer cannot access order queue (403)');

    const artisanQueue = await apiRequest(baseUrl, 'GET', '/api/v1/admin/orders', {
      token: artisanUser.accessToken,
    });
    assert.strictEqual(artisanQueue.status, 403);
    pass('3. Artisan cannot access order queue (403)');

    const custDetail = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/admin/orders/${pendingOrderId}`,
      { token: customerOne.accessToken }
    );
    assert.strictEqual(custDetail.status, 403);
    pass('4. Customer cannot access order details (403)');

    const artisanDetail = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/admin/orders/${pendingOrderId}`,
      { token: artisanUser.accessToken }
    );
    assert.strictEqual(artisanDetail.status, 403);
    pass('5. Artisan cannot access order details (403)');

    const adminQueue = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/admin/orders?search=${encodeURIComponent(suffix)}`,
      { token: adminUser.accessToken }
    );
    assert.strictEqual(adminQueue.status, 200, JSON.stringify(adminQueue.json));
    const adminDetail = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/admin/orders/${pendingOrderId}`,
      { token: adminUser.accessToken }
    );
    assert.strictEqual(adminDetail.status, 200, JSON.stringify(adminDetail.json));
    pass('6. Active admin accesses both queue and detail endpoints (200)');

    // =========================================================
    // 7-16. Orders Queue Tests
    // =========================================================
    const queueOrders = adminQueue.json.data.orders as Array<Record<string, any>>;
    assert.strictEqual(queueOrders.length, 6);
    assert.deepStrictEqual(Object.keys(queueOrders[0]).sort(), ALLOWED_QUEUE_ORDER_KEYS);
    assert.strictEqual(typeof queueOrders[0].subtotal_etb, 'number');
    assert.strictEqual(typeof queueOrders[0].delivery_fee_etb, 'number');
    assert.strictEqual(typeof queueOrders[0].total_etb, 'number');
    const pendingSummary = queueOrders.find((o) => o.id === pendingOrderId)!;
    const confirmedSummary = queueOrders.find((o) => o.id === confirmedOrderId)!;
    assert.strictEqual(pendingSummary.delivery_status, 'in_transit');
    assert.strictEqual(confirmedSummary.delivery_status, null);
    assert.strictEqual(pendingSummary.payment_status, 'succeeded');
    assert.strictEqual(pendingSummary.requires_refund_review, false);
    assert.strictEqual(confirmedSummary.payment_status, null);
    assert.strictEqual(confirmedSummary.requires_refund_review, false);
    assert.strictEqual(pendingSummary.phone_number, undefined);
    pass('7. Queue returns valid, minimal order summaries with delivery, payment_status, and requires_refund_review');

    const page1 = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/admin/orders?search=${encodeURIComponent(suffix)}&page=1&limit=2`,
      { token: adminUser.accessToken }
    );
    const page2 = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/admin/orders?search=${encodeURIComponent(suffix)}&page=2&limit=2`,
      { token: adminUser.accessToken }
    );
    assert.strictEqual(page1.status, 200);
    assert.strictEqual(page2.status, 200);
    assert.strictEqual(page1.json.data.orders.length, 2);
    assert.strictEqual(page2.json.data.orders.length, 2);
    const p1Ids = new Set(page1.json.data.orders.map((o: any) => o.id));
    for (const o of page2.json.data.orders) {
      assert.ok(!p1Ids.has(o.id), 'Pagination pages must not overlap');
    }
    pass('8. Pagination slices results without duplicates across pages');

    assert.deepStrictEqual(page1.json.data.pagination, {
      page: 1,
      limit: 2,
      total: 6,
      total_pages: 3,
    });
    pass('9. Pagination total and total_pages are accurate');

    for (const spec of orderSpecs) {
      const statusRes = await apiRequest(
        baseUrl,
        'GET',
        `/api/v1/admin/orders?status=${spec.status}&search=${encodeURIComponent(suffix)}`,
        { token: adminUser.accessToken }
      );
      assert.strictEqual(statusRes.status, 200);
      assert.strictEqual(statusRes.json.data.orders.length, 1);
      assert.strictEqual(statusRes.json.data.orders[0].order_status, spec.status);
      assert.strictEqual(statusRes.json.data.orders[0].order_reference, spec.ref);
    }
    pass('10. Status filtering works for all 6 order statuses');

    const byRef = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/admin/orders?search=${encodeURIComponent(`AC-${suffix}-04`)}`,
      { token: adminUser.accessToken }
    );
    assert.strictEqual(byRef.status, 200);
    assert.strictEqual(byRef.json.data.orders.length, 1);
    assert.strictEqual(byRef.json.data.orders[0].order_reference, `AC-${suffix}-04`);
    pass('11. Search by order_reference works');

    const byName = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/admin/orders?search=${encodeURIComponent(`Makeda Buyer ${suffix}`)}`,
      { token: adminUser.accessToken }
    );
    assert.strictEqual(byName.status, 200);
    assert.strictEqual(byName.json.data.orders.length, 3);
    assert.ok(
      byName.json.data.orders.every((o: any) => o.customer_id === customerTwo.id)
    );
    pass('12. Search by customer full_name works');

    const byEmail = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/admin/orders?search=${encodeURIComponent(`phase3-orders-cust1-${suffix}`)}`,
      { token: adminUser.accessToken }
    );
    assert.strictEqual(byEmail.status, 200);
    assert.strictEqual(byEmail.json.data.orders.length, 3);
    assert.ok(
      byEmail.json.data.orders.every((o: any) => o.customer_id === customerOne.id)
    );
    pass('13. Search by customer email works');

    const emptySearch = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/admin/orders?search=${encodeURIComponent(`nonexistent-order-${suffix}`)}`,
      { token: adminUser.accessToken }
    );
    assert.strictEqual(emptySearch.status, 200);
    assert.deepStrictEqual(emptySearch.json.data, {
      orders: [],
      pagination: {
        page: 1,
        limit: 20,
        total: 0,
        total_pages: 0,
      },
    });
    pass('14. Empty search results return empty list and zeroed pagination');

    for (const invalidPath of [
      '/api/v1/admin/orders?page=0',
      '/api/v1/admin/orders?page=-1',
      '/api/v1/admin/orders?page=abc',
      '/api/v1/admin/orders?page=1.5',
      '/api/v1/admin/orders?limit=0',
      '/api/v1/admin/orders?limit=101',
      '/api/v1/admin/orders?limit=xyz',
      '/api/v1/admin/orders?status=unknown_status',
      '/api/v1/admin/orders?status=',
      '/api/v1/admin/orders?payment_status=invalid',
      '/api/v1/admin/orders?payment_status=',
      '/api/v1/admin/orders?requires_refund_review=maybe',
    ]) {
      const badRes = await apiRequest(baseUrl, 'GET', invalidPath, {
        token: adminUser.accessToken,
      });
      assert.strictEqual(badRes.status, 400, `Expected 400 for ${invalidPath}, got ${badRes.status}`);
    }
    pass('15. Invalid page, limit, status, payment_status, and requires_refund_review params rejected with 400');

    const paySucceededFilter = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/admin/orders?payment_status=succeeded&search=${encodeURIComponent(suffix)}`,
      { token: adminUser.accessToken }
    );
    assert.strictEqual(paySucceededFilter.status, 200);
    assert.strictEqual(paySucceededFilter.json.data.orders.length, 1);
    assert.strictEqual(paySucceededFilter.json.data.orders[0].id, pendingOrderId);

    const payFailedFilter = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/admin/orders?payment_status=failed&search=${encodeURIComponent(suffix)}`,
      { token: adminUser.accessToken }
    );
    assert.strictEqual(payFailedFilter.status, 200);
    assert.strictEqual(payFailedFilter.json.data.orders.length, 0);

    const sqliSearch = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/admin/orders?search=${encodeURIComponent("' OR 1=1 -- %_ ; DROP TABLE orders; --")}`,
      { token: adminUser.accessToken }
    );
    assert.strictEqual(sqliSearch.status, 200);
    assert.strictEqual(sqliSearch.json.data.orders.length, 0);

    // Confirm literal % wildcard escaping does not match everything
    const wildcardSearch = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/admin/orders?search=${encodeURIComponent('%')}`,
      { token: adminUser.accessToken }
    );
    assert.strictEqual(wildcardSearch.status, 200);
    assert.strictEqual(
      wildcardSearch.json.data.orders.filter((o: any) => createdOrderIds.includes(o.id)).length,
      0
    );
    pass('16. SQL injection payloads and literal LIKE wildcards are safely handled');

    // =========================================================
    // 17-28. Order Details & Payment Privacy Tests
    // =========================================================
    const detailData = adminDetail.json.data;
    assert.deepStrictEqual(
      Object.keys(detailData).sort(),
      [
        'address',
        'delivery',
        'items',
        'order',
        'payments',
        'status_history',
        'tracking_events',
      ].sort()
    );
    assert.deepStrictEqual(Object.keys(detailData.order).sort(), ALLOWED_DETAIL_ORDER_KEYS);
    assert.strictEqual(detailData.order.stock_restored_at, null);
    assert.deepStrictEqual(detailData.status_history, []);
    assert.strictEqual(detailData.order.id, pendingOrderId);
    assert.strictEqual(detailData.order.order_reference, `AC-${suffix}-01`);
    assert.strictEqual(detailData.order.total_etb, 2650);
    assert.deepStrictEqual(detailData.order.customer, {
      id: customerOne.id,
      full_name: `Abebe Customer ${suffix}`,
      email: `phase3-orders-cust1-${suffix}@example.com`,
      phone_number: '+251911000111',
    });
    pass('17. Order detail returns accurate order and scoped customer info');

    assert.strictEqual(detailData.items.length, 1);
    assert.strictEqual(detailData.items[0].product_name_snapshot, `Snapshot Shawl ${suffix}`);
    assert.strictEqual(detailData.items[0].artisan_name_snapshot, `Snapshot Artisan ${suffix}`);
    assert.strictEqual(detailData.items[0].variant_title_snapshot, 'Snapshot Variant');
    assert.deepStrictEqual(detailData.items[0].selected_variations_snapshot, {
      Color: 'Ivory & Gold',
    });
    assert.strictEqual(detailData.items[0].unit_price_etb, 1250);
    assert.strictEqual(detailData.items[0].line_total_etb, 2500);
    pass('18. Order item snapshots remain immutable despite live product/price edits');

    assert.deepStrictEqual(detailData.address, {
      recipient_name: 'Snapshot Recipient',
      phone_number: '+251911223344',
      region: 'Addis Ababa',
      city: 'Bole',
      street_address: 'Snapshot Street 12',
      delivery_instructions: 'Call gate guard',
    });
    pass('19. Delivery address reads from immutable order_addresses snapshot');

    assert.strictEqual(detailData.payments.length, 2);
    const paymentStatuses = detailData.payments.map((p: any) => p.payment_status).sort();
    assert.deepStrictEqual(paymentStatuses, ['failed', 'succeeded']);
    pass('20. Multiple payment attempts are returned for the order');

    assert.ok(detailData.delivery);
    assert.strictEqual(detailData.delivery.delivery_partner, 'Addis Express');
    assert.strictEqual(detailData.delivery.tracking_number, `TRK-${suffix}-01`);
    assert.strictEqual(detailData.delivery.delivery_status, 'in_transit');
    assert.strictEqual(detailData.delivery.estimated_fee_etb, 150);
    pass('21. Delivery information is returned when present');

    assert.strictEqual(detailData.tracking_events.length, 2);
    assert.strictEqual(detailData.tracking_events[0].event_status, 'assigned');
    assert.strictEqual(detailData.tracking_events[1].event_status, 'in_transit');
    pass('22. Delivery tracking events are ordered by occurred_at ASC');

    const noDeliveryRes = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/admin/orders/${confirmedOrderId}`,
      { token: adminUser.accessToken }
    );
    assert.strictEqual(noDeliveryRes.status, 200);
    assert.strictEqual(noDeliveryRes.json.data.delivery, null);
    assert.deepStrictEqual(noDeliveryRes.json.data.tracking_events, []);
    pass('23. Missing optional delivery data returns null and empty tracking_events');

    const invalidUuidRes = await apiRequest(
      baseUrl,
      'GET',
      '/api/v1/admin/orders/not-a-uuid',
      { token: adminUser.accessToken }
    );
    assert.strictEqual(invalidUuidRes.status, 400);
    pass('24. Invalid order UUID is rejected with 400');

    const missingOrderRes = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/admin/orders/${crypto.randomUUID()}`,
      { token: adminUser.accessToken }
    );
    assert.strictEqual(missingOrderRes.status, 404);
    assert.strictEqual(missingOrderRes.json.error.code, 'ORDER_NOT_FOUND');
    pass('25. Nonexistent order UUID returns 404 ORDER_NOT_FOUND');

    const serializedQueue = JSON.stringify(adminQueue.json);
    const serializedDetail = JSON.stringify(adminDetail.json);
    assert.ok(!serializedQueue.includes('raw_verification_payload'));
    assert.ok(!serializedDetail.includes('raw_verification_payload'));
    assert.ok(!serializedDetail.includes(secretSentinelA));
    assert.ok(!serializedDetail.includes(secretSentinelB));
    pass('26-27. Responses never contain raw_verification_payload or gateway secrets');

    for (const payment of detailData.payments as Array<Record<string, unknown>>) {
      assert.deepStrictEqual(Object.keys(payment).sort(), ALLOWED_PAYMENT_KEYS);
    }
    pass('28. Payment fields strictly match the explicit allowlist');

    // =========================================================
    // 29-31. Data Integrity (Read-only verification)
    // =========================================================
    const afterSnapshot = await directClient.query<{
      orders_count: string;
      payments_count: string;
      deliveries_count: string;
      pending_order_updated: string;
    }>(
      `SELECT
         (SELECT COUNT(*)::text FROM public.orders WHERE id = ANY($1::uuid[])) AS orders_count,
         (SELECT COUNT(*)::text FROM public.payments WHERE order_id = $2) AS payments_count,
         (SELECT COUNT(*)::text FROM public.deliveries WHERE order_id = ANY($1::uuid[])) AS deliveries_count,
         (SELECT updated_at::text FROM public.orders WHERE id = $2) AS pending_order_updated`,
      [createdOrderIds, pendingOrderId]
    );
    assert.deepStrictEqual(afterSnapshot.rows[0], beforeSnapshot.rows[0]);
    pass('29-31. Read endpoints do not mutate order, payment, or delivery records');

    // =========================================================
    // 32-40. Phase 8B Task 2: Transitions, Cancellation & Audit History
    // =========================================================
    const suspendedAdmin = await createAndSignInSupabaseUser(
      `phase3-orders-sadmin-${suffix}@example.com`,
      `Suspended Admin ${suffix}`
    );
    createdUserIds.push(suspendedAdmin.id);
    await directClient.query(
      `UPDATE public.users SET role = 'admin', account_status = 'suspended' WHERE id = $1`,
      [suspendedAdmin.id]
    );

    const seedTask2Order = async (
      refSuffix: string,
      status: 'pending' | 'confirmed' | 'delivered',
      qty: number,
      withVerifiedPayment: boolean
    ): Promise<{ orderId: string; stockBefore: number }> => {
      const stockRes = await directClient.query<{ stock_quantity: number }>(
        `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
        [variantId]
      );
      const stockBefore = stockRes.rows[0].stock_quantity;
      const subtotal = 1250 * qty;
      const ins = await directClient.query<{ id: string }>(
        `INSERT INTO public.orders (
           order_reference, customer_id, order_status,
           subtotal_etb, delivery_fee_etb, total_etb, total_quantity, currency,
           placed_at
         )
         VALUES ($1, $2, $3, $4, 0, $4, $5, 'ETB', timezone('utc', now()))
         RETURNING id`,
        [`AC-${suffix}-${refSuffix}`, customerOne.id, status, subtotal, qty]
      );
      const oid = ins.rows[0].id;
      createdOrderIds.push(oid);

      await directClient.query(
        `INSERT INTO public.order_items (
           order_id, product_id, product_variant_id, artisan_profile_id,
           product_name_snapshot, artisan_name_snapshot, variant_title_snapshot,
           selected_variations_snapshot, quantity, unit_price_etb, line_total_etb
         )
         VALUES ($1, $2, $3, $4, 'Task2 Item', 'Task2 Artisan', 'Standard', '{}'::jsonb, $5, 1250.00, $6)`,
        [oid, productId, variantId, artisanProfileId, qty, subtotal]
      );
      await directClient.query(
        `INSERT INTO public.order_addresses (
           order_id, source_address_id, recipient_name, phone_number,
           region, city, street_address
         )
         VALUES ($1, $2, 'Task2 Recipient', '+251911223344', 'Addis Ababa', 'Bole', 'Task2 Street 9')`,
        [oid, sourceAddressId]
      );
      if (withVerifiedPayment) {
        await directClient.query(
          `INSERT INTO public.payments (
             order_id, customer_id, provider, tx_ref, provider_reference,
             amount_etb, currency, payment_status, is_server_verified, verified_at,
             raw_verification_payload
           )
           VALUES ($1, $2, 'chapa', $3, $4, $5, 'ETB', 'succeeded', TRUE, timezone('utc', now()), $6::jsonb)`,
          [
            oid,
            customerOne.id,
            `tx-t2-${refSuffix}-${suffix}`,
            `CHAPA-T2-${refSuffix}-${suffix}`,
            subtotal,
            JSON.stringify({ secret: secretSentinelA }),
          ]
        );
      }
      return { orderId: oid, stockBefore };
    };

    const lifecycleOrder = await seedTask2Order('T2LC', 'confirmed', 1, true);
    const unpaidPendingOrder = await seedTask2Order('T2UP', 'pending', 2, false);
    const unpaidConfirmedOrder = await seedTask2Order('T2UC', 'confirmed', 1, false);
    const paidCancelOrder = await seedTask2Order('T2PC', 'confirmed', 3, true);
    const concStatusOrder = await seedTask2Order('T2CS', 'confirmed', 1, true);
    const concCancelOrder = await seedTask2Order('T2CC', 'confirmed', 2, true);

    // 32. Auth & inactive-admin checks on mutation endpoints
    for (const [label, methodPath, body] of [
      ['status', `/api/v1/admin/orders/${lifecycleOrder.orderId}/status`, { target_status: 'processing' }],
      ['cancel', `/api/v1/admin/orders/${unpaidPendingOrder.orderId}/cancel`, { reason: 'Customer asked to cancel' }],
    ] as const) {
      const noAuth = await apiRequest(baseUrl, 'POST', methodPath, { body });
      assert.strictEqual(noAuth.status, 401, `${label} unauth must be 401`);

      const custMut = await apiRequest(baseUrl, 'POST', methodPath, {
        token: customerOne.accessToken,
        body,
      });
      assert.strictEqual(custMut.status, 403, `${label} customer must be 403`);

      const artMut = await apiRequest(baseUrl, 'POST', methodPath, {
        token: artisanUser.accessToken,
        body,
      });
      assert.strictEqual(artMut.status, 403, `${label} artisan must be 403`);

      const suspMut = await apiRequest(baseUrl, 'POST', methodPath, {
        token: suspendedAdmin.accessToken,
        body,
      });
      assert.strictEqual(suspMut.status, 403, `${label} suspended admin must be 403`);
      assert.strictEqual(suspMut.json.error.code, 'ACCOUNT_INACTIVE');
    }
    pass('32. Unauthenticated, non-admin, and suspended-admin mutation requests rejected');

    // 33. Strict schema validation (reject admin_id, invalid target_status, invalid reason, invalid UUID, missing order)
    const injectedAdminId = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/orders/${lifecycleOrder.orderId}/status`,
      {
        token: adminUser.accessToken,
        body: { target_status: 'processing', admin_id: customerOne.id },
      }
    );
    assert.strictEqual(injectedAdminId.status, 400);

    const cancelViaStatus = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/orders/${lifecycleOrder.orderId}/status`,
      {
        token: adminUser.accessToken,
        body: { target_status: 'cancelled' },
      }
    );
    assert.strictEqual(cancelViaStatus.status, 400);

    const confirmViaStatus = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/orders/${unpaidPendingOrder.orderId}/status`,
      {
        token: adminUser.accessToken,
        body: { target_status: 'confirmed' },
      }
    );
    assert.strictEqual(confirmViaStatus.status, 400);

    const injectedCancelAdminId = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/orders/${unpaidPendingOrder.orderId}/cancel`,
      {
        token: adminUser.accessToken,
        body: { reason: 'Valid reason', admin_id: customerOne.id },
      }
    );
    assert.strictEqual(injectedCancelAdminId.status, 400);

    for (const badReason of ['', '   ', 'no']) {
      const badCancel = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/admin/orders/${unpaidPendingOrder.orderId}/cancel`,
        {
          token: adminUser.accessToken,
          body: { reason: badReason },
        }
      );
      assert.strictEqual(badCancel.status, 400);
    }

    const badParamStatus = await apiRequest(
      baseUrl,
      'POST',
      '/api/v1/admin/orders/not-a-uuid/status',
      { token: adminUser.accessToken, body: { target_status: 'processing' } }
    );
    assert.strictEqual(badParamStatus.status, 400);

    const missingOrderStatus = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/orders/${crypto.randomUUID()}/status`,
      { token: adminUser.accessToken, body: { target_status: 'processing' } }
    );
    assert.strictEqual(missingOrderStatus.status, 404);
    assert.strictEqual(missingOrderStatus.json.error.code, 'ORDER_NOT_FOUND');

    const missingOrderCancel = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/orders/${crypto.randomUUID()}/cancel`,
      { token: adminUser.accessToken, body: { reason: 'Nonexistent order cancel' } }
    );
    assert.strictEqual(missingOrderCancel.status, 404);
    assert.strictEqual(missingOrderCancel.json.error.code, 'ORDER_NOT_FOUND');
    pass('33. Strict body validation, admin_id rejection, UUID checks, and 404 handling verified');

    // 34. Unpaid fulfillment & skipped/backward transitions rejected
    for (const target of ['processing', 'shipped', 'delivered']) {
      const res = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/admin/orders/${unpaidPendingOrder.orderId}/status`,
        { token: adminUser.accessToken, body: { target_status: target } }
      );
      assert.strictEqual(res.status, 409);
      assert.strictEqual(res.json.error.code, 'INVALID_ORDER_TRANSITION');
    }

    const unverifiedFulfill = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/orders/${unpaidConfirmedOrder.orderId}/status`,
      { token: adminUser.accessToken, body: { target_status: 'processing' } }
    );
    assert.strictEqual(unverifiedFulfill.status, 409);
    assert.strictEqual(unverifiedFulfill.json.error.code, 'INVALID_ORDER_TRANSITION');

    const skipToShipped = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/orders/${lifecycleOrder.orderId}/status`,
      { token: adminUser.accessToken, body: { target_status: 'shipped' } }
    );
    assert.strictEqual(skipToShipped.status, 409);
    assert.strictEqual(skipToShipped.json.error.code, 'INVALID_ORDER_TRANSITION');
    pass('34. Unpaid fulfillment, unverified confirmed orders, and skipped transitions rejected (409)');

    // 35. Valid lifecycle: confirmed -> processing -> shipped -> delivered + forbidden backward/cancel
    const toProcessing = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/orders/${lifecycleOrder.orderId}/status`,
      {
        token: adminUser.accessToken,
        body: { target_status: 'processing', notes: 'Packed for courier' },
      }
    );
    assert.strictEqual(toProcessing.status, 200, JSON.stringify(toProcessing.json));
    assert.strictEqual(toProcessing.json.data.order.order_status, 'processing');
    assert.strictEqual(toProcessing.json.data.transition.previous_status, 'confirmed');
    assert.strictEqual(toProcessing.json.data.transition.order_status, 'processing');
    assert.strictEqual(toProcessing.json.data.transition.refund_review_flagged, false);
    assert.ok(!JSON.stringify(toProcessing.json).includes(secretSentinelA));

    const skipToDelivered = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/orders/${lifecycleOrder.orderId}/status`,
      { token: adminUser.accessToken, body: { target_status: 'delivered' } }
    );
    assert.strictEqual(skipToDelivered.status, 409);

    const toShipped = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/orders/${lifecycleOrder.orderId}/status`,
      {
        token: adminUser.accessToken,
        body: { target_status: 'shipped', notes: 'Dispatched with courier' },
      }
    );
    assert.strictEqual(toShipped.status, 200);
    assert.strictEqual(toShipped.json.data.order.order_status, 'shipped');

    // Backward & cancel on shipped rejected
    const backFromShipped = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/orders/${lifecycleOrder.orderId}/status`,
      { token: adminUser.accessToken, body: { target_status: 'processing' } }
    );
    assert.strictEqual(backFromShipped.status, 409);

    const cancelShipped = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/orders/${lifecycleOrder.orderId}/cancel`,
      { token: adminUser.accessToken, body: { reason: 'Cannot cancel shipped' } }
    );
    assert.strictEqual(cancelShipped.status, 409);
    assert.strictEqual(cancelShipped.json.error.code, 'INVALID_ORDER_TRANSITION');

    const toDelivered = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/orders/${lifecycleOrder.orderId}/status`,
      {
        token: adminUser.accessToken,
        body: { target_status: 'delivered', notes: 'Signed by buyer' },
      }
    );
    assert.strictEqual(toDelivered.status, 200);
    assert.strictEqual(toDelivered.json.data.order.order_status, 'delivered');

    // Terminal delivered rejects transition & cancellation
    const cancelDelivered = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/orders/${lifecycleOrder.orderId}/cancel`,
      { token: adminUser.accessToken, body: { reason: 'Too late to cancel' } }
    );
    assert.strictEqual(cancelDelivered.status, 409);

    const backFromDelivered = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/orders/${lifecycleOrder.orderId}/status`,
      { token: adminUser.accessToken, body: { target_status: 'shipped' } }
    );
    assert.strictEqual(backFromDelivered.status, 409);

    // Status history entries & admin identity allowlist check
    const lifecycleDetail = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/admin/orders/${lifecycleOrder.orderId}`,
      { token: adminUser.accessToken }
    );
    assert.strictEqual(lifecycleDetail.status, 200);
    const history = lifecycleDetail.json.data.status_history as Array<Record<string, any>>;
    assert.strictEqual(history.length, 3);
    assert.deepStrictEqual(
      history.map((h) => h.action_type),
      ['process', 'ship', 'deliver']
    );
    for (const entry of history) {
      assert.deepStrictEqual(Object.keys(entry).sort(), ALLOWED_HISTORY_KEYS);
      assert.strictEqual(entry.admin_id, adminUser.id);
      assert.strictEqual(entry.admin_full_name, `Orders Admin ${suffix}`);
      assert.strictEqual(entry.admin_email, `phase3-orders-admin-${suffix}@example.com`);
    }
    pass('35. Valid lifecycle transitions, terminal/shipped/backward blocks, and status_history verified');

    // 36. Unpaid pending cancellation restores stock once & rejects duplicate cancellation
    const cancelUnpaid = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/orders/${unpaidPendingOrder.orderId}/cancel`,
      {
        token: adminUser.accessToken,
        body: { reason: 'Payment window expired', notes: 'No payment received' },
      }
    );
    assert.strictEqual(cancelUnpaid.status, 200, JSON.stringify(cancelUnpaid.json));
    assert.strictEqual(cancelUnpaid.json.data.order.order_status, 'cancelled');
    assert.ok(cancelUnpaid.json.data.order.stock_restored_at !== null);
    assert.strictEqual(cancelUnpaid.json.data.transition.refund_review_flagged, false);

    const stockAfterUnpaidCancel = (
      await directClient.query<{ stock_quantity: number }>(
        `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
        [variantId]
      )
    ).rows[0].stock_quantity;
    assert.strictEqual(stockAfterUnpaidCancel, unpaidPendingOrder.stockBefore + 2);

    const dupUnpaidCancel = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/orders/${unpaidPendingOrder.orderId}/cancel`,
      { token: adminUser.accessToken, body: { reason: 'Duplicate cancel' } }
    );
    assert.strictEqual(dupUnpaidCancel.status, 409);

    const stockAfterDupUnpaidCancel = (
      await directClient.query<{ stock_quantity: number }>(
        `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
        [variantId]
      )
    ).rows[0].stock_quantity;
    assert.strictEqual(stockAfterDupUnpaidCancel, stockAfterUnpaidCancel);
    pass('36. Unpaid order cancellation restores stock once and blocks duplicate cancellation');

    // 37. Paid cancellation restores stock once, flags refund review, and appears in queue filter
    const stockBeforePaidCancel = (
      await directClient.query<{ stock_quantity: number }>(
        `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
        [variantId]
      )
    ).rows[0].stock_quantity;

    const cancelPaid = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/orders/${paidCancelOrder.orderId}/cancel`,
      {
        token: adminUser.accessToken,
        body: { reason: 'Workshop stock damaged' },
      }
    );
    assert.strictEqual(cancelPaid.status, 200, JSON.stringify(cancelPaid.json));
    assert.strictEqual(cancelPaid.json.data.order.order_status, 'cancelled');
    assert.ok(cancelPaid.json.data.order.stock_restored_at !== null);
    assert.strictEqual(cancelPaid.json.data.transition.refund_review_flagged, true);
    assert.strictEqual(cancelPaid.json.data.payments[0].requires_refund_review, true);
    assert.ok(
      String(cancelPaid.json.data.payments[0].refund_review_reason).includes(
        'Workshop stock damaged'
      )
    );
    assert.ok(cancelPaid.json.data.payments[0].refund_review_flagged_at !== null);
    assert.deepStrictEqual(
      Object.keys(cancelPaid.json.data.payments[0]).sort(),
      ALLOWED_PAYMENT_KEYS
    );
    assert.ok(!JSON.stringify(cancelPaid.json).includes('raw_verification_payload'));
    assert.ok(!JSON.stringify(cancelPaid.json).includes(secretSentinelA));

    const stockAfterPaidCancel = (
      await directClient.query<{ stock_quantity: number }>(
        `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
        [variantId]
      )
    ).rows[0].stock_quantity;
    assert.strictEqual(stockAfterPaidCancel, stockBeforePaidCancel + 3);

    const reviewQueue = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/admin/orders?requires_refund_review=true&search=${encodeURIComponent(suffix)}`,
      { token: adminUser.accessToken }
    );
    assert.strictEqual(reviewQueue.status, 200);
    assert.strictEqual(reviewQueue.json.data.orders.length, 1);
    assert.strictEqual(reviewQueue.json.data.orders[0].id, paidCancelOrder.orderId);
    assert.strictEqual(reviewQueue.json.data.orders[0].requires_refund_review, true);

    const nonReviewQueue = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/admin/orders?requires_refund_review=false&search=${encodeURIComponent(suffix)}`,
      { token: adminUser.accessToken }
    );
    assert.strictEqual(nonReviewQueue.status, 200);
    assert.ok(
      nonReviewQueue.json.data.orders.every(
        (o: Record<string, any>) => o.id !== paidCancelOrder.orderId
      )
    );
    pass('37. Paid cancellation flags refund review, updates queue filters, and hides raw payload');

    // 38. Concurrent HTTP status transitions -> exactly 1 succeeds (200), 1 conflicts (409)
    const [csResA, csResB] = await Promise.all([
      apiRequest(baseUrl, 'POST', `/api/v1/admin/orders/${concStatusOrder.orderId}/status`, {
        token: adminUser.accessToken,
        body: { target_status: 'processing', notes: 'Concurrent A' },
      }),
      apiRequest(baseUrl, 'POST', `/api/v1/admin/orders/${concStatusOrder.orderId}/status`, {
        token: adminUser.accessToken,
        body: { target_status: 'processing', notes: 'Concurrent B' },
      }),
    ]);
    assert.deepStrictEqual([csResA.status, csResB.status].sort(), [200, 409]);

    const csHistCount = await directClient.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM public.order_status_history WHERE order_id = $1`,
      [concStatusOrder.orderId]
    );
    assert.strictEqual(csHistCount.rows[0].cnt, '1');
    pass('38. Concurrent status transition requests serialize cleanly (1x 200, 1x 409, 1 history row)');

    // 39. Concurrent HTTP cancellations -> exactly 1 succeeds (200), 1 conflicts (409), stock restored once
    const stockBeforeConcCancel = (
      await directClient.query<{ stock_quantity: number }>(
        `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
        [variantId]
      )
    ).rows[0].stock_quantity;

    const [ccResA, ccResB] = await Promise.all([
      apiRequest(baseUrl, 'POST', `/api/v1/admin/orders/${concCancelOrder.orderId}/cancel`, {
        token: adminUser.accessToken,
        body: { reason: 'Concurrent cancel A' },
      }),
      apiRequest(baseUrl, 'POST', `/api/v1/admin/orders/${concCancelOrder.orderId}/cancel`, {
        token: adminUser.accessToken,
        body: { reason: 'Concurrent cancel B' },
      }),
    ]);
    assert.deepStrictEqual([ccResA.status, ccResB.status].sort(), [200, 409]);

    const stockAfterConcCancel = (
      await directClient.query<{ stock_quantity: number }>(
        `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
        [variantId]
      )
    ).rows[0].stock_quantity;
    assert.strictEqual(stockAfterConcCancel, stockBeforeConcCancel + 2);

    const ccHistCount = await directClient.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM public.order_status_history WHERE order_id = $1`,
      [concCancelOrder.orderId]
    );
    assert.strictEqual(ccHistCount.rows[0].cnt, '1');
    pass('39. Concurrent cancel requests serialize cleanly (1x 200, 1x 409, single stock restoration)');

    // =========================================================
    // 40. Notification Integration for Admin Order Status & Cancellation
    // =========================================================
    const lifecycleNotifs = await getOrderNotifications(lifecycleOrder.orderId);
    const lifecycleStatusNotifs = lifecycleNotifs.filter(
      (n) => n.notification_type === 'order_status_changed'
    );
    assert.strictEqual(
      lifecycleStatusNotifs.length,
      3,
      'three genuine status changes must create three notifications'
    );
    assert.deepStrictEqual(
      lifecycleStatusNotifs.map((n) => n.metadata.status),
      ['processing', 'shipped', 'delivered']
    );
    for (const n of lifecycleStatusNotifs) {
      assert.strictEqual(n.recipient_user_id, customerOne.id);
      assert.strictEqual(n.related_entity_type, 'order');
      assert.strictEqual(n.related_entity_id, lifecycleOrder.orderId);
      assert.strictEqual(n.metadata.order_reference, `AC-${suffix}-T2LC`);
      assert.ok(n.body.includes(`AC-${suffix}-T2LC`));
      assert.strictEqual(
        n.idempotency_key,
        `order_status_changed:${lifecycleOrder.orderId}:${n.metadata.status}`
      );
    }
    assert.ok(
      !lifecycleNotifs.some((n) => n.title === 'Refund review required'),
      'no refund-review notification for a non-cancelled order'
    );
    const lifecycleOtherRecipientNotifs = await directClient.query<{ c: string }>(
      `SELECT COUNT(*)::text AS c
       FROM public.notifications
       WHERE related_entity_id = $1 AND recipient_user_id <> $2`,
      [lifecycleOrder.orderId, customerOne.id]
    );
    assert.strictEqual(Number(lifecycleOtherRecipientNotifs.rows[0].c), 0);

    for (const otherToken of [customerTwo.accessToken, artisanUser.accessToken]) {
      const otherNotifsRes = await apiRequest(baseUrl, 'GET', '/api/v1/notifications', {
        token: otherToken,
      });
      assert.strictEqual(otherNotifsRes.status, 200);
      const otherNotifs = otherNotifsRes.json.data.notifications as Array<Record<string, any>>;
      assert.ok(
        !otherNotifs.some((n) => n.related_entity_id === lifecycleOrder.orderId),
        'other users must not access another customer order notification'
      );
    }

    // Repeated same-status request must not duplicate notifications.
    const repeatProcessing = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/orders/${concStatusOrder.orderId}/status`,
      { token: adminUser.accessToken, body: { target_status: 'processing' } }
    );
    assert.strictEqual(repeatProcessing.status, 409);
    const concStatusNotifs = (await getOrderNotifications(concStatusOrder.orderId)).filter(
      (n) => n.notification_type === 'order_status_changed'
    );
    assert.strictEqual(concStatusNotifs.length, 1, 'repeated same-status must not duplicate notification');
    assert.strictEqual(concStatusNotifs[0].metadata.status, 'processing');
    assert.strictEqual(concStatusNotifs[0].recipient_user_id, customerOne.id);

    // Unpaid cancellation: status notification only, no refund-review notification.
    const unpaidCancelNotifs = (await getOrderNotifications(unpaidPendingOrder.orderId)).filter(
      (n) => n.notification_type === 'order_status_changed'
    );
    assert.strictEqual(unpaidCancelNotifs.length, 1);
    assert.strictEqual(unpaidCancelNotifs[0].title, 'Order cancelled');
    assert.strictEqual(unpaidCancelNotifs[0].metadata.status, 'cancelled');
    assert.strictEqual(unpaidCancelNotifs[0].recipient_user_id, customerOne.id);
    assert.ok(unpaidCancelNotifs[0].body.includes(`AC-${suffix}-T2UP`));
    const unpaidRefundReview = await directClient.query<{ c: string }>(
      `SELECT COUNT(*)::text AS c
       FROM public.notifications
       WHERE recipient_user_id = $1
         AND title = 'Refund review required'
         AND metadata->>'order_id' = $2`,
      [customerOne.id, unpaidPendingOrder.orderId]
    );
    assert.strictEqual(
      Number(unpaidRefundReview.rows[0].c),
      0,
      'unpaid cancellation must not create refund-review notification'
    );

    // Paid cancellation: status notification + exactly one refund-review notification referencing payment.
    const paidCancelPaymentRes = await directClient.query<{ id: string }>(
      `SELECT id FROM public.payments WHERE order_id = $1 AND payment_status = 'succeeded'`,
      [paidCancelOrder.orderId]
    );
    const paidCancelPaymentId = paidCancelPaymentRes.rows[0].id;
    const paidCancelNotifsBeforeRepeat = await getOrderNotifications(paidCancelOrder.orderId);
    const paidCancelStatusNotifs = paidCancelNotifsBeforeRepeat.filter(
      (n) => n.notification_type === 'order_status_changed'
    );
    const paidCancelRefundNotifs = paidCancelNotifsBeforeRepeat.filter(
      (n) => n.title === 'Refund review required'
    );
    assert.strictEqual(paidCancelStatusNotifs.length, 1);
    assert.strictEqual(paidCancelStatusNotifs[0].title, 'Order cancelled');
    assert.strictEqual(paidCancelStatusNotifs[0].metadata.status, 'cancelled');
    assert.strictEqual(paidCancelStatusNotifs[0].recipient_user_id, customerOne.id);
    assert.strictEqual(
      paidCancelRefundNotifs.length,
      1,
      'verified paid cancellation must create exactly one refund-review notification'
    );
    assert.strictEqual(paidCancelRefundNotifs[0].notification_type, 'system');
    assert.strictEqual(paidCancelRefundNotifs[0].recipient_user_id, customerOne.id);
    assert.strictEqual(paidCancelRefundNotifs[0].related_entity_type, 'payment');
    assert.strictEqual(paidCancelRefundNotifs[0].related_entity_id, paidCancelPaymentId);
    assert.strictEqual(paidCancelRefundNotifs[0].metadata.payment_id, paidCancelPaymentId);
    assert.strictEqual(paidCancelRefundNotifs[0].metadata.order_id, paidCancelOrder.orderId);

    const refundOtherRecipients = await directClient.query<{ c: string }>(
      `SELECT COUNT(*)::text AS c
       FROM public.notifications
       WHERE related_entity_id = $1 AND recipient_user_id <> $2`,
      [paidCancelPaymentId, customerOne.id]
    );
    assert.strictEqual(Number(refundOtherRecipients.rows[0].c), 0);

    // Repeated cancellation must not duplicate refund-review notifications.
    const dupPaidCancel = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/orders/${paidCancelOrder.orderId}/cancel`,
      { token: adminUser.accessToken, body: { reason: 'Duplicate paid cancel' } }
    );
    assert.strictEqual(dupPaidCancel.status, 409);
    const paidCancelNotifsAfterRepeat = await getOrderNotifications(paidCancelOrder.orderId);
    assert.strictEqual(paidCancelNotifsAfterRepeat.length, paidCancelNotifsBeforeRepeat.length);
    assert.strictEqual(
      paidCancelNotifsAfterRepeat.filter((n) => n.title === 'Refund review required').length,
      1
    );
    assert.strictEqual(
      paidCancelNotifsAfterRepeat.filter((n) => n.title === 'Order cancelled').length,
      1
    );

    // Failed payment cancellation: no refund-review notification.
    const failedPayCancelOrder = await seedTask2Order('T2FP', 'confirmed', 1, false);
    const failedPaymentRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.payments (
         order_id, customer_id, provider, tx_ref, provider_reference,
         amount_etb, currency, payment_status, is_server_verified, verified_at,
         failure_reason, raw_verification_payload
       ) VALUES ($1, $2, 'chapa', $3, NULL, 1250.00, 'ETB', 'failed', FALSE, NULL, 'Declined', $4::jsonb)
       RETURNING id`,
      [
        failedPayCancelOrder.orderId,
        customerOne.id,
        `tx-t2fp-${suffix}`,
        JSON.stringify({ secret: secretSentinelA }),
      ]
    );
    const failedPaymentId = failedPaymentRes.rows[0].id;
    const cancelFailed = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/orders/${failedPayCancelOrder.orderId}/cancel`,
      { token: adminUser.accessToken, body: { reason: 'Failed payment order cancel' } }
    );
    assert.strictEqual(cancelFailed.status, 200);
    assert.strictEqual(cancelFailed.json.data.transition.refund_review_flagged, false);
    const failedOrderNotifs = await getOrderNotifications(failedPayCancelOrder.orderId);
    assert.strictEqual(
      failedOrderNotifs.filter((n) => n.title === 'Refund review required').length,
      0
    );
    assert.strictEqual(
      failedOrderNotifs.filter((n) => n.notification_type === 'order_status_changed').length,
      1
    );
    const failedPaymentNotifs = await directClient.query<{ c: string }>(
      `SELECT COUNT(*)::text AS c
       FROM public.notifications
       WHERE related_entity_type = 'payment' AND related_entity_id = $1`,
      [failedPaymentId]
    );
    assert.strictEqual(Number(failedPaymentNotifs.rows[0].c), 0);

    // Unverified (initiated) payment cancellation: no refund-review notification.
    const unverifiedPayOrder = await seedTask2Order('T2UV', 'confirmed', 1, false);
    const unverifiedPaymentRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.payments (
         order_id, customer_id, provider, tx_ref, provider_reference,
         amount_etb, currency, payment_status, is_server_verified, verified_at,
         raw_verification_payload
       ) VALUES ($1, $2, 'chapa', $3, NULL, 1250.00, 'ETB', 'initiated', FALSE, NULL, $4::jsonb)
       RETURNING id`,
      [
        unverifiedPayOrder.orderId,
        customerOne.id,
        `tx-t2uv-${suffix}`,
        JSON.stringify({ secret: secretSentinelA }),
      ]
    );
    const unverifiedPaymentId = unverifiedPaymentRes.rows[0].id;
    const cancelUnverified = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/orders/${unverifiedPayOrder.orderId}/cancel`,
      { token: adminUser.accessToken, body: { reason: 'Unverified payment order cancel' } }
    );
    assert.strictEqual(cancelUnverified.status, 200);
    assert.strictEqual(cancelUnverified.json.data.transition.refund_review_flagged, false);
    const unverifiedOrderNotifs = await getOrderNotifications(unverifiedPayOrder.orderId);
    assert.strictEqual(
      unverifiedOrderNotifs.filter((n) => n.title === 'Refund review required').length,
      0
    );
    assert.strictEqual(
      unverifiedOrderNotifs.filter((n) => n.notification_type === 'order_status_changed').length,
      1
    );
    const unverifiedPaymentNotifs = await directClient.query<{ c: string }>(
      `SELECT COUNT(*)::text AS c
       FROM public.notifications
       WHERE related_entity_type = 'payment' AND related_entity_id = $1`,
      [unverifiedPaymentId]
    );
    assert.strictEqual(Number(unverifiedPaymentNotifs.rows[0].c), 0);

    // Status notification insertion failure must not roll back the order transition.
    const statusFailOrder = await seedTask2Order('T2SF', 'confirmed', 1, true);
    const statusFailTriggerName = `trg_test_fail_status_notify_${suffix}`;
    const statusFailFunctionName = `raise_test_fail_status_notify_${suffix}`;
    await directClient.query(
      `CREATE OR REPLACE FUNCTION public.${statusFailFunctionName}()
       RETURNS trigger
       LANGUAGE plpgsql
       AS $fn$
       BEGIN
         IF NEW.recipient_user_id = '${customerOne.id}'::uuid THEN
           RAISE EXCEPTION 'Injected status notification failure';
         END IF;
         RETURN NEW;
       END;
       $fn$`
    );
    await directClient.query(
      `CREATE TRIGGER ${statusFailTriggerName}
       BEFORE INSERT ON public.notifications
       FOR EACH ROW
       EXECUTE FUNCTION public.${statusFailFunctionName}()`
    );
    const capturedStatusFailLogs: string[] = [];
    const origConsoleErrorStatus = console.error;
    console.error = (...args: unknown[]) => {
      capturedStatusFailLogs.push(
        args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')
      );
    };
    let statusFailRes: { status: number; json: Record<string, any> } | undefined;
    try {
      statusFailRes = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/admin/orders/${statusFailOrder.orderId}/status`,
        { token: adminUser.accessToken, body: { target_status: 'processing' } }
      );
    } finally {
      console.error = origConsoleErrorStatus;
      await directClient
        .query(`DROP TRIGGER IF EXISTS ${statusFailTriggerName} ON public.notifications`)
        .catch(() => {});
      await directClient
        .query(`DROP FUNCTION IF EXISTS public.${statusFailFunctionName}()`)
        .catch(() => {});
    }
    assert.ok(statusFailRes);
    assert.strictEqual(statusFailRes!.status, 200);
    assert.strictEqual(statusFailRes!.json.data.order.order_status, 'processing');
    const statusFailHist = await directClient.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM public.order_status_history
       WHERE order_id = $1 AND new_status = 'processing'`,
      [statusFailOrder.orderId]
    );
    assert.strictEqual(Number(statusFailHist.rows[0].cnt), 1);
    assert.strictEqual((await getOrderNotifications(statusFailOrder.orderId)).length, 0);
    const statusFailLogsText = capturedStatusFailLogs.join('\n');
    assert.ok(statusFailLogsText.includes('Order notification failed (best-effort)'));
    assert.ok(statusFailLogsText.includes(statusFailOrder.orderId));
    assert.ok(statusFailLogsText.includes('notify_order_status_changed'));
    assert.ok(!statusFailLogsText.includes(secretSentinelA));

    // Refund-review notification insertion failure must not roll back cancellation.
    const refundFailOrder = await seedTask2Order('T2RF', 'confirmed', 1, true);
    const refundFailPaymentRes = await directClient.query<{ id: string }>(
      `SELECT id FROM public.payments WHERE order_id = $1 AND payment_status = 'succeeded'`,
      [refundFailOrder.orderId]
    );
    const refundFailPaymentId = refundFailPaymentRes.rows[0].id;
    const refundFailTriggerName = `trg_test_fail_refund_notify_${suffix}`;
    const refundFailFunctionName = `raise_test_fail_refund_notify_${suffix}`;
    await directClient.query(
      `CREATE OR REPLACE FUNCTION public.${refundFailFunctionName}()
       RETURNS trigger
       LANGUAGE plpgsql
       AS $fn$
       BEGIN
         IF NEW.recipient_user_id = '${customerOne.id}'::uuid
            AND NEW.title = 'Refund review required' THEN
           RAISE EXCEPTION 'Injected refund-review notification failure';
         END IF;
         RETURN NEW;
       END;
       $fn$`
    );
    await directClient.query(
      `CREATE TRIGGER ${refundFailTriggerName}
       BEFORE INSERT ON public.notifications
       FOR EACH ROW
       EXECUTE FUNCTION public.${refundFailFunctionName}()`
    );
    const capturedRefundFailLogs: string[] = [];
    const origConsoleErrorRefund = console.error;
    console.error = (...args: unknown[]) => {
      capturedRefundFailLogs.push(
        args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')
      );
    };
    let refundFailRes: { status: number; json: Record<string, any> } | undefined;
    try {
      refundFailRes = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/admin/orders/${refundFailOrder.orderId}/cancel`,
        { token: adminUser.accessToken, body: { reason: 'Refund notification failure test' } }
      );
    } finally {
      console.error = origConsoleErrorRefund;
      await directClient
        .query(`DROP TRIGGER IF EXISTS ${refundFailTriggerName} ON public.notifications`)
        .catch(() => {});
      await directClient
        .query(`DROP FUNCTION IF EXISTS public.${refundFailFunctionName}()`)
        .catch(() => {});
    }
    assert.ok(refundFailRes);
    assert.strictEqual(refundFailRes!.status, 200);
    assert.strictEqual(refundFailRes!.json.data.order.order_status, 'cancelled');
    assert.strictEqual(refundFailRes!.json.data.transition.refund_review_flagged, true);
    const refundFailOrderNotifs = await getOrderNotifications(refundFailOrder.orderId);
    assert.strictEqual(
      refundFailOrderNotifs.filter((n) => n.notification_type === 'order_status_changed').length,
      1
    );
    assert.strictEqual(
      refundFailOrderNotifs.filter((n) => n.title === 'Refund review required').length,
      0
    );
    const refundFailPayFlag = await directClient.query<{ requires_refund_review: boolean }>(
      `SELECT requires_refund_review FROM public.payments WHERE id = $1`,
      [refundFailPaymentId]
    );
    assert.strictEqual(refundFailPayFlag.rows[0].requires_refund_review, true);
    const refundFailLogsText = capturedRefundFailLogs.join('\n');
    assert.ok(refundFailLogsText.includes('Order notification failed (best-effort)'));
    assert.ok(refundFailLogsText.includes(refundFailPaymentId));
    assert.ok(refundFailLogsText.includes('notify_refund_review'));
    assert.ok(!refundFailLogsText.includes(secretSentinelA));

    pass('40. Admin status, cancellation, refund-review, isolation, and savepoint notification checks passed');

    assert.strictEqual(
      pgQueryWarnings.length,
      0,
      `Expected no pg concurrent query warnings, saw: ${pgQueryWarnings.join('; ')}`
    );
    pass('No pg concurrent client.query() warnings emitted');

    console.log('\nAll Phase 3 Admin Orders API tests passed cleanly!');
  } finally {
    process.off('warning', onWarning);
    await directClient
      .query(`DROP TRIGGER IF EXISTS trg_test_fail_status_notify_${suffix} ON public.notifications`)
      .catch(() => {});
    await directClient
      .query(`DROP FUNCTION IF EXISTS public.raise_test_fail_status_notify_${suffix}()`)
      .catch(() => {});
    await directClient
      .query(`DROP TRIGGER IF EXISTS trg_test_fail_refund_notify_${suffix} ON public.notifications`)
      .catch(() => {});
    await directClient
      .query(`DROP FUNCTION IF EXISTS public.raise_test_fail_refund_notify_${suffix}()`)
      .catch(() => {});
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
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    if (closePool) await pool.end().catch(() => {});
  }
}

if (require.main === module) {
  runPhase3AdminOrdersTests(true).catch((err) => {
    console.error(
      'Phase 3 Admin Orders API test suite failed:',
      err instanceof Error ? err.message : err
    );
    process.exit(1);
  });
}
