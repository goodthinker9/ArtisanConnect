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

export async function runPhase3ArtisanFulfillmentTests(closePool = false): Promise<void> {
  const suffix = crypto.randomBytes(4).toString('hex');
  const createdUserIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const directClient = createDirectClient();
  let server: http.Server | null = null;

  const pass = (label: string) => console.log(`[PASS] ${label}`);

  try {
    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    await directClient.connect();

    const getOrderItemNotifications = async (orderItemId: string) => {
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
         WHERE related_entity_type = 'order_item' AND related_entity_id = $1::uuid
         ORDER BY created_at ASC, id ASC`,
        [orderItemId]
      );
      return res.rows;
    };

    const catRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.categories (name, slug, is_active, display_order)
       VALUES ($1, $2, TRUE, 997)
       RETURNING id`,
      [`Artisan Fulfillment Cat ${suffix}`, `artisan-fulfillment-cat-${suffix}`]
    );
    const categoryId = catRes.rows[0].id;
    createdCategoryIds.push(categoryId);

    async function createArtisanUser(label: string, approved: boolean, active = true) {
      const user = await createAndSignInSupabaseUser(
        `phase3-af-${label}-${suffix}@example.com`,
        `Artisan ${label} ${suffix}`
      );
      createdUserIds.push(user.id);
      await directClient.query(`UPDATE public.users SET role = 'artisan', account_status = $2 WHERE id = $1`, [
        user.id,
        active ? 'active' : 'suspended',
      ]);
      const profileRes = await directClient.query<{ id: string }>(
        `INSERT INTO public.artisan_profiles (
           user_id, business_name, slug, craft_specialty, region, city, verification_status, verified_at, is_accepting_orders
         )
         VALUES ($1, $2, $3, 'Weaving', 'Addis Ababa', 'Bole', $4, $5, TRUE)
         RETURNING id`,
        [
          user.id,
          `Shop ${label} ${suffix}`,
          `shop-${label}-${suffix}`,
          approved ? 'approved' : 'pending',
          approved ? new Date().toISOString() : null,
        ]
      );
      return { user, profileId: profileRes.rows[0].id };
    }

    const approvedArtisan = await createArtisanUser('approved', true);
    const otherArtisan = await createArtisanUser('other', true);
    const unapprovedArtisan = await createArtisanUser('unapproved', false);
    const inactiveArtisan = await createArtisanUser('inactive', true, false);

    const nonArtisanUser = await createAndSignInSupabaseUser(
      `phase3-af-customer-${suffix}@example.com`,
      `Customer ${suffix}`
    );
    createdUserIds.push(nonArtisanUser.id);

    async function createProduct(artisanProfileId: string, label: string) {
      const productRes = await directClient.query<{ id: string }>(
        `INSERT INTO public.products (
           artisan_profile_id, category_id, name, slug, description, base_price_etb,
           origin_region, status, published_at
         )
         VALUES ($1, $2, $3, $4, 'Product', 1000.00, 'Addis Ababa', 'published', timezone('utc', now()))
         RETURNING id`,
        [artisanProfileId, categoryId, `Product ${label} ${suffix}`, `product-${label}-${suffix}`]
      );
      const productId = productRes.rows[0].id;
      const variantRes = await directClient.query<{ id: string }>(
        `UPDATE public.product_variants
         SET sku = $2, price_etb = 1000.00, stock_quantity = 25, is_available = TRUE
         WHERE product_id = $1 AND is_default = TRUE
         RETURNING id`,
        [productId, `SKU-${label}-${suffix}`]
      );
      return { productId, variantId: variantRes.rows[0].id };
    }

    const approvedProduct = await createProduct(approvedArtisan.profileId, 'approved');
    const otherProduct = await createProduct(otherArtisan.profileId, 'other');

    async function createOrder(options: {
      artisanProfileId: string;
      productId: string;
      variantId: string;
      orderStatus: string;
      paid: boolean;
      verified: boolean;
      paymentStatus?: string;
      productName: string;
    }) {
      const orderRes = await directClient.query<{ id: string; order_reference: string }>(
        `INSERT INTO public.orders (
           order_reference, customer_id, order_status,
           subtotal_etb, delivery_fee_etb, total_etb, total_quantity, currency, placed_at
         )
         VALUES ($1, $2, $3, 1000.00, 100.00, 1100.00, 1, 'ETB', timezone('utc', now()))
         RETURNING id, order_reference`,
        [`AC-AF-${options.productName}-${suffix}`, nonArtisanUser.id, options.orderStatus]
      );
      const orderId = orderRes.rows[0].id;
      createdOrderIds.push(orderId);

      await directClient.query(
        `INSERT INTO public.order_items (
           order_id, product_id, product_variant_id, artisan_profile_id,
           product_name_snapshot, artisan_name_snapshot, variant_title_snapshot,
           selected_variations_snapshot, image_url_snapshot, quantity, unit_price_etb, line_total_etb
         )
         VALUES ($1, $2, $3, $4, $5, $6, 'Variant', '{}'::jsonb, NULL, 1, 1000.00, 1000.00)`,
        [orderId, options.productId, options.variantId, options.artisanProfileId, options.productName, `Artisan ${suffix}`]
      );

      await directClient.query(
        `INSERT INTO public.order_addresses (order_id, recipient_name, phone_number, region, city, street_address)
         VALUES ($1, 'Recipient', '+251900000000', 'Addis Ababa', 'Bole', 'Secret Street')`,
        [orderId]
      );

      if (options.paid || options.paymentStatus) {
        const paymentStatus = options.paymentStatus ?? (options.paid ? 'succeeded' : 'failed');
        await directClient.query(
          `INSERT INTO public.payments (
             order_id, customer_id, tx_ref, amount_etb, currency, payment_status,
             is_server_verified, verified_at
           )
           VALUES ($1, $2, $3, 1100.00, 'ETB', $4, $5, $6)`,
          [
            orderId,
            nonArtisanUser.id,
            `TX-AF-${options.productName}-${suffix}`,
            paymentStatus,
            options.verified,
            options.verified ? new Date().toISOString() : null,
          ]
        );
      }

      return orderId;
    }

    const eligibleOrderId = await createOrder({
      artisanProfileId: approvedArtisan.profileId,
      productId: approvedProduct.productId,
      variantId: approvedProduct.variantId,
      orderStatus: 'confirmed',
      paid: true,
      verified: true,
      productName: 'eligible',
    });

    const unpaidOrderId = await createOrder({
      artisanProfileId: approvedArtisan.profileId,
      productId: approvedProduct.productId,
      variantId: approvedProduct.variantId,
      orderStatus: 'pending',
      paid: false,
      verified: false,
      productName: 'unpaid',
    });

    const unverifiedOrderId = await createOrder({
      artisanProfileId: approvedArtisan.profileId,
      productId: approvedProduct.productId,
      variantId: approvedProduct.variantId,
      orderStatus: 'pending',
      paid: true,
      verified: false,
      paymentStatus: 'pending',
      productName: 'pendingpay',
    });

    const failedPaymentOrderId = await createOrder({
      artisanProfileId: approvedArtisan.profileId,
      productId: approvedProduct.productId,
      variantId: approvedProduct.variantId,
      orderStatus: 'pending',
      paid: false,
      verified: false,
      paymentStatus: 'failed',
      productName: 'failedpay',
    });

    const cancelledOrderId = await createOrder({
      artisanProfileId: approvedArtisan.profileId,
      productId: approvedProduct.productId,
      variantId: approvedProduct.variantId,
      orderStatus: 'cancelled',
      paid: true,
      verified: true,
      productName: 'cancelled',
    });

    const secondEligibleOrderId = await createOrder({
      artisanProfileId: approvedArtisan.profileId,
      productId: approvedProduct.productId,
      variantId: approvedProduct.variantId,
      orderStatus: 'confirmed',
      paid: true,
      verified: true,
      productName: 'rejectme',
    });

    const crossOrderId = await createOrder({
      artisanProfileId: otherArtisan.profileId,
      productId: otherProduct.productId,
      variantId: otherProduct.variantId,
      orderStatus: 'confirmed',
      paid: true,
      verified: true,
      productName: 'cross',
    });

    // Fetch the approved artisan's eligible item ID.
    const itemRes = await directClient.query<{ id: string }>(
      `SELECT id FROM public.order_items WHERE order_id = $1`,
      [eligibleOrderId]
    );
    const eligibleItemId = itemRes.rows[0].id;

    const secondItemRes = await directClient.query<{ id: string }>(
      `SELECT id FROM public.order_items WHERE order_id = $1`,
      [secondEligibleOrderId]
    );
    const secondItemId = secondItemRes.rows[0].id;

    const crossItemRes = await directClient.query<{ id: string }>(
      `SELECT id FROM public.order_items WHERE order_id = $1`,
      [crossOrderId]
    );
    const crossItemId = crossItemRes.rows[0].id;

    // Dedicated paid confirmed orders for authorization and transition tests.
    const authActionOrderId = await createOrder({
      artisanProfileId: approvedArtisan.profileId,
      productId: approvedProduct.productId,
      variantId: approvedProduct.variantId,
      orderStatus: 'confirmed',
      paid: true,
      verified: true,
      productName: 'authaction',
    });
    const authActionItemRes = await directClient.query<{ id: string }>(
      `SELECT id FROM public.order_items WHERE order_id = $1`,
      [authActionOrderId]
    );
    const authActionItemId = authActionItemRes.rows[0].id;

    const stockOrderId = await createOrder({
      artisanProfileId: approvedArtisan.profileId,
      productId: approvedProduct.productId,
      variantId: approvedProduct.variantId,
      orderStatus: 'confirmed',
      paid: true,
      verified: true,
      productName: 'stockreject',
    });
    const stockItemRes = await directClient.query<{ id: string }>(
      `SELECT id FROM public.order_items WHERE order_id = $1`,
      [stockOrderId]
    );
    const stockItemId = stockItemRes.rows[0].id;

    const invalidPendingOrderId = await createOrder({
      artisanProfileId: approvedArtisan.profileId,
      productId: approvedProduct.productId,
      variantId: approvedProduct.variantId,
      orderStatus: 'confirmed',
      paid: true,
      verified: true,
      productName: 'invalidpending',
    });
    const invalidPendingItemRes = await directClient.query<{ id: string }>(
      `SELECT id FROM public.order_items WHERE order_id = $1`,
      [invalidPendingOrderId]
    );
    const invalidPendingItemId = invalidPendingItemRes.rows[0].id;

    const acceptedNoPrepareOrderId = await createOrder({
      artisanProfileId: approvedArtisan.profileId,
      productId: approvedProduct.productId,
      variantId: approvedProduct.variantId,
      orderStatus: 'confirmed',
      paid: true,
      verified: true,
      productName: 'acceptednoprepare',
    });
    const acceptedNoPrepareItemRes = await directClient.query<{ id: string }>(
      `SELECT id FROM public.order_items WHERE order_id = $1`,
      [acceptedNoPrepareOrderId]
    );
    const acceptedNoPrepareItemId = acceptedNoPrepareItemRes.rows[0].id;

    // Shared same-order fixture for multi-artisan isolation tests.
    const sharedOrderId = await createOrder({
      artisanProfileId: approvedArtisan.profileId,
      productId: approvedProduct.productId,
      variantId: approvedProduct.variantId,
      orderStatus: 'confirmed',
      paid: true,
      verified: true,
      productName: 'shared',
    });
    await directClient.query(
      `INSERT INTO public.order_items (
         order_id, product_id, product_variant_id, artisan_profile_id,
         product_name_snapshot, artisan_name_snapshot, variant_title_snapshot,
         selected_variations_snapshot, quantity, unit_price_etb, line_total_etb
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'Variant', '{}'::jsonb, 1, 1000.00, 1000.00)`,
      [sharedOrderId, otherProduct.productId, otherProduct.variantId, otherArtisan.profileId, 'Shared Other Product', `Artisan ${suffix}`]
    );

    const sharedItemsRes = await directClient.query<{ id: string; artisan_profile_id: string }>(
      `SELECT id, artisan_profile_id FROM public.order_items WHERE order_id = $1`,
      [sharedOrderId]
    );
    const sharedApprovedItemId = sharedItemsRes.rows.find(
      (row) => row.artisan_profile_id === approvedArtisan.profileId
    )!.id;
    const sharedOtherItemId = sharedItemsRes.rows.find(
      (row) => row.artisan_profile_id === otherArtisan.profileId
    )!.id;

    const adminUser = await createAndSignInSupabaseUser(
      `phase3-af-admin-${suffix}@example.com`,
      `Admin ${suffix}`
    );
    createdUserIds.push(adminUser.id);
    await directClient.query(`UPDATE public.users SET role = 'admin' WHERE id = $1`, [adminUser.id]);

    // Unauthenticated
    {
      const res = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me/orders');
      assert.strictEqual(res.status, 401, 'Unauthenticated list must be 401.');
      pass('Unauthenticated list rejected');
    }

    // Non-artisan
    {
      const res = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me/orders', {
        token: nonArtisanUser.accessToken,
      });
      assert.strictEqual(res.status, 403, 'Non-artisan list must be 403.');
      pass('Non-artisan list rejected');
    }

    // Inactive artisan
    {
      const res = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me/orders', {
        token: inactiveArtisan.user.accessToken,
      });
      assert.strictEqual(res.status, 403, 'Inactive artisan list must be 403.');
      pass('Inactive artisan rejected');
    }

    // Unapproved artisan
    {
      const res = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me/orders', {
        token: unapprovedArtisan.user.accessToken,
      });
      assert.strictEqual(res.status, 403, 'Unapproved artisan list must be 403.');
      pass('Unapproved artisan rejected');
    }

    // List returns only approved artisan's orders.
    {
      const res = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me/orders', {
        token: approvedArtisan.user.accessToken,
      });
      assert.strictEqual(res.status, 200, 'Approved artisan list must succeed.');
      const body = res.json as { items: Array<Record<string, unknown>>; total: number };
      const ids = body.items.map((item) => item.id);
      assert.ok(ids.includes(eligibleOrderId), 'Approved artisan list must include the eligible order.');
      assert.ok(!ids.includes(crossOrderId), 'Cross-artisan order must not appear.');
      assert.ok(body.items.every((item) => !('customer_id' in item)), 'List must not expose customer_id.');
      pass('List privacy and ownership');
    }

    // Pagination
    {
      const page1 = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me/orders?page=1&limit=1', {
        token: approvedArtisan.user.accessToken,
      });
      const page2 = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me/orders?page=2&limit=1', {
        token: approvedArtisan.user.accessToken,
      });
      assert.strictEqual(page1.status, 200);
      assert.strictEqual(page2.status, 200);
      assert.notStrictEqual(
        (page1.json as any).items[0].id,
        (page2.json as any).items[0].id,
        'Pagination pages must differ.'
      );
      pass('Pagination');
    }

    // Filters
    {
      const byOrderStatus = await apiRequest(
        baseUrl,
        'GET',
        '/api/v1/artisans/me/orders?order_status=pending',
        { token: approvedArtisan.user.accessToken }
      );
      assert.strictEqual(byOrderStatus.status, 200);
      assert.ok(
        (byOrderStatus.json as any).items.every((item: any) => item.id !== cancelledOrderId),
        'Cancelled order must be filtered out by order_status=pending.'
      );

      const byFulfillmentStatus = await apiRequest(
        baseUrl,
        'GET',
        '/api/v1/artisans/me/orders?fulfillment_status=pending',
        { token: approvedArtisan.user.accessToken }
      );
      assert.strictEqual(byFulfillmentStatus.status, 200);

      const bySearch = await apiRequest(
        baseUrl,
        'GET',
        `/api/v1/artisans/me/orders?search=${encodeURIComponent('eligible')}`,
        { token: approvedArtisan.user.accessToken }
      );
      assert.strictEqual(bySearch.status, 200);
      assert.ok((bySearch.json as any).items.some((item: any) => item.id === eligibleOrderId));
      pass('Filters and search');
    }

    // Detail privacy
    {
      const res = await apiRequest(
        baseUrl,
        'GET',
        `/api/v1/artisans/me/orders/${eligibleOrderId}`,
        { token: approvedArtisan.user.accessToken }
      );
      assert.strictEqual(res.status, 200, 'Detail must succeed.');
      const body = res.json as any;
      assert.strictEqual(body.id, eligibleOrderId);
      assert.ok(!('customer_id' in body), 'Detail must not expose customer_id.');
      assert.ok(!('customer' in body), 'Detail must not expose customer object.');
      assert.ok(!('payment' in body) && !('payments' in body), 'Detail must not expose payments.');
      assert.strictEqual(body.delivery_region, null, 'Artisan must not receive protected address region under RLS.');
      assert.strictEqual(body.delivery_city, null, 'Artisan must not receive protected address city under RLS.');
      assert.ok(!('street_address' in (body.delivery ?? {})), 'Delivery must not expose street address.');
      assert.ok(Array.isArray(body.items) && body.items.length === 1);
      const item = body.items[0];
      assert.strictEqual(item.id, eligibleItemId);
      assert.ok(!('unit_price_etb' in item) === false);
      assert.ok(item.fulfillment && item.fulfillment.fulfillment_status === 'pending');
      assert.ok(!('stock_restored_at' in item.fulfillment), 'Fulfillment must not expose stock_restored_at.');
      pass('Detail privacy');
    }

    // Cross-artisan access
    {
      const res = await apiRequest(
        baseUrl,
        'GET',
        `/api/v1/artisans/me/orders/${crossOrderId}`,
        { token: approvedArtisan.user.accessToken }
      );
      assert.strictEqual(res.status, 404, 'Cross-artisan order detail must be 404.');
      pass('Cross-artisan detail blocked');
    }

    // Accept action
    const idempotencyKey = `idem-${suffix}`;
    {
      const res = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/orders/${eligibleOrderId}/items/${eligibleItemId}/accept`,
        { token: approvedArtisan.user.accessToken, body: { idempotency_key: idempotencyKey } }
      );
      assert.strictEqual(res.status, 200, 'Accept must succeed.');
      assert.strictEqual((res.json as any).fulfillment_status, 'accepted');
      assert.strictEqual((res.json as any).outcome, 'transitioned');
      pass('Accept action');
    }

    // Idempotency replay
    {
      const res = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/orders/${eligibleOrderId}/items/${eligibleItemId}/accept`,
        { token: approvedArtisan.user.accessToken, body: { idempotency_key: idempotencyKey } }
      );
      assert.strictEqual(res.status, 200, 'Idempotent replay must succeed.');
      assert.strictEqual((res.json as any).outcome, 'transitioned');
      pass('Idempotency replay');
    }

    // Idempotency conflict
    {
      const res = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/orders/${eligibleOrderId}/items/${eligibleItemId}/preparing`,
        { token: approvedArtisan.user.accessToken, body: { idempotency_key: idempotencyKey } }
      );
      assert.strictEqual(res.status, 409, 'Idempotency conflict must be 409.');
      assert.strictEqual((res.json as any).error?.code, 'IDEMPOTENCY_CONFLICT');
      pass('Idempotency conflict');
    }

    // Preparing
    {
      const res = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/orders/${eligibleOrderId}/items/${eligibleItemId}/preparing`,
        { token: approvedArtisan.user.accessToken, body: { notes: 'Started work', idempotency_key: `prep-${suffix}` } }
      );
      assert.strictEqual(res.status, 200, 'Preparing must succeed.');
      assert.strictEqual((res.json as any).fulfillment_status, 'preparing');
      pass('Preparing action');
    }

    // Ready for shipment
    {
      const res = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/orders/${eligibleOrderId}/items/${eligibleItemId}/ready-for-shipment`,
        { token: approvedArtisan.user.accessToken, body: { idempotency_key: `ready-${suffix}` } }
      );
      assert.strictEqual(res.status, 200, 'Ready for shipment must succeed.');
      assert.strictEqual((res.json as any).fulfillment_status, 'ready_for_shipment');
      pass('Ready for shipment action');
    }

    // Validation: reject reason too short
    {
      const res = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/orders/${secondEligibleOrderId}/items/${secondItemId}/reject`,
        { token: approvedArtisan.user.accessToken, body: { reason: 'no' } }
      );
      assert.strictEqual(res.status, 400, 'Short rejection reason must be 400.');
      pass('Rejection reason validation');
    }

    // Validation: notes too long
    {
      const res = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/orders/${secondEligibleOrderId}/items/${secondItemId}/accept`,
        { token: approvedArtisan.user.accessToken, body: { notes: 'x'.repeat(501) } }
      );
      assert.strictEqual(res.status, 400, 'Long notes must be 400.');
      pass('Notes validation');
    }

    // Reject action
    {
      const res = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/orders/${secondEligibleOrderId}/items/${secondItemId}/reject`,
        {
          token: approvedArtisan.user.accessToken,
          body: { reason: 'Out of stock for this variant', notes: 'Restocked later', idempotency_key: `reject-${suffix}` },
        }
      );
      assert.strictEqual(res.status, 200, 'Reject must succeed.');
      assert.strictEqual((res.json as any).fulfillment_status, 'rejected');
      pass('Reject action');
    }

    // Pending payment RPC error
    {
      const unpaidItemRes = await directClient.query<{ id: string }>(
        `SELECT id FROM public.order_items WHERE order_id = $1`,
        [unpaidOrderId]
      );
      const res = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/orders/${unpaidOrderId}/items/${unpaidItemRes.rows[0].id}/accept`,
        { token: approvedArtisan.user.accessToken, body: {} }
      );
      assert.strictEqual(res.status, 409, 'Unpaid order accept must be 409.');
      assert.strictEqual((res.json as any).error?.code, 'ORDER_NOT_PAID');
      pass('Unpaid payment RPC error');
    }

    // Unverified payment
    {
      const itemRes = await directClient.query<{ id: string }>(
        `SELECT id FROM public.order_items WHERE order_id = $1`,
        [unverifiedOrderId]
      );
      const res = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/orders/${unverifiedOrderId}/items/${itemRes.rows[0].id}/accept`,
        { token: approvedArtisan.user.accessToken, body: {} }
      );
      assert.strictEqual(res.status, 409, 'Unverified payment accept must be 409.');
      assert.strictEqual((res.json as any).error?.code, 'ORDER_NOT_PAID');
      pass('Unverified payment RPC error');
    }

    // Failed payment
    {
      const itemRes = await directClient.query<{ id: string }>(
        `SELECT id FROM public.order_items WHERE order_id = $1`,
        [failedPaymentOrderId]
      );
      const res = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/orders/${failedPaymentOrderId}/items/${itemRes.rows[0].id}/accept`,
        { token: approvedArtisan.user.accessToken, body: {} }
      );
      assert.strictEqual(res.status, 409, 'Failed payment accept must be 409.');
      assert.strictEqual((res.json as any).error?.code, 'ORDER_NOT_PAID');
      pass('Failed payment RPC error');
    }

    // Ineligible global order status
    {
      const itemRes = await directClient.query<{ id: string }>(
        `SELECT id FROM public.order_items WHERE order_id = $1`,
        [cancelledOrderId]
      );
      const res = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/orders/${cancelledOrderId}/items/${itemRes.rows[0].id}/accept`,
        { token: approvedArtisan.user.accessToken, body: {} }
      );
      assert.ok(res.status === 409, 'Cancelled order accept must be 409.');
      pass('Ineligible global status RPC error');
    }

    // Cross-artisan action
    {
      const res = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/orders/${crossOrderId}/items/${crossItemId}/accept`,
        { token: approvedArtisan.user.accessToken, body: {} }
      );
      assert.strictEqual(res.status, 404, 'Cross-artisan action must be 404.');
      pass('Cross-artisan action blocked');
    }

    // Unapproved profile action
    {
      // Create a paid order owned by unapproved artisan is not needed; use eligible order item with unapproved token -> profile not approved.
      const res = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/orders/${eligibleOrderId}/items/${eligibleItemId}/preparing`,
        { token: unapprovedArtisan.user.accessToken, body: {} }
      );
      assert.strictEqual(res.status, 403, 'Unapproved artisan action must be 403.');
      pass('Unapproved artisan action blocked');
    }

    // Authorization action denial
    {
      const actions = [
        { suffix: 'accept', body: {} },
        { suffix: 'reject', body: { reason: 'Authorization denial test reason' } },
        { suffix: 'preparing', body: {} },
        { suffix: 'ready-for-shipment', body: {} },
      ];
      const actors = [
        { name: 'unauthenticated', token: undefined, expected: 401 },
        { name: 'customer', token: nonArtisanUser.accessToken, expected: 403 },
        { name: 'unapproved', token: unapprovedArtisan.user.accessToken, expected: 403 },
        { name: 'inactive', token: inactiveArtisan.user.accessToken, expected: 403 },
      ];
      for (const actor of actors) {
        for (const action of actions) {
          const res = await apiRequest(
            baseUrl,
            'POST',
            `/api/v1/artisans/me/orders/${authActionOrderId}/items/${authActionItemId}/${action.suffix}`,
            { token: actor.token, body: action.body }
          );
          assert.strictEqual(
            res.status,
            actor.expected,
            `${actor.name} ${action.suffix} must return ${actor.expected}.`
          );
        }
      }
      pass('Authorization action denial');
    }

    // Stock integrity and idempotent rejection
    {
      const itemVariantRes = await directClient.query<{ product_variant_id: string; quantity: number }>(
        `SELECT product_variant_id, quantity FROM public.order_items WHERE id = $1`,
        [stockItemId]
      );
      const stockVariantId = itemVariantRes.rows[0].product_variant_id;
      const itemQuantity = itemVariantRes.rows[0].quantity;

      const stockBeforeRes = await directClient.query<{ stock_quantity: number }>(
        `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
        [stockVariantId]
      );
      const stockBefore = stockBeforeRes.rows[0].stock_quantity;

      const rejectKey = `stock-reject-${suffix}`;
      const rejectRes = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/orders/${stockOrderId}/items/${stockItemId}/reject`,
        {
          token: approvedArtisan.user.accessToken,
          body: { reason: 'Stock integrity rejection test', idempotency_key: rejectKey },
        }
      );
      assert.strictEqual(rejectRes.status, 200, 'Stock rejection must succeed.');
      assert.strictEqual((rejectRes.json as any).fulfillment_status, 'rejected');

      const stockAfterRejectRes = await directClient.query<{ stock_quantity: number }>(
        `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
        [stockVariantId]
      );
      assert.strictEqual(
        stockAfterRejectRes.rows[0].stock_quantity,
        stockBefore + itemQuantity,
        'Rejection must restore exact stock.'
      );

      const replayRes = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/orders/${stockOrderId}/items/${stockItemId}/reject`,
        {
          token: approvedArtisan.user.accessToken,
          body: { reason: 'Stock integrity rejection test', idempotency_key: rejectKey },
        }
      );
      assert.strictEqual(replayRes.status, 200, 'Idempotent rejection replay must succeed.');
      assert.strictEqual((replayRes.json as any).outcome, 'transitioned');
      assert.strictEqual(
        (replayRes.json as any).event_id,
        (rejectRes.json as any).event_id,
        'Replay must return the same event.'
      );

      const stockAfterReplayRes = await directClient.query<{ stock_quantity: number }>(
        `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
        [stockVariantId]
      );
      assert.strictEqual(
        stockAfterReplayRes.rows[0].stock_quantity,
        stockBefore + itemQuantity,
        'Idempotent replay must not restore stock twice.'
      );

      const fulfillmentIdRes = await directClient.query<{ id: string }>(
        `SELECT f.id FROM public.order_item_fulfillments f JOIN public.order_items oi ON oi.id = f.order_item_id WHERE oi.id = $1`,
        [stockItemId]
      );
      const eventCountRes = await directClient.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM public.order_item_fulfillment_events WHERE fulfillment_id = $1`,
        [fulfillmentIdRes.rows[0].id]
      );
      assert.strictEqual(eventCountRes.rows[0].count, '1', 'Rejection must create exactly one event.');

      const acceptAfterRejectRes = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/orders/${stockOrderId}/items/${stockItemId}/accept`,
        {
          token: approvedArtisan.user.accessToken,
          body: { idempotency_key: `accept-after-reject-${suffix}` },
        }
      );
      assert.strictEqual(acceptAfterRejectRes.status, 409, 'Accept after rejection must be rejected.');
      assert.strictEqual(
        (acceptAfterRejectRes.json as any).error?.code,
        'INVALID_FULFILLMENT_TRANSITION'
      );

      const stockAfterInvalidAcceptRes = await directClient.query<{ stock_quantity: number }>(
        `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
        [stockVariantId]
      );
      assert.strictEqual(
        stockAfterInvalidAcceptRes.rows[0].stock_quantity,
        stockBefore + itemQuantity,
        'Invalid transition must not change stock.'
      );

      const eventCountAfterInvalidRes = await directClient.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM public.order_item_fulfillment_events WHERE fulfillment_id = $1`,
        [fulfillmentIdRes.rows[0].id]
      );
      assert.strictEqual(
        eventCountAfterInvalidRes.rows[0].count,
        '1',
        'Invalid transition must not create an event.'
      );

      pass('Stock integrity and idempotent rejection');
    }

    // Invalid transitions and error mapping
    {
      const invalidPendingVariantRes = await directClient.query<{ product_variant_id: string }>(
        `SELECT product_variant_id FROM public.order_items WHERE id = $1`,
        [invalidPendingItemId]
      );
      const invalidPendingVariantId = invalidPendingVariantRes.rows[0].product_variant_id;

      const stockBeforeInvalidRes = await directClient.query<{ stock_quantity: number }>(
        `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
        [invalidPendingVariantId]
      );
      const stockBeforeInvalid = stockBeforeInvalidRes.rows[0].stock_quantity;

      const prepBeforeAcceptRes = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/orders/${invalidPendingOrderId}/items/${invalidPendingItemId}/preparing`,
        { token: approvedArtisan.user.accessToken, body: {} }
      );
      assert.strictEqual(prepBeforeAcceptRes.status, 409, 'Preparing before acceptance must be rejected.');
      assert.strictEqual(
        (prepBeforeAcceptRes.json as any).error?.code,
        'INVALID_FULFILLMENT_TRANSITION'
      );

      const shortRejectRes = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/orders/${invalidPendingOrderId}/items/${invalidPendingItemId}/reject`,
        { token: approvedArtisan.user.accessToken, body: { reason: 'no' } }
      );
      assert.strictEqual(shortRejectRes.status, 400, 'Short rejection reason must be rejected.');
      assert.strictEqual((shortRejectRes.json as any).error?.code, 'VALIDATION_ERROR');

      const stockAfterInvalidRes = await directClient.query<{ stock_quantity: number }>(
        `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
        [invalidPendingVariantId]
      );
      assert.strictEqual(
        stockAfterInvalidRes.rows[0].stock_quantity,
        stockBeforeInvalid,
        'Invalid pending transitions must not change stock.'
      );

      const invalidPendingFulfillmentRes = await directClient.query<{ id: string }>(
        `SELECT f.id FROM public.order_item_fulfillments f JOIN public.order_items oi ON oi.id = f.order_item_id WHERE oi.id = $1`,
        [invalidPendingItemId]
      );
      const invalidPendingEventCountRes = await directClient.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM public.order_item_fulfillment_events WHERE fulfillment_id = $1`,
        [invalidPendingFulfillmentRes.rows[0].id]
      );
      assert.strictEqual(
        invalidPendingEventCountRes.rows[0].count,
        '0',
        'Invalid pending transitions must not create events.'
      );

      const acceptRes = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/orders/${acceptedNoPrepareOrderId}/items/${acceptedNoPrepareItemId}/accept`,
        { token: approvedArtisan.user.accessToken, body: {} }
      );
      assert.strictEqual(acceptRes.status, 200, 'Accept must succeed.');

      const readyBeforePrepareRes = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/orders/${acceptedNoPrepareOrderId}/items/${acceptedNoPrepareItemId}/ready-for-shipment`,
        { token: approvedArtisan.user.accessToken, body: {} }
      );
      assert.strictEqual(readyBeforePrepareRes.status, 409, 'Ready before preparing must be rejected.');
      assert.strictEqual(
        (readyBeforePrepareRes.json as any).error?.code,
        'INVALID_FULFILLMENT_TRANSITION'
      );

      const acceptedNoPrepareFulfillmentRes = await directClient.query<{ id: string }>(
        `SELECT f.id FROM public.order_item_fulfillments f JOIN public.order_items oi ON oi.id = f.order_item_id WHERE oi.id = $1`,
        [acceptedNoPrepareItemId]
      );
      const acceptedNoPrepareEventCountRes = await directClient.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM public.order_item_fulfillment_events WHERE fulfillment_id = $1`,
        [acceptedNoPrepareFulfillmentRes.rows[0].id]
      );
      assert.strictEqual(
        acceptedNoPrepareEventCountRes.rows[0].count,
        '1',
        'Accepted item must have exactly one event.'
      );

      pass('Invalid transitions and error mapping');
    }

    // Multi-artisan same-order isolation
    {
      const approvedStockBefore = await directClient.query<{ stock_quantity: number }>(
        `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
        [approvedProduct.variantId]
      );
      const otherStockBefore = await directClient.query<{ stock_quantity: number }>(
        `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
        [otherProduct.variantId]
      );

      const approvedList = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me/orders', {
        token: approvedArtisan.user.accessToken,
      });
      assert.strictEqual(approvedList.status, 200);
      assert.ok(
        (approvedList.json as any).items.some((item: any) => item.id === sharedOrderId),
        'Approved artisan must see the shared order.'
      );

      const otherList = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me/orders', {
        token: otherArtisan.user.accessToken,
      });
      assert.strictEqual(otherList.status, 200);
      assert.ok(
        (otherList.json as any).items.some((item: any) => item.id === sharedOrderId),
        'Other artisan must see the shared order.'
      );

      const approvedDetail = await apiRequest(
        baseUrl,
        'GET',
        `/api/v1/artisans/me/orders/${sharedOrderId}`,
        { token: approvedArtisan.user.accessToken }
      );
      assert.strictEqual(approvedDetail.status, 200);
      assert.strictEqual((approvedDetail.json as any).items.length, 1);
      assert.strictEqual((approvedDetail.json as any).items[0].id, sharedApprovedItemId);

      const otherDetail = await apiRequest(
        baseUrl,
        'GET',
        `/api/v1/artisans/me/orders/${sharedOrderId}`,
        { token: otherArtisan.user.accessToken }
      );
      assert.strictEqual(otherDetail.status, 200);
      assert.strictEqual((otherDetail.json as any).items.length, 1);
      assert.strictEqual((otherDetail.json as any).items[0].id, sharedOtherItemId);

      const crossByApproved = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/orders/${sharedOrderId}/items/${sharedOtherItemId}/accept`,
        { token: approvedArtisan.user.accessToken, body: {} }
      );
      assert.strictEqual(crossByApproved.status, 404, 'Approved artisan cannot transition the other item.');

      const crossByOther = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/orders/${sharedOrderId}/items/${sharedApprovedItemId}/accept`,
        { token: otherArtisan.user.accessToken, body: {} }
      );
      assert.strictEqual(crossByOther.status, 404, 'Other artisan cannot transition the approved item.');

      const approvedStockAfterCross = await directClient.query<{ stock_quantity: number }>(
        `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
        [approvedProduct.variantId]
      );
      const otherStockAfterCross = await directClient.query<{ stock_quantity: number }>(
        `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
        [otherProduct.variantId]
      );
      assert.strictEqual(
        approvedStockAfterCross.rows[0].stock_quantity,
        approvedStockBefore.rows[0].stock_quantity,
        'Cross-artisan attempts must not change stock.'
      );
      assert.strictEqual(
        otherStockAfterCross.rows[0].stock_quantity,
        otherStockBefore.rows[0].stock_quantity,
        'Cross-artisan attempts must not change stock.'
      );

      const rejectRes = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/orders/${sharedOrderId}/items/${sharedApprovedItemId}/reject`,
        {
          token: approvedArtisan.user.accessToken,
          body: { reason: 'Shared order rejection by approved artisan', idempotency_key: `shared-reject-${suffix}` },
        }
      );
      assert.strictEqual(rejectRes.status, 200, 'Approved artisan rejection must succeed.');
      assert.strictEqual((rejectRes.json as any).fulfillment_status, 'rejected');

      const approvedDetailAfter = await apiRequest(
        baseUrl,
        'GET',
        `/api/v1/artisans/me/orders/${sharedOrderId}`,
        { token: approvedArtisan.user.accessToken }
      );
      assert.strictEqual((approvedDetailAfter.json as any).items[0].fulfillment.fulfillment_status, 'rejected');

      const otherDetailAfter = await apiRequest(
        baseUrl,
        'GET',
        `/api/v1/artisans/me/orders/${sharedOrderId}`,
        { token: otherArtisan.user.accessToken }
      );
      assert.strictEqual((otherDetailAfter.json as any).items[0].fulfillment.fulfillment_status, 'pending');

      const approvedStockAfterReject = await directClient.query<{ stock_quantity: number }>(
        `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
        [approvedProduct.variantId]
      );
      const otherStockAfterReject = await directClient.query<{ stock_quantity: number }>(
        `SELECT stock_quantity FROM public.product_variants WHERE id = $1`,
        [otherProduct.variantId]
      );
      assert.strictEqual(
        approvedStockAfterReject.rows[0].stock_quantity,
        approvedStockBefore.rows[0].stock_quantity + 1,
        'Only approved artisan stock must be restored.'
      );
      assert.strictEqual(
        otherStockAfterReject.rows[0].stock_quantity,
        otherStockBefore.rows[0].stock_quantity,
        'Other artisan stock must remain unchanged.'
      );

      const approvedFulfillmentIdRes = await directClient.query<{ id: string }>(
        `SELECT f.id FROM public.order_item_fulfillments f JOIN public.order_items oi ON oi.id = f.order_item_id WHERE oi.id = $1`,
        [sharedApprovedItemId]
      );
      const otherFulfillmentIdRes = await directClient.query<{ id: string }>(
        `SELECT f.id FROM public.order_item_fulfillments f JOIN public.order_items oi ON oi.id = f.order_item_id WHERE oi.id = $1`,
        [sharedOtherItemId]
      );
      const approvedEventCount = await directClient.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM public.order_item_fulfillment_events WHERE fulfillment_id = $1`,
        [approvedFulfillmentIdRes.rows[0].id]
      );
      const otherEventCount = await directClient.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM public.order_item_fulfillment_events WHERE fulfillment_id = $1`,
        [otherFulfillmentIdRes.rows[0].id]
      );
      assert.strictEqual(approvedEventCount.rows[0].count, '1');
      assert.strictEqual(otherEventCount.rows[0].count, '0');

      const adminDetail = await apiRequest(
        baseUrl,
        'GET',
        `/api/v1/admin/orders/${sharedOrderId}`,
        { token: adminUser.accessToken }
      );
      assert.strictEqual(adminDetail.status, 200, 'Admin must inspect the shared order.');
      assert.strictEqual((adminDetail.json as any).data.items.length, 2, 'Admin must see both items.');
      const adminItemIds = (adminDetail.json as any).data.items.map((item: any) => item.id).sort();
      assert.deepStrictEqual(adminItemIds, [sharedApprovedItemId, sharedOtherItemId].sort());

      pass('Multi-artisan same-order isolation');
    }

    // Notification integration checks
    {
      const eligibleNotifs = await getOrderItemNotifications(eligibleItemId);
      assert.strictEqual(
        eligibleNotifs.length,
        3,
        'three genuine transitions must create three notifications'
      );
      assert.deepStrictEqual(
        eligibleNotifs.map((n) => n.notification_type),
        ['fulfillment_accepted', 'fulfillment_preparing', 'fulfillment_ready_for_shipment']
      );
      assert.deepStrictEqual(
        eligibleNotifs.map((n) => n.metadata.status),
        ['accepted', 'preparing', 'ready_for_shipment']
      );
      for (const n of eligibleNotifs) {
        assert.strictEqual(n.recipient_user_id, nonArtisanUser.id);
        assert.strictEqual(n.related_entity_type, 'order_item');
        assert.strictEqual(n.related_entity_id, eligibleItemId);
        assert.strictEqual(n.metadata.order_item_id, eligibleItemId);
        assert.strictEqual(n.metadata.order_id, eligibleOrderId);
        assert.deepStrictEqual(
          Object.keys(n.metadata).sort(),
          ['fulfillment_id', 'order_id', 'order_item_id', 'status']
        );
        const serialized = JSON.stringify(n);
        assert.ok(!serialized.includes(nonArtisanUser.email));
        assert.ok(!serialized.includes('+251900000000'));
        assert.ok(!serialized.includes('Secret Street'));
      }

      // Repeated same-status request without idempotency key must not duplicate.
      const repeatReady = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/orders/${eligibleOrderId}/items/${eligibleItemId}/ready-for-shipment`,
        { token: approvedArtisan.user.accessToken, body: {} }
      );
      assert.strictEqual(repeatReady.status, 200);
      assert.strictEqual((repeatReady.json as any).fulfillment_status, 'ready_for_shipment');
      assert.strictEqual((await getOrderItemNotifications(eligibleItemId)).length, 3);

      // Idempotent replay must not duplicate.
      const replayReady = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/orders/${eligibleOrderId}/items/${eligibleItemId}/ready-for-shipment`,
        {
          token: approvedArtisan.user.accessToken,
          body: { idempotency_key: `ready-${suffix}` },
        }
      );
      assert.strictEqual(replayReady.status, 200);
      assert.strictEqual((replayReady.json as any).outcome, 'transitioned');
      assert.strictEqual((await getOrderItemNotifications(eligibleItemId)).length, 3);

      const secondNotifs = await getOrderItemNotifications(secondItemId);
      assert.strictEqual(secondNotifs.length, 1);
      assert.strictEqual(secondNotifs[0].notification_type, 'fulfillment_rejected');
      assert.strictEqual(secondNotifs[0].metadata.status, 'rejected');
      assert.strictEqual(secondNotifs[0].recipient_user_id, nonArtisanUser.id);

      const stockNotifs = await getOrderItemNotifications(stockItemId);
      assert.strictEqual(stockNotifs.length, 1, 'rejected replay must not duplicate notification');
      assert.strictEqual(stockNotifs[0].notification_type, 'fulfillment_rejected');

      // Multiple items in one order are independent; cross-artisan attempts created none.
      const sharedApprovedNotifsBefore = await getOrderItemNotifications(sharedApprovedItemId);
      assert.strictEqual(sharedApprovedNotifsBefore.length, 1);
      assert.strictEqual(sharedApprovedNotifsBefore[0].notification_type, 'fulfillment_rejected');
      assert.strictEqual(sharedApprovedNotifsBefore[0].metadata.order_item_id, sharedApprovedItemId);
      assert.strictEqual((await getOrderItemNotifications(sharedOtherItemId)).length, 0);

      const sharedOtherAccept = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/orders/${sharedOrderId}/items/${sharedOtherItemId}/accept`,
        { token: otherArtisan.user.accessToken, body: {} }
      );
      assert.strictEqual(sharedOtherAccept.status, 200);
      const sharedOtherNotifs = await getOrderItemNotifications(sharedOtherItemId);
      assert.strictEqual(sharedOtherNotifs.length, 1);
      assert.strictEqual(sharedOtherNotifs[0].notification_type, 'fulfillment_accepted');
      assert.strictEqual(sharedOtherNotifs[0].metadata.order_item_id, sharedOtherItemId);
      assert.strictEqual((await getOrderItemNotifications(sharedApprovedItemId)).length, 1);

      const acceptedNoPrepareNotifs = await getOrderItemNotifications(acceptedNoPrepareItemId);
      assert.strictEqual(acceptedNoPrepareNotifs.length, 1);
      assert.strictEqual(acceptedNoPrepareNotifs[0].notification_type, 'fulfillment_accepted');
      for (const itemId of [invalidPendingItemId, crossItemId, authActionItemId]) {
        assert.strictEqual((await getOrderItemNotifications(itemId)).length, 0);
      }
      for (const orderId of [
        unpaidOrderId,
        unverifiedOrderId,
        failedPaymentOrderId,
        cancelledOrderId,
      ]) {
        const itemRes = await directClient.query<{ id: string }>(
          `SELECT id FROM public.order_items WHERE order_id = $1`,
          [orderId]
        );
        assert.strictEqual((await getOrderItemNotifications(itemRes.rows[0].id)).length, 0);
      }

      // Other customers and artisans cannot access these notifications.
      const otherCustomer = await createAndSignInSupabaseUser(
        `phase3-af-othercust-${suffix}@example.com`,
        `Other Customer ${suffix}`
      );
      createdUserIds.push(otherCustomer.id);
      for (const token of [
        otherCustomer.accessToken,
        approvedArtisan.user.accessToken,
        otherArtisan.user.accessToken,
      ]) {
        const res = await apiRequest(baseUrl, 'GET', '/api/v1/notifications', { token });
        assert.strictEqual(res.status, 200);
        const items = res.json.data.notifications as Array<Record<string, any>>;
        assert.ok(!items.some((n) => n.related_entity_id === eligibleItemId));
        assert.ok(!items.some((n) => n.related_entity_id === sharedOtherItemId));
      }
      const customerNotifsRes = await apiRequest(baseUrl, 'GET', '/api/v1/notifications', {
        token: nonArtisanUser.accessToken,
      });
      assert.strictEqual(customerNotifsRes.status, 200);
      assert.ok(
        (customerNotifsRes.json.data.notifications as Array<Record<string, any>>).some(
          (n) => n.related_entity_id === eligibleItemId
        )
      );

      // Admin cancellation creates fulfillment_cancelled for the cancelled item once.
      const cancelNotifyOrderId = await createOrder({
        artisanProfileId: approvedArtisan.profileId,
        productId: approvedProduct.productId,
        variantId: approvedProduct.variantId,
        orderStatus: 'confirmed',
        paid: true,
        verified: true,
        productName: 'cancelnotify',
      });
      const cancelNotifyItemRes = await directClient.query<{ id: string }>(
        `SELECT id FROM public.order_items WHERE order_id = $1`,
        [cancelNotifyOrderId]
      );
      const cancelNotifyItemId = cancelNotifyItemRes.rows[0].id;
      const cancelFulfillRes = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/admin/orders/${cancelNotifyOrderId}/cancel`,
        { token: adminUser.accessToken, body: { reason: 'Cancel fulfillment notification test' } }
      );
      assert.strictEqual(cancelFulfillRes.status, 200);
      assert.strictEqual(cancelFulfillRes.json.data.order.order_status, 'cancelled');
      const cancelledFulfillNotifs = (
        await getOrderItemNotifications(cancelNotifyItemId)
      ).filter((n) => n.notification_type === 'fulfillment_cancelled');
      assert.strictEqual(
        cancelledFulfillNotifs.length,
        1,
        'cancellation must create one fulfillment_cancelled notification'
      );
      assert.strictEqual(cancelledFulfillNotifs[0].recipient_user_id, nonArtisanUser.id);
      assert.strictEqual(cancelledFulfillNotifs[0].metadata.status, 'cancelled');
      assert.strictEqual(cancelledFulfillNotifs[0].metadata.order_item_id, cancelNotifyItemId);
      assert.strictEqual(cancelledFulfillNotifs[0].metadata.order_id, cancelNotifyOrderId);
      assert.ok(!JSON.stringify(cancelledFulfillNotifs[0]).includes('Secret Street'));
      const dupCancelFulfill = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/admin/orders/${cancelNotifyOrderId}/cancel`,
        { token: adminUser.accessToken, body: { reason: 'Duplicate cancel fulfillment test' } }
      );
      assert.strictEqual(dupCancelFulfill.status, 409);
      assert.strictEqual(
        (await getOrderItemNotifications(cancelNotifyItemId)).filter(
          (n) => n.notification_type === 'fulfillment_cancelled'
        ).length,
        1
      );

      // Notification insertion failure must not roll back the fulfillment transition.
      const notifyFailOrderId = await createOrder({
        artisanProfileId: approvedArtisan.profileId,
        productId: approvedProduct.productId,
        variantId: approvedProduct.variantId,
        orderStatus: 'confirmed',
        paid: true,
        verified: true,
        productName: 'notifyfail',
      });
      const notifyFailItemRes = await directClient.query<{ id: string }>(
        `SELECT id FROM public.order_items WHERE order_id = $1`,
        [notifyFailOrderId]
      );
      const notifyFailItemId = notifyFailItemRes.rows[0].id;
      const failTriggerName = `trg_test_fail_fulfill_notify_${suffix}`;
      const failFunctionName = `raise_test_fail_fulfill_notify_${suffix}`;
      await directClient.query(
        `CREATE OR REPLACE FUNCTION public.${failFunctionName}()
         RETURNS trigger
         LANGUAGE plpgsql
         AS $fn$
         BEGIN
           IF NEW.recipient_user_id = '${nonArtisanUser.id}'::uuid THEN
             RAISE EXCEPTION 'Injected fulfillment notification failure';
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
      const capturedFailLogs: string[] = [];
      const origConsoleError = console.error;
      console.error = (...args: unknown[]) => {
        capturedFailLogs.push(
          args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')
        );
      };
      let notifyFailRes: { status: number; json: Record<string, any> } | undefined;
      try {
        notifyFailRes = await apiRequest(
          baseUrl,
          'POST',
          `/api/v1/artisans/me/orders/${notifyFailOrderId}/items/${notifyFailItemId}/accept`,
          {
            token: approvedArtisan.user.accessToken,
            body: { idempotency_key: `notifyfail-${suffix}` },
          }
        );
      } finally {
        console.error = origConsoleError;
        await directClient
          .query(`DROP TRIGGER IF EXISTS ${failTriggerName} ON public.notifications`)
          .catch(() => {});
        await directClient
          .query(`DROP FUNCTION IF EXISTS public.${failFunctionName}()`)
          .catch(() => {});
      }
      assert.ok(notifyFailRes);
      assert.strictEqual(notifyFailRes!.status, 200);
      assert.strictEqual(notifyFailRes!.json.fulfillment_status, 'accepted');
      const notifyFailFulfillRes = await directClient.query<{
        id: string;
        fulfillment_status: string;
      }>(
        `SELECT f.id, f.fulfillment_status
         FROM public.order_item_fulfillments f
         WHERE f.order_item_id = $1`,
        [notifyFailItemId]
      );
      assert.strictEqual(notifyFailFulfillRes.rows[0].fulfillment_status, 'accepted');
      const notifyFailEventCount = await directClient.query<{ c: string }>(
        `SELECT COUNT(*)::text AS c
         FROM public.order_item_fulfillment_events
         WHERE fulfillment_id = $1`,
        [notifyFailFulfillRes.rows[0].id]
      );
      assert.strictEqual(Number(notifyFailEventCount.rows[0].c), 1);
      assert.strictEqual((await getOrderItemNotifications(notifyFailItemId)).length, 0);
      const failLogsText = capturedFailLogs.join('\n');
      assert.ok(failLogsText.includes('Fulfillment notification failed (best-effort)'));
      assert.ok(failLogsText.includes(notifyFailItemId));
      assert.ok(failLogsText.includes('notify_fulfillment_transition'));
      assert.ok(failLogsText.includes('P0001'));
      assert.ok(!failLogsText.includes(nonArtisanUser.email));
      assert.ok(!failLogsText.includes('Secret Street'));

      pass('Fulfillment notification integration, security, and savepoint checks passed');
    }

    pass('All artisan fulfillment API assertions passed');
  } finally {
    const cleanupErrors: string[] = [];
    const trackedOrderIds = [...createdOrderIds];
    const trackedUserIds = [...createdUserIds];
    const trackedCategoryIds = [...createdCategoryIds];
    let triggerWasDisabled = false;
    let cleanupClient: ReturnType<typeof createDirectClient> | null = null;

    console.log(`[CLEANUP] tracked orders: ${trackedOrderIds.length}`);
    console.log(`[CLEANUP] tracked users: ${trackedUserIds.length}`);
    console.log(`[CLEANUP] tracked categories: ${trackedCategoryIds.length}`);

    try {
      await directClient.end();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      cleanupErrors.push(`close test-body direct client: ${message}`);
      console.error(`[CLEANUP ERROR] close test-body direct client: ${message}`);
    }

    try {
      cleanupClient = createDirectClient();
      await cleanupClient.connect();
      await cleanupClient.query('BEGIN');
      await cleanupClient.query(
        `DROP TRIGGER IF EXISTS trg_test_fail_fulfill_notify_${suffix} ON public.notifications`
      );
      await cleanupClient.query(
        `DROP FUNCTION IF EXISTS public.raise_test_fail_fulfill_notify_${suffix}()`
      );
      if (trackedUserIds.length > 0) {
        await cleanupClient.query(
          `DELETE FROM public.notifications WHERE recipient_user_id = ANY($1::uuid[])`,
          [trackedUserIds]
        );
      }

      if (trackedOrderIds.length > 0) {
        await cleanupClient.query(
          'ALTER TABLE public.order_item_fulfillment_events DISABLE TRIGGER trg_prevent_order_item_fulfillment_events_mutation'
        );
        await cleanupClient.query(
          'ALTER TABLE public.order_status_history DISABLE TRIGGER trg_prevent_order_status_history_mutation'
        );
        triggerWasDisabled = true;
      }

      let trackedEventIds: string[] = [];
      if (trackedOrderIds.length > 0) {
        const evRes = await cleanupClient.query<{ id: string }>(
          `SELECT id FROM public.order_item_fulfillment_events WHERE order_id = ANY($1::uuid[])`,
          [trackedOrderIds]
        );
        trackedEventIds = evRes.rows.map((r) => r.id);
        console.log(`[CLEANUP] tracked fulfillment events: ${trackedEventIds.length}`);
      }

      if (trackedEventIds.length > 0) {
        await cleanupClient.query(
          `DELETE FROM public.order_item_fulfillment_events WHERE id = ANY($1::uuid[])`,
          [trackedEventIds]
        );
      }

      if (trackedOrderIds.length > 0) {
        await cleanupClient.query(
          `DELETE FROM public.order_item_fulfillments WHERE order_item_id IN (SELECT id FROM public.order_items WHERE order_id = ANY($1::uuid[]))`,
          [trackedOrderIds]
        );
        await cleanupClient.query(
          `DELETE FROM public.delivery_tracking_events WHERE delivery_id IN (SELECT id FROM public.deliveries WHERE order_id = ANY($1::uuid[]))`,
          [trackedOrderIds]
        );
        await cleanupClient.query(
          `DELETE FROM public.deliveries WHERE order_id = ANY($1::uuid[])`,
          [trackedOrderIds]
        );
        await cleanupClient.query(
          `DELETE FROM public.payments WHERE order_id = ANY($1::uuid[])`,
          [trackedOrderIds]
        );
        await cleanupClient.query(
          `DELETE FROM public.order_addresses WHERE order_id = ANY($1::uuid[])`,
          [trackedOrderIds]
        );
        await cleanupClient.query(
          `DELETE FROM public.order_items WHERE order_id = ANY($1::uuid[])`,
          [trackedOrderIds]
        );
        await cleanupClient.query(
          `DELETE FROM public.order_status_history WHERE order_id = ANY($1::uuid[])`,
          [trackedOrderIds]
        );
        await cleanupClient.query(
          `DELETE FROM public.orders WHERE id = ANY($1::uuid[])`,
          [trackedOrderIds]
        );
      }

      for (const userId of trackedUserIds) {
        await cleanupClient.query('DELETE FROM public.addresses WHERE user_id = $1', [userId]);
        await cleanupClient.query(
          `DELETE FROM public.product_images WHERE product_id IN (SELECT id FROM public.products WHERE artisan_profile_id IN (SELECT id FROM public.artisan_profiles WHERE user_id = $1))`,
          [userId]
        );
        await cleanupClient.query(
          `DELETE FROM public.variant_option_values WHERE variant_id IN (SELECT pv.id FROM public.product_variants pv JOIN public.products p ON p.id = pv.product_id WHERE p.artisan_profile_id IN (SELECT id FROM public.artisan_profiles WHERE user_id = $1))`,
          [userId]
        );
        await cleanupClient.query(
          `DELETE FROM public.product_option_values WHERE option_id IN (SELECT po.id FROM public.product_options po JOIN public.products p ON p.id = po.product_id WHERE p.artisan_profile_id IN (SELECT id FROM public.artisan_profiles WHERE user_id = $1))`,
          [userId]
        );
        await cleanupClient.query(
          `DELETE FROM public.product_options WHERE product_id IN (SELECT id FROM public.products WHERE artisan_profile_id IN (SELECT id FROM public.artisan_profiles WHERE user_id = $1))`,
          [userId]
        );
        await cleanupClient.query(
          `DELETE FROM public.product_variants WHERE product_id IN (SELECT id FROM public.products WHERE artisan_profile_id IN (SELECT id FROM public.artisan_profiles WHERE user_id = $1))`,
          [userId]
        );
        await cleanupClient.query(
          `DELETE FROM public.products WHERE artisan_profile_id IN (SELECT id FROM public.artisan_profiles WHERE user_id = $1)`,
          [userId]
        );
        await cleanupClient.query('DELETE FROM public.artisan_profiles WHERE user_id = $1', [userId]);
        await cleanupClient.query('DELETE FROM public.users WHERE id = $1', [userId]);
      }

      if (trackedCategoryIds.length > 0) {
        await cleanupClient.query(
          `DELETE FROM public.categories WHERE id = ANY($1::uuid[])`,
          [trackedCategoryIds]
        );
      }

      if (triggerWasDisabled) {
        await cleanupClient.query(
          'ALTER TABLE public.order_item_fulfillment_events ENABLE TRIGGER trg_prevent_order_item_fulfillment_events_mutation'
        );
        await cleanupClient.query(
          'ALTER TABLE public.order_status_history ENABLE TRIGGER trg_prevent_order_status_history_mutation'
        );
      }

      const trigRes = await cleanupClient.query<{ tgname: string; tgenabled: string }>(
        `SELECT tgname, tgenabled FROM pg_trigger
         WHERE tgname IN ('trg_prevent_order_item_fulfillment_events_mutation', 'trg_prevent_order_status_history_mutation')
         ORDER BY tgname`
      );
      const expectedTriggers = [
        'trg_prevent_order_item_fulfillment_events_mutation',
        'trg_prevent_order_status_history_mutation',
      ];
      const foundTriggers = trigRes.rows.map((r) => `${r.tgname}:${r.tgenabled}`);
      if (
        expectedTriggers.some(
          (name) => !trigRes.rows.some((r) => r.tgname === name && r.tgenabled === 'O')
        )
      ) {
        throw new Error(
          `Trigger verification failed before commit (found=${foundTriggers.join(',') || 'missing'}).`
        );
      }

      await cleanupClient.query('COMMIT');
    } catch (err) {
      if (cleanupClient) {
        try {
          await cleanupClient.query('ROLLBACK');
        } catch (rbErr) {
          const rbMessage = rbErr instanceof Error ? rbErr.message : String(rbErr);
          cleanupErrors.push(`rollback: ${rbMessage}`);
          console.error(`[CLEANUP ERROR] rollback: ${rbMessage}`);
        }
      }
      const message = err instanceof Error ? err.message : String(err);
      cleanupErrors.push(`transaction: ${message}`);
      console.error(`[CLEANUP ERROR] transaction: ${message}`);
      console.error(`[CLEANUP] tracked order ids: ${trackedOrderIds.join(',')}`);
      console.error(`[CLEANUP] tracked user ids: ${trackedUserIds.join(',')}`);
      console.error(`[CLEANUP] tracked category ids: ${trackedCategoryIds.join(',')}`);
    } finally {
      if (cleanupClient) {
        try {
          await cleanupClient.end();
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          cleanupErrors.push(`release cleanup connection: ${message}`);
          console.error(`[CLEANUP ERROR] release cleanup connection: ${message}`);
        }
      }
    }

    for (const userId of trackedUserIds) {
      try {
        await deleteSupabaseUser(userId);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        cleanupErrors.push(`delete auth user ${userId}: ${message}`);
        console.error(`[CLEANUP ERROR] delete auth user ${userId}: ${message}`);
      }
    }

    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    if (closePool) {
      try {
        await pool.end();
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        cleanupErrors.push(`close pool: ${message}`);
        console.error(`[CLEANUP ERROR] close pool: ${message}`);
      }
    }

    if (cleanupErrors.length > 0) {
      throw new Error('Artisan fulfillment test cleanup failed: ' + cleanupErrors.join('; '));
    }
  }
}


if (require.main === module) {
  runPhase3ArtisanFulfillmentTests(true).catch((err) => {
    console.error('Artisan fulfillment API test failed:', err);
    process.exit(1);
  });
}