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

export async function runPhase3CustomerCartTests(closePool = false): Promise<void> {
  const suffix = crypto.randomBytes(4).toString('hex');
  const createdUserIds: string[] = [];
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

    // Seed active + inactive categories
    const activeCatRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.categories (name, slug, is_active, display_order)
       VALUES ($1, $2, TRUE, 995)
       RETURNING id`,
      [`Cart Active Cat ${suffix}`, `cart-active-cat-${suffix}`]
    );
    const activeCatId = activeCatRes.rows[0].id;
    createdCategoryIds.push(activeCatId);

    const inactiveCatRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.categories (name, slug, is_active, display_order)
       VALUES ($1, $2, FALSE, 996)
       RETURNING id`,
      [`Cart Inactive Cat ${suffix}`, `cart-inactive-cat-${suffix}`]
    );
    const inactiveCatId = inactiveCatRes.rows[0].id;
    createdCategoryIds.push(inactiveCatId);

    // Seed users: customerA, customerB, suspendedCustomer, artisanUser, adminUser
    const customerA = await createAndSignInSupabaseUser(
      `phase3-cart-custa-${suffix}@example.com`,
      `Cart Customer A ${suffix}`
    );
    createdUserIds.push(customerA.id);

    const customerB = await createAndSignInSupabaseUser(
      `phase3-cart-custb-${suffix}@example.com`,
      `Cart Customer B ${suffix}`
    );
    createdUserIds.push(customerB.id);

    const suspendedCustomer = await createAndSignInSupabaseUser(
      `phase3-cart-susp-${suffix}@example.com`,
      `Cart Suspended ${suffix}`
    );
    createdUserIds.push(suspendedCustomer.id);
    await directClient.query(
      `UPDATE public.users SET account_status = 'suspended' WHERE id = $1`,
      [suspendedCustomer.id]
    );

    const adminUser = await createAndSignInSupabaseUser(
      `phase3-cart-admin-${suffix}@example.com`,
      `Cart Admin ${suffix}`
    );
    createdUserIds.push(adminUser.id);
    await directClient.query(`UPDATE public.users SET role = 'admin' WHERE id = $1`, [
      adminUser.id,
    ]);

    const artisanUser = await createAndSignInSupabaseUser(
      `phase3-cart-artisan-${suffix}@example.com`,
      `Cart Artisan ${suffix}`
    );
    createdUserIds.push(artisanUser.id);
    await directClient.query(`UPDATE public.users SET role = 'artisan' WHERE id = $1`, [
      artisanUser.id,
    ]);

    const artisanProfileRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.artisan_profiles (
         user_id, business_name, slug, craft_specialty, region, city,
         verification_status, is_accepting_orders, verified_at
       )
       VALUES ($1, $2, $3, 'Weaving', 'Addis Ababa', 'Bole', 'approved', TRUE, timezone('utc', now()))
       RETURNING id`,
      [artisanUser.id, `Cart Loom ${suffix}`, `cart-loom-${suffix}`]
    );
    const artisanProfileId = artisanProfileRes.rows[0].id;

    // Seed published product + image + options + variants
    const prodRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.products (
         artisan_profile_id, category_id, name, slug, description,
         base_price_etb, origin_region, status, published_at
       )
       VALUES ($1, $2, $3, $4, 'Handwoven cotton scarf', 1500.00, 'Addis Ababa', 'published', timezone('utc', now()))
       RETURNING id`,
      [artisanProfileId, activeCatId, `Cart Scarf ${suffix}`, `cart-scarf-${suffix}`]
    );
    const publishedProductId = prodRes.rows[0].id;

    await directClient.query(
      `INSERT INTO public.product_images (
         product_id, storage_bucket, storage_path, alt_text, display_order, is_primary
       )
       VALUES ($1, 'product-images', $2, 'Primary scarf image', 0, TRUE)`,
      [publishedProductId, `test/${publishedProductId}/primary.jpg`]
    );

    const optRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.product_options (product_id, name, is_required, display_order)
       VALUES ($1, 'Color', TRUE, 0) RETURNING id`,
      [publishedProductId]
    );
    const colorOptionId = optRes.rows[0].id;

    const valGoldRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.product_option_values (option_id, value, display_order)
       VALUES ($1, 'Gold & Ivory', 0) RETURNING id`,
      [colorOptionId]
    );
    const goldValId = valGoldRes.rows[0].id;

    // Configure default variant (stock = 5, price = 1500) + option link
    const defaultVariantRes = await directClient.query<{ id: string }>(
      `UPDATE public.product_variants
       SET price_etb = 1500.00, stock_quantity = 5, is_available = TRUE
       WHERE product_id = $1 AND is_default = TRUE
       RETURNING id`,
      [publishedProductId]
    );
    const validVariantId = defaultVariantRes.rows[0].id;

    await directClient.query(
      `INSERT INTO public.variant_option_values (variant_id, option_id, option_value_id)
       VALUES ($1, $2, $3)`,
      [validVariantId, colorOptionId, goldValId]
    );

    // Secondary unavailable variant and zero-stock variant
    const unavailVariantRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.product_variants (
         product_id, title, price_etb, stock_quantity, is_default, is_available, combination_key
       )
       VALUES ($1, 'Disabled Variant', 1600.00, 10, FALSE, FALSE, 'disabled')
       RETURNING id`,
      [publishedProductId]
    );
    const unavailableVariantId = unavailVariantRes.rows[0].id;

    const zeroStockVariantRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.product_variants (
         product_id, title, price_etb, stock_quantity, is_default, is_available, combination_key
       )
       VALUES ($1, 'Sold Out Variant', 1650.00, 0, FALSE, TRUE, 'soldout')
       RETURNING id`,
      [publishedProductId]
    );
    const zeroStockVariantId = zeroStockVariantRes.rows[0].id;

    // Draft product + inactive category product (must be inaccessible 404)
    const draftProdRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.products (
         artisan_profile_id, category_id, name, slug, description,
         base_price_etb, origin_region, status
       )
       VALUES ($1, $2, $3, $4, 'Draft item', 900.00, 'Addis Ababa', 'draft')
       RETURNING id`,
      [artisanProfileId, activeCatId, `Draft Scarf ${suffix}`, `draft-scarf-${suffix}`]
    );
    const draftVarRes = await directClient.query<{ id: string }>(
      `UPDATE public.product_variants SET stock_quantity = 10 WHERE product_id = $1 AND is_default = TRUE RETURNING id`,
      [draftProdRes.rows[0].id]
    );
    const draftVariantId = draftVarRes.rows[0].id;

    const inactiveCatProdRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.products (
         artisan_profile_id, category_id, name, slug, description,
         base_price_etb, origin_region, status, published_at
       )
       VALUES ($1, $2, $3, $4, 'Inactive cat item', 900.00, 'Addis Ababa', 'published', timezone('utc', now()))
       RETURNING id`,
      [
        artisanProfileId,
        inactiveCatId,
        `Inactive Cat Scarf ${suffix}`,
        `inactive-cat-scarf-${suffix}`,
      ]
    );
    const inactiveCatVarRes = await directClient.query<{ id: string }>(
      `UPDATE public.product_variants SET stock_quantity = 10 WHERE product_id = $1 AND is_default = TRUE RETURNING id`,
      [inactiveCatProdRes.rows[0].id]
    );
    const inactiveCatVariantId = inactiveCatVarRes.rows[0].id;

    // Second published product for multi-item + concurrency + post-add unavailability tests
    const prod2Res = await directClient.query<{ id: string }>(
      `INSERT INTO public.products (
         artisan_profile_id, category_id, name, slug, description,
         base_price_etb, origin_region, status, published_at
       )
       VALUES ($1, $2, $3, $4, 'Second item', 800.00, 'Gondar', 'published', timezone('utc', now()))
       RETURNING id`,
      [artisanProfileId, activeCatId, `Cart Pottery ${suffix}`, `cart-pottery-${suffix}`]
    );
    const product2Id = prod2Res.rows[0].id;
    const var2Res = await directClient.query<{ id: string }>(
      `UPDATE public.product_variants
       SET price_etb = 800.00, stock_quantity = 4, is_available = TRUE
       WHERE product_id = $1 AND is_default = TRUE
       RETURNING id`,
      [product2Id]
    );
    const variant2Id = var2Res.rows[0].id;

    // =========================================================
    // 1. Auth, Role, and Suspended Account Restrictions
    // =========================================================
    for (const [method, path] of [
      ['GET', '/api/v1/cart'],
      ['POST', '/api/v1/cart/items'],
      ['PATCH', `/api/v1/cart/items/${crypto.randomUUID()}`],
      ['DELETE', `/api/v1/cart/items/${crypto.randomUUID()}`],
      ['DELETE', '/api/v1/cart'],
    ] as const) {
      const unauth = await apiRequest(baseUrl, method, path);
      assert.strictEqual(unauth.status, 401, `Expected 401 for ${method} ${path}`);

      const asArtisan = await apiRequest(baseUrl, method, path, {
        token: artisanUser.accessToken,
      });
      assert.strictEqual(asArtisan.status, 403, `Expected 403 for artisan ${method} ${path}`);

      const asAdmin = await apiRequest(baseUrl, method, path, {
        token: adminUser.accessToken,
      });
      assert.strictEqual(asAdmin.status, 403, `Expected 403 for admin ${method} ${path}`);

      const asSuspended = await apiRequest(baseUrl, method, path, {
        token: suspendedCustomer.accessToken,
      });
      assert.strictEqual(
        asSuspended.status,
        403,
        `Expected 403 for suspended customer ${method} ${path}`
      );
    }
    pass('Auth, non-customer roles, and suspended customer rejected across all 5 endpoints');

    // =========================================================
    // 2. Empty Cart & Idempotent Clear
    // =========================================================
    const emptyGet = await apiRequest(baseUrl, 'GET', '/api/v1/cart', {
      token: customerA.accessToken,
    });
    assert.strictEqual(emptyGet.status, 200);
    assert.deepStrictEqual(emptyGet.json.data.cart, {
      id: null,
      status: 'active',
      currency: 'ETB',
      items: [],
      total_quantity: 0,
      available_item_count: 0,
      unavailable_item_count: 0,
      subtotal_etb: 0,
      has_unavailable_items: false,
    });

    const emptyClear = await apiRequest(baseUrl, 'DELETE', '/api/v1/cart', {
      token: customerA.accessToken,
    });
    assert.strictEqual(emptyClear.status, 200);
    assert.strictEqual(emptyClear.json.data.cleared, true);
    pass('Empty cart GET and idempotent DELETE /api/v1/cart work cleanly');

    // =========================================================
    // 3. Validation & Strict Field Rejection
    // =========================================================
    for (const badBody of [
      {},
      { product_variant_id: 'not-a-uuid', quantity: 1 },
      { product_variant_id: validVariantId, quantity: 0 },
      { product_variant_id: validVariantId, quantity: -2 },
      { product_variant_id: validVariantId, quantity: 1.5 },
      { product_variant_id: validVariantId, quantity: 101 },
      { product_variant_id: validVariantId, quantity: '2' },
      { product_variant_id: validVariantId, quantity: 1, price_etb: 1 },
      { product_variant_id: validVariantId, quantity: 1, customer_id: customerB.id },
      { product_variant_id: validVariantId, quantity: 1, cart_id: crypto.randomUUID() },
    ]) {
      const badAdd = await apiRequest(baseUrl, 'POST', '/api/v1/cart/items', {
        token: customerA.accessToken,
        body: badBody,
      });
      assert.strictEqual(badAdd.status, 400, `Expected 400 for ${JSON.stringify(badBody)}`);
    }

    const badPatchUuid = await apiRequest(baseUrl, 'PATCH', '/api/v1/cart/items/bad-uuid', {
      token: customerA.accessToken,
      body: { quantity: 2 },
    });
    assert.strictEqual(badPatchUuid.status, 400);

    const badDeleteUuid = await apiRequest(baseUrl, 'DELETE', '/api/v1/cart/items/bad-uuid', {
      token: customerA.accessToken,
    });
    assert.strictEqual(badDeleteUuid.status, 400);
    pass('Invalid UUIDs, quantities, and client-supplied prices/IDs rejected with 400');

    // =========================================================
    // 4. Ineligible / Unavailable / Stock Errors
    // =========================================================
    for (const missingVariantId of [
      crypto.randomUUID(),
      draftVariantId,
      inactiveCatVariantId,
    ]) {
      const res = await apiRequest(baseUrl, 'POST', '/api/v1/cart/items', {
        token: customerA.accessToken,
        body: { product_variant_id: missingVariantId, quantity: 1 },
      });
      assert.strictEqual(res.status, 404, `Expected 404 for ${missingVariantId}: ${JSON.stringify(res.json)}`);
    }

    const unavailRes = await apiRequest(baseUrl, 'POST', '/api/v1/cart/items', {
      token: customerA.accessToken,
      body: { product_variant_id: unavailableVariantId, quantity: 1 },
    });
    assert.strictEqual(unavailRes.status, 409, `Expected 409 for unavailRes: ${JSON.stringify(unavailRes.json)}`);
    assert.strictEqual(unavailRes.json.error.code, 'VARIANT_UNAVAILABLE');

    const zeroStockRes = await apiRequest(baseUrl, 'POST', '/api/v1/cart/items', {
      token: customerA.accessToken,
      body: { product_variant_id: zeroStockVariantId, quantity: 1 },
    });
    assert.strictEqual(zeroStockRes.status, 409, `Expected 409 for zeroStockRes: ${JSON.stringify(zeroStockRes.json)}`);
    assert.strictEqual(zeroStockRes.json.error.code, 'INSUFFICIENT_STOCK');

    const overStockRes = await apiRequest(baseUrl, 'POST', '/api/v1/cart/items', {
      token: customerA.accessToken,
      body: { product_variant_id: validVariantId, quantity: 6 },
    });
    assert.strictEqual(overStockRes.status, 409, `Expected 409 for overStockRes: ${JSON.stringify(overStockRes.json)}`);
    assert.strictEqual(overStockRes.json.error.code, 'INSUFFICIENT_STOCK');

    // Paused artisan orders rejected on POST
    await directClient.query(
      `UPDATE public.artisan_profiles SET is_accepting_orders = FALSE WHERE id = $1`,
      [artisanProfileId]
    );
    const pausedRes = await apiRequest(baseUrl, 'POST', '/api/v1/cart/items', {
      token: customerA.accessToken,
      body: { product_variant_id: validVariantId, quantity: 1 },
    });
    assert.strictEqual(pausedRes.status, 409, `Expected 409 for pausedRes: ${JSON.stringify(pausedRes.json)}`);
    assert.strictEqual(pausedRes.json.error.code, 'ARTISAN_NOT_ACCEPTING_ORDERS');
    await directClient.query(
      `UPDATE public.artisan_profiles SET is_accepting_orders = TRUE WHERE id = $1`,
      [artisanProfileId]
    );
    pass('Ineligible (404), paused artisan, unavailable variant, zero stock, and over-stock (409) enforced');

    // =========================================================
    // 5. Add Valid Variant, Add Same Variant Twice, Update Quantity
    // =========================================================
    const add1 = await apiRequest(baseUrl, 'POST', '/api/v1/cart/items', {
      token: customerA.accessToken,
      body: { product_variant_id: validVariantId, quantity: 2 },
    });
    assert.strictEqual(add1.status, 201, JSON.stringify(add1.json));
    const cartItem1Id = add1.json.data.item_id as string;
    assert.strictEqual(add1.json.data.cart.total_quantity, 2);
    assert.strictEqual(add1.json.data.cart.subtotal_etb, 3000);
    assert.strictEqual(add1.json.data.cart.items.length, 1);
    assert.strictEqual(add1.json.data.cart.items[0].unit_price_etb, 1500);
    assert.strictEqual(add1.json.data.cart.items[0].line_total_etb, 3000);
    assert.ok(add1.json.data.cart.items[0].primary_image_url.includes('primary.jpg'));
    assert.deepStrictEqual(add1.json.data.cart.items[0].selected_options, [
      { option_name: 'Color', value: 'Gold & Ivory' },
    ]);

    // Add same variant again -> increments atomically to 3 without duplicate rows
    const add2 = await apiRequest(baseUrl, 'POST', '/api/v1/cart/items', {
      token: customerA.accessToken,
      body: { product_variant_id: validVariantId, quantity: 1 },
    });
    assert.strictEqual(add2.status, 201);
    assert.strictEqual(add2.json.data.item_id, cartItem1Id);
    assert.strictEqual(add2.json.data.cart.items.length, 1);
    assert.strictEqual(add2.json.data.cart.items[0].quantity, 3);
    assert.strictEqual(add2.json.data.cart.subtotal_etb, 4500);

    // Adding 3 more (total 6 > stock 5) rejected cleanly with 409 and leaves qty at 3
    const addExceed = await apiRequest(baseUrl, 'POST', '/api/v1/cart/items', {
      token: customerA.accessToken,
      body: { product_variant_id: validVariantId, quantity: 3 },
    });
    assert.strictEqual(addExceed.status, 409);

    // PATCH quantity update + strict validation + stock enforcement
    const patchStrict = await apiRequest(
      baseUrl,
      'PATCH',
      `/api/v1/cart/items/${cartItem1Id}`,
      { token: customerA.accessToken, body: { quantity: 2, price_etb: 1 } }
    );
    assert.strictEqual(patchStrict.status, 400);

    const patchOver = await apiRequest(
      baseUrl,
      'PATCH',
      `/api/v1/cart/items/${cartItem1Id}`,
      { token: customerA.accessToken, body: { quantity: 6 } }
    );
    assert.strictEqual(patchOver.status, 409);

    const patchOk = await apiRequest(
      baseUrl,
      'PATCH',
      `/api/v1/cart/items/${cartItem1Id}`,
      { token: customerA.accessToken, body: { quantity: 4 } }
    );
    assert.strictEqual(patchOk.status, 200);
    assert.strictEqual(patchOk.json.data.cart.items[0].quantity, 4);
    assert.strictEqual(patchOk.json.data.cart.subtotal_etb, 6000);
    pass('Add, atomic increment, server pricing/options/image, and PATCH quantity update pass');

    // =========================================================
    // 6. Cross-Customer Isolation
    // =========================================================
    const custBGet = await apiRequest(baseUrl, 'GET', '/api/v1/cart', {
      token: customerB.accessToken,
    });
    assert.strictEqual(custBGet.status, 200);
    assert.strictEqual(custBGet.json.data.cart.items.length, 0);

    const custBPatch = await apiRequest(
      baseUrl,
      'PATCH',
      `/api/v1/cart/items/${cartItem1Id}`,
      { token: customerB.accessToken, body: { quantity: 1 } }
    );
    assert.strictEqual(custBPatch.status, 404);

    const custBDelete = await apiRequest(
      baseUrl,
      'DELETE',
      `/api/v1/cart/items/${cartItem1Id}`,
      { token: customerB.accessToken }
    );
    assert.strictEqual(custBDelete.status, 404);
    pass('Cross-customer cart access and mutation isolation enforced');

    // =========================================================
    // 7. Unavailable Item Visibility & Removal + Clear + Converted Cart Preservation
    // =========================================================
    const addSecond = await apiRequest(baseUrl, 'POST', '/api/v1/cart/items', {
      token: customerA.accessToken,
      body: { product_variant_id: variant2Id, quantity: 2 },
    });
    assert.strictEqual(addSecond.status, 201);
    const cartItem2Id = addSecond.json.data.item_id as string;

    // Make product 2 unpublished (simulating admin rejection/artisan archive after add)
    await directClient.query(`UPDATE public.products SET status = 'archived' WHERE id = $1`, [
      product2Id,
    ]);

    const getWithUnavail = await apiRequest(baseUrl, 'GET', '/api/v1/cart', {
      token: customerA.accessToken,
    });
    assert.strictEqual(getWithUnavail.status, 200);
    assert.strictEqual(getWithUnavail.json.data.cart.items.length, 2);
    assert.strictEqual(getWithUnavail.json.data.cart.available_item_count, 1);
    assert.strictEqual(getWithUnavail.json.data.cart.unavailable_item_count, 1);
    assert.strictEqual(getWithUnavail.json.data.cart.has_unavailable_items, true);
    assert.strictEqual(getWithUnavail.json.data.cart.subtotal_etb, 6000);
    const unavailItem = getWithUnavail.json.data.cart.items.find(
      (i: any) => i.id === cartItem2Id
    );
    assert.strictEqual(unavailItem.is_purchasable, false);
    assert.ok(typeof unavailItem.unavailable_reason === 'string' && unavailItem.unavailable_reason.length > 0);

    // Updating quantity of unavailable item must be rejected
    const patchUnavail = await apiRequest(
      baseUrl,
      'PATCH',
      `/api/v1/cart/items/${cartItem2Id}`,
      { token: customerA.accessToken, body: { quantity: 1 } }
    );
    assert.strictEqual(patchUnavail.status, 404);

    // Customer CAN remove the unavailable item cleanly
    const deleteUnavail = await apiRequest(
      baseUrl,
      'DELETE',
      `/api/v1/cart/items/${cartItem2Id}`,
      { token: customerA.accessToken }
    );
    assert.strictEqual(deleteUnavail.status, 200);
    assert.strictEqual(deleteUnavail.json.data.deleted_item_id, cartItem2Id);
    assert.strictEqual(deleteUnavail.json.data.cart.items.length, 1);
    assert.strictEqual(deleteUnavail.json.data.cart.has_unavailable_items, false);

    // Seed a historical converted cart for customerA, then clear active cart -> converted untouched
    const convCartRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.carts (customer_id, status) VALUES ($1, 'converted') RETURNING id`,
      [customerA.id]
    );
    const convertedCartId = convCartRes.rows[0].id;

    const clearRes = await apiRequest(baseUrl, 'DELETE', '/api/v1/cart', {
      token: customerA.accessToken,
    });
    assert.strictEqual(clearRes.status, 200);
    assert.strictEqual(clearRes.json.data.cleared, true);
    assert.strictEqual(clearRes.json.data.cart.items.length, 0);

    const convCheck = await directClient.query<{ status: string }>(
      `SELECT status FROM public.carts WHERE id = $1`,
      [convertedCartId]
    );
    assert.strictEqual(convCheck.rows[0]?.status, 'converted');
    pass('Unavailable item stays visible/removable, and DELETE /cart preserves converted carts');

    // =========================================================
    // 8. Concurrent Cart Additions (Customer B)
    // =========================================================
    // Customer B fires 6 concurrent requests of quantity=1 against stock=5.
    // Exactly 5 should succeed (201) and 1 must fail (409), with 1 active cart and 1 item row.
    const concurrentResults = await Promise.all(
      Array.from({ length: 6 }, () =>
        apiRequest(baseUrl, 'POST', '/api/v1/cart/items', {
          token: customerB.accessToken,
          body: { product_variant_id: validVariantId, quantity: 1 },
        })
      )
    );
    const successes = concurrentResults.filter((r) => r.status === 201);
    const conflicts = concurrentResults.filter((r) => r.status === 409);
    assert.strictEqual(successes.length, 5);
    assert.strictEqual(conflicts.length, 1);

    const custBCarts = await directClient.query<{ id: string }>(
      `SELECT id FROM public.carts WHERE customer_id = $1 AND status = 'active'`,
      [customerB.id]
    );
    assert.strictEqual(custBCarts.rows.length, 1);

    const custBItems = await directClient.query<{ quantity: number }>(
      `SELECT quantity FROM public.cart_items WHERE cart_id = $1`,
      [custBCarts.rows[0].id]
    );
    assert.strictEqual(custBItems.rows.length, 1);
    assert.strictEqual(custBItems.rows[0].quantity, 5);
    pass('Concurrent cart additions serialize cleanly with zero duplicates and exact stock cap');

    assert.strictEqual(
      pgQueryWarnings.length,
      0,
      `Expected no pg concurrent query warnings, saw: ${pgQueryWarnings.join('; ')}`
    );
    pass('No pg concurrent client.query() warnings emitted');

    console.log('\nAll Phase 3 Customer Cart API tests passed cleanly!');
  } finally {
    process.off('warning', onWarning);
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
  runPhase3CustomerCartTests(true).catch((err) => {
    console.error(
      'Phase 3 Customer Cart API test suite failed:',
      err instanceof Error ? err.message : err
    );
    process.exit(1);
  });
}
