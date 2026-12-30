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

const FORBIDDEN_PUBLIC_KEYS = new Set([
  'storage_bucket',
  'storage_path',
  'rejection_reason',
  'moderation_history',
  'verification_status',
  'verified_by',
  'verified_at',
  'email',
  'phone_number',
  'account_status',
  'role',
  'sku',
  'user_id',
  'artisan_profile_id',
  'status',
  'profile_image_bucket',
  'profile_image_path',
  'profile_image_metadata',
]);

function assertNoForbiddenKeys(obj: unknown, pathLabel = 'root'): void {
  if (obj === null || obj === undefined || typeof obj !== 'object') return;
  if (Array.isArray(obj)) {
    obj.forEach((item, idx) => assertNoForbiddenKeys(item, `${pathLabel}[${idx}]`));
    return;
  }
  for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
    assert.strictEqual(
      FORBIDDEN_PUBLIC_KEYS.has(key),
      false,
      `Forbidden private/internal field "${key}" exposed at ${pathLabel}.${key}`
    );
    assertNoForbiddenKeys(value, `${pathLabel}.${key}`);
  }
}

export async function runPhase2cPublicProductsTests(closePool = false): Promise<void> {
  const suffix = crypto.randomBytes(4).toString('hex');
  const createdUserIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdProductIds: string[] = [];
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

    // Create two active categories and one inactive category scoped to this test run
    const catPrimaryRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.categories (name, slug, is_active, display_order)
       VALUES ($1, $2, TRUE, 100) RETURNING id`,
      [`Public Cat A ${suffix}`, `pub-cat-a-${suffix}`]
    );
    const catPrimaryId = catPrimaryRes.rows[0].id;
    createdCategoryIds.push(catPrimaryId);

    const catSecondaryRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.categories (name, slug, is_active, display_order)
       VALUES ($1, $2, TRUE, 101) RETURNING id`,
      [`Public Cat B ${suffix}`, `pub-cat-b-${suffix}`]
    );
    const catSecondaryId = catSecondaryRes.rows[0].id;
    createdCategoryIds.push(catSecondaryId);

    const catInactiveRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.categories (name, slug, is_active, display_order)
       VALUES ($1, $2, FALSE, 102) RETURNING id`,
      [`Inactive Cat ${suffix}`, `inactive-cat-${suffix}`]
    );
    const catInactiveId = catInactiveRes.rows[0].id;
    createdCategoryIds.push(catInactiveId);

    // Users: customer, admin, approved active artisan, paused-orders approved artisan,
    // unapproved artisan, suspended artisan, suspended user account
    const customer = await createAndSignInSupabaseUser(
      `phase2c-pub-cust-${suffix}@example.com`,
      'Public Customer'
    );
    createdUserIds.push(customer.id);

    const admin = await createAndSignInSupabaseUser(
      `phase2c-pub-admin-${suffix}@example.com`,
      'Public Admin'
    );
    createdUserIds.push(admin.id);
    await directClient.query(`UPDATE public.users SET role = 'admin' WHERE id = $1`, [admin.id]);

    const createArtisan = async (
      label: string,
      opts: {
        role?: string;
        accountStatus?: string;
        verificationStatus?: string;
        isAcceptingOrders?: boolean;
        profileImagePath?: string | null;
      }
    ) => {
      const u = await createAndSignInSupabaseUser(
        `phase2c-pub-${label}-${suffix}@example.com`,
        `Artisan ${label}`
      );
      createdUserIds.push(u.id);
      const profRes = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me', {
        token: u.accessToken,
        body: {
          business_name: `${label} Workshop ${suffix}`,
          slug: `${label.toLowerCase()}-ws-${suffix}-${crypto.randomBytes(2).toString('hex')}`,
          craft_specialty: 'Handloom Weaving',
          bio: `Bio for ${label}`,
          region: 'Addis Ababa',
          city: 'Gullele',
          profile_image_path: opts.profileImagePath ?? null,
          is_accepting_orders: opts.isAcceptingOrders ?? true,
        },
      });
      assert.strictEqual(profRes.status, 201, JSON.stringify(profRes.json));
      const profileId = profRes.json.data.artisan_profile.id as string;

      await directClient.query(
        `UPDATE public.users SET role = $2, account_status = $3 WHERE id = $1`,
        [u.id, opts.role ?? 'artisan', opts.accountStatus ?? 'active']
      );
      await directClient.query(
        `UPDATE public.artisan_profiles
         SET verification_status = $2,
             verified_at = CASE WHEN $2 = 'approved' THEN timezone('utc', now()) ELSE NULL END
         WHERE id = $1`,
        [profileId, opts.verificationStatus ?? 'approved']
      );

      return { user: u, profileId };
    };

    const approvedArtisan = await createArtisan('Shemma', {
      profileImagePath: undefined,
    });
    // Set a realistic profile_image_path directly (must start with userId/)
    await directClient.query(
      `UPDATE public.artisan_profiles SET profile_image_path = $2 WHERE id = $1`,
      [approvedArtisan.profileId, `${approvedArtisan.user.id}/avatar.jpg`]
    );

    const pausedArtisan = await createArtisan('PausedOrders', {
      isAcceptingOrders: false,
    });

    const unapprovedArtisan = await createArtisan('Unapproved', {
      verificationStatus: 'pending',
    });

    const suspendedArtisan = await createArtisan('SuspendedArt', {
      verificationStatus: 'suspended',
    });

    const suspendedUserArtisan = await createArtisan('SuspendedUser', {
      accountStatus: 'suspended',
    });

    const deactivatedUserArtisan = await createArtisan('DeactivatedUser', {
      accountStatus: 'deactivated',
    });

    // Helper to insert a product directly with deterministic timestamps/fields
    const insertProduct = async (params: {
      artisanProfileId: string;
      categoryId: string;
      name: string;
      description: string;
      price: number;
      originRegion: string;
      status: 'draft' | 'pending' | 'published' | 'rejected' | 'archived';
      publishedAt?: string | null;
      rejectionReason?: string | null;
      stockQuantity?: number;
      isDefaultAvailable?: boolean;
    }) => {
      const slug = `prod-${suffix}-${crypto.randomBytes(4).toString('hex')}`;
      const res = await directClient.query<{ id: string }>(
        `INSERT INTO public.products (
           artisan_profile_id, category_id, name, slug, description,
           base_price_etb, materials, craftsmanship, origin_region,
           specifications, is_handmade, status, rejection_reason, published_at
         )
         VALUES (
           $1, $2, $3, $4, $5,
           $6, '["Organic Cotton","Silk Tibeb"]'::jsonb, 'Traditional handloom', $7,
           '["Length: 2.5m"]'::jsonb, TRUE, $8, $9, $10
         )
         RETURNING id`,
        [
          params.artisanProfileId,
          params.categoryId,
          params.name,
          slug,
          params.description,
          params.price,
          params.originRegion,
          params.status,
          params.rejectionReason ?? null,
          params.publishedAt ?? (params.status === 'published' ? new Date().toISOString() : null),
        ]
      );
      const id = res.rows[0].id;
      createdProductIds.push(id);

      await directClient.query(
        `UPDATE public.product_variants
         SET stock_quantity = $2, is_available = $3
         WHERE product_id = $1 AND is_default = TRUE`,
        [id, params.stockQuantity ?? 0, params.isDefaultAvailable ?? true]
      );
      return id;
    };

    // Eligible published products in catPrimaryId
    const pubHighId = await insertProduct({
      artisanProfileId: approvedArtisan.profileId,
      categoryId: catPrimaryId,
      name: `Royal Habesha Kemis ${suffix}`,
      description: `Handwoven ceremonial dress ${suffix}`,
      price: 4500,
      originRegion: 'Addis Ababa',
      status: 'published',
      publishedAt: '2026-12-19T12:00:00.000Z',
      stockQuantity: 5,
    });

    // Add 3 ordered images (display_order 2, 0, 1; primary on order 1)
    await directClient.query(
      `INSERT INTO public.product_images (product_id, storage_path, alt_text, display_order, is_primary)
       VALUES
         ($1, $2, 'Third image', 2, FALSE),
         ($1, $3, 'First image', 0, FALSE),
         ($1, $4, 'Primary second image', 1, TRUE)`,
      [
        pubHighId,
        `${approvedArtisan.user.id}/img-2.jpg`,
        `${approvedArtisan.user.id}/img-0.jpg`,
        `${approvedArtisan.user.id}/img-1.jpg`,
      ]
    );

    // Add options, values, and extra variants (including an unavailable variant) on pubHighId
    const sizeOptRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.product_options (product_id, name, is_required, display_order)
       VALUES ($1, 'Size', TRUE, 0) RETURNING id`,
      [pubHighId]
    );
    const colorOptRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.product_options (product_id, name, is_required, display_order)
       VALUES ($1, 'Border Color', FALSE, 1) RETURNING id`,
      [pubHighId]
    );
    const sizeOptId = sizeOptRes.rows[0].id;
    const colorOptId = colorOptRes.rows[0].id;

    const valMRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.product_option_values (option_id, value, display_order)
       VALUES ($1, 'M', 1) RETURNING id`,
      [sizeOptId]
    );
    const valSRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.product_option_values (option_id, value, display_order)
       VALUES ($1, 'S', 0) RETURNING id`,
      [sizeOptId]
    );
    const valGoldRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.product_option_values (option_id, value, display_order)
       VALUES ($1, 'Gold', 0) RETURNING id`,
      [colorOptId]
    );
    const valMId = valMRes.rows[0].id;
    const valGoldId = valGoldRes.rows[0].id;

    const varUnavailableRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.product_variants (product_id, sku, title, price_etb, stock_quantity, is_default, is_available)
       VALUES ($1, $2, 'Size M / Gold (Paused)', 4700, 0, FALSE, FALSE) RETURNING id`,
      [pubHighId, `SKU-SECRET-${suffix}`]
    );
    await directClient.query(
      `INSERT INTO public.variant_option_values (variant_id, option_id, option_value_id)
       VALUES ($1, $2, $3), ($1, $4, $5)`,
      [varUnavailableRes.rows[0].id, sizeOptId, valMId, colorOptId, valGoldId]
    );

    const pubMidId = await insertProduct({
      artisanProfileId: approvedArtisan.profileId,
      categoryId: catPrimaryId,
      name: `100% Pure_Cotton Netela ${suffix}`,
      description: `Soft handspun shawl from Gondar ${suffix}`,
      price: 1800,
      originRegion: 'Amhara',
      status: 'published',
      publishedAt: '2026-12-19T11:00:00.000Z',
      stockQuantity: 0, // out of stock!
    });

    const pubLowPausedId = await insertProduct({
      artisanProfileId: pausedArtisan.profileId,
      categoryId: catPrimaryId,
      name: `Buna Jebena Pot ${suffix}`,
      description: `Black clay coffee pot ${suffix}`,
      price: 950,
      originRegion: 'Oromia',
      status: 'published',
      publishedAt: '2026-12-19T10:00:00.000Z',
      stockQuantity: 2,
    });

    const pubCatBId = await insertProduct({
      artisanProfileId: approvedArtisan.profileId,
      categoryId: catSecondaryId,
      name: `Silver Lalibela Cross ${suffix}`,
      description: `Handcrafted filigree pendant ${suffix}`,
      price: 3200,
      originRegion: 'Tigray',
      status: 'published',
      publishedAt: '2026-12-19T09:00:00.000Z',
      stockQuantity: 3,
    });

    // Unpublished products owned by approvedArtisan (must stay hidden)
    const draftId = await insertProduct({
      artisanProfileId: approvedArtisan.profileId,
      categoryId: catPrimaryId,
      name: `Hidden Draft ${suffix}`,
      description: `Draft description ${suffix}`,
      price: 1200,
      originRegion: 'Addis Ababa',
      status: 'draft',
    });
    const pendingId = await insertProduct({
      artisanProfileId: approvedArtisan.profileId,
      categoryId: catPrimaryId,
      name: `Hidden Pending ${suffix}`,
      description: `Pending description ${suffix}`,
      price: 1200,
      originRegion: 'Addis Ababa',
      status: 'pending',
    });
    const rejectedId = await insertProduct({
      artisanProfileId: approvedArtisan.profileId,
      categoryId: catPrimaryId,
      name: `Hidden Rejected ${suffix}`,
      description: `Rejected description ${suffix}`,
      price: 1200,
      originRegion: 'Addis Ababa',
      status: 'rejected',
      rejectionReason: 'Internal moderation note must not leak',
    });
    const archivedId = await insertProduct({
      artisanProfileId: approvedArtisan.profileId,
      categoryId: catPrimaryId,
      name: `Hidden Archived ${suffix}`,
      description: `Archived description ${suffix}`,
      price: 1200,
      originRegion: 'Addis Ababa',
      status: 'archived',
    });

    // Products in inactive category & from ineligible artisans/accounts
    // (temporarily approve to bypass publish trigger where needed, then revert)
    const inactiveCatProdId = await insertProduct({
      artisanProfileId: approvedArtisan.profileId,
      categoryId: catInactiveId,
      name: `Hidden Inactive Cat ${suffix}`,
      description: `Inactive category product ${suffix}`,
      price: 1500,
      originRegion: 'Addis Ababa',
      status: 'published',
    });

    const unapprovedDraftId = await insertProduct({
      artisanProfileId: unapprovedArtisan.profileId,
      categoryId: catPrimaryId,
      name: `Hidden Unapproved Artisan ${suffix}`,
      description: `Unapproved artisan product ${suffix}`,
      price: 1500,
      originRegion: 'Addis Ababa',
      status: 'draft',
    });

    const createPublishedThenDegrade = async (
      artisanProfileId: string,
      userId: string,
      degradeSql: () => Promise<void>,
      name: string
    ) => {
      await directClient.query(`UPDATE public.users SET account_status = 'active', role = 'artisan' WHERE id = $1`, [userId]);
      await directClient.query(`UPDATE public.artisan_profiles SET verification_status = 'approved' WHERE id = $1`, [artisanProfileId]);
      const id = await insertProduct({
        artisanProfileId,
        categoryId: catPrimaryId,
        name,
        description: `${name} desc`,
        price: 1500,
        originRegion: 'Addis Ababa',
        status: 'published',
      });
      await degradeSql();
      return id;
    };

    const suspendedArtProdId = await createPublishedThenDegrade(
      suspendedArtisan.profileId,
      suspendedArtisan.user.id,
      async () => {
        await directClient.query(`UPDATE public.artisan_profiles SET verification_status = 'suspended' WHERE id = $1`, [suspendedArtisan.profileId]);
      },
      `Hidden Suspended Artisan ${suffix}`
    );

    const suspendedUserProdId = await createPublishedThenDegrade(
      suspendedUserArtisan.profileId,
      suspendedUserArtisan.user.id,
      async () => {
        await directClient.query(`UPDATE public.users SET account_status = 'suspended' WHERE id = $1`, [suspendedUserArtisan.user.id]);
      },
      `Hidden Suspended User ${suffix}`
    );

    const deactivatedUserProdId = await createPublishedThenDegrade(
      deactivatedUserArtisan.profileId,
      deactivatedUserArtisan.user.id,
      async () => {
        await directClient.query(`UPDATE public.users SET account_status = 'deactivated' WHERE id = $1`, [deactivatedUserArtisan.user.id]);
      },
      `Hidden Deactivated User ${suffix}`
    );

    const hiddenIds = [
      draftId,
      pendingId,
      rejectedId,
      archivedId,
      inactiveCatProdId,
      unapprovedDraftId,
      suspendedArtProdId,
      suspendedUserProdId,
      deactivatedUserProdId,
    ];

    // 1. Unauthenticated listing succeeds & excludes all hidden products
    const unauthList = await apiRequest(baseUrl, 'GET', `/api/v1/products?search=${suffix}&limit=50`);
    assert.strictEqual(unauthList.status, 200);
    const listedIds = (unauthList.json.data.products as any[]).map((p) => p.id);
    assert.strictEqual(listedIds.length, 4);
    for (const visibleId of [pubHighId, pubMidId, pubLowPausedId, pubCatBId]) {
      assert.ok(listedIds.includes(visibleId), `Expected visible product ${visibleId} in listing`);
    }
    for (const hiddenId of hiddenIds) {
      assert.strictEqual(listedIds.includes(hiddenId), false, `Hidden product ${hiddenId} leaked into public listing`);
    }
    assertNoForbiddenKeys(unauthList.json.data, 'list');
    pass('Unauthenticated listing returns eligible published products and excludes all unpublished/ineligible products');

    // 2. Unauthenticated detail succeeds + images, primary image, options, variants, no private fields
    const detailRes = await apiRequest(baseUrl, 'GET', `/api/v1/products/${pubHighId}`);
    assert.strictEqual(detailRes.status, 200);
    const detail = detailRes.json.data.product;
    assert.strictEqual(detail.id, pubHighId);
    assert.strictEqual(detail.images.length, 3);
    assert.deepStrictEqual(
      detail.images.map((i: any) => i.display_order),
      [0, 1, 2]
    );
    assert.ok(
      detail.images[1].is_primary === true &&
        detail.images[1].image_url === `${env.SUPABASE_URL}/storage/v1/object/public/product-images/${approvedArtisan.user.id}/img-1.jpg`
    );
    assert.strictEqual(
      detail.artisan.profile_image_url,
      `${env.SUPABASE_URL}/storage/v1/object/public/artisan-profiles/${approvedArtisan.user.id}/avatar.jpg`
    );
    assert.strictEqual(detail.options.length, 2);
    assert.strictEqual(detail.options[0].name, 'Size');
    assert.deepStrictEqual(
      detail.options[0].values.map((v: any) => v.value),
      ['S', 'M']
    );
    assert.strictEqual(detail.variants.length, 2);
    assert.strictEqual(detail.variants[0].is_default, true);
    assert.strictEqual(detail.variants[1].is_available, false);
    assert.deepStrictEqual(detail.variants[1].option_value_ids, [valMId, valGoldId]);
    assert.strictEqual(detail.default_variant.id, detail.variants[0].id);
    assertNoForbiddenKeys(detailRes.json.data, 'detail');
    pass('Product detail returns ordered images, options, all variants, and zero private/internal fields');

    // 3 & 4. Authenticated artisan and admin calling public listing cannot see unpublished products
    for (const [label, token] of [
      ['artisan', approvedArtisan.user.accessToken],
      ['admin', admin.accessToken],
      ['customer', customer.accessToken],
    ] as const) {
      const authList = await apiRequest(baseUrl, 'GET', `/api/v1/products?search=${suffix}&limit=50`, {
        token,
      });
      assert.strictEqual(authList.status, 200);
      const ids = (authList.json.data.products as any[]).map((p) => p.id);
      assert.strictEqual(ids.length, 4, `${label} must see only 4 public products`);
      for (const hiddenId of hiddenIds) {
        assert.strictEqual(ids.includes(hiddenId), false, `${label} saw hidden product ${hiddenId}`);
      }
    }
    pass('Authenticated artisan, admin, and customer calling public listing only see eligible published products');

    // 5-10 & 20. All hidden/missing product detail requests return 404 PRODUCT_NOT_FOUND
    for (const hiddenId of [...hiddenIds, crypto.randomUUID()]) {
      const hiddenDetail = await apiRequest(baseUrl, 'GET', `/api/v1/products/${hiddenId}`);
      assert.strictEqual(hiddenDetail.status, 404, `Expected 404 for ${hiddenId}, got ${hiddenDetail.status}`);
      assert.strictEqual(hiddenDetail.json.error?.code, 'PRODUCT_NOT_FOUND');
    }
    pass('Unpublished, unapproved, suspended, deactivated, inactive-category, and missing products return 404');

    // 11. Category filtering works
    const catFilterRes = await apiRequest(baseUrl, 'GET', `/api/v1/products?category_id=${catPrimaryId}`);
    assert.strictEqual(catFilterRes.status, 200);
    assert.deepStrictEqual(
      (catFilterRes.json.data.products as any[]).map((p) => p.id),
      [pubHighId, pubMidId, pubLowPausedId]
    );
    const inactiveCatFilterRes = await apiRequest(baseUrl, 'GET', `/api/v1/products?category_id=${catInactiveId}`);
    assert.strictEqual(inactiveCatFilterRes.status, 200);
    assert.strictEqual(inactiveCatFilterRes.json.data.products.length, 0);
    pass('Category filtering works and excludes inactive categories');

    // 12. Search across name, description, artisan business_name, and origin_region
    const searchByName = await apiRequest(baseUrl, 'GET', `/api/v1/products?search=${encodeURIComponent(`Jebena Pot ${suffix}`)}`);
    assert.deepStrictEqual((searchByName.json.data.products as any[]).map((p) => p.id), [pubLowPausedId]);

    const searchByDesc = await apiRequest(baseUrl, 'GET', `/api/v1/products?category_id=${catPrimaryId}&search=${encodeURIComponent('Gondar')}`);
    assert.deepStrictEqual((searchByDesc.json.data.products as any[]).map((p) => p.id), [pubMidId]);

    const searchByArtisan = await apiRequest(baseUrl, 'GET', `/api/v1/products?search=${encodeURIComponent(`PausedOrders Workshop ${suffix}`)}`);
    assert.deepStrictEqual((searchByArtisan.json.data.products as any[]).map((p) => p.id), [pubLowPausedId]);

    const searchByOrigin = await apiRequest(baseUrl, 'GET', `/api/v1/products?category_id=${catSecondaryId}&search=${encodeURIComponent('Tigray')}`);
    assert.deepStrictEqual((searchByOrigin.json.data.products as any[]).map((p) => p.id), [pubCatBId]);
    pass('Search works across name, description, artisan business_name, and origin_region');

    // 13. Search wildcard escaping works (% and _ are literal, not SQL wildcards)
    const percentSearch = await apiRequest(baseUrl, 'GET', `/api/v1/products?category_id=${catPrimaryId}&search=${encodeURIComponent('100%')}`);
    assert.deepStrictEqual((percentSearch.json.data.products as any[]).map((p) => p.id), [pubMidId]);

    const underscoreSearch = await apiRequest(baseUrl, 'GET', `/api/v1/products?category_id=${catPrimaryId}&search=${encodeURIComponent('Pure_Cotton')}`);
    assert.deepStrictEqual((underscoreSearch.json.data.products as any[]).map((p) => p.id), [pubMidId]);

    const wildcardOnlySearch = await apiRequest(baseUrl, 'GET', `/api/v1/products?category_id=${catPrimaryId}&search=${encodeURIComponent('_____')}`);
    assert.strictEqual(wildcardOnlySearch.json.data.products.length, 0);
    pass('Search wildcard escaping prevents % and _ from acting as SQL wildcards');

    // 14 & 15. Min/max price filtering, empty/whitespace/zero handling & invalid price range returns 400
    const priceRangeRes = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/products?category_id=${catPrimaryId}&min_price=1000&max_price=2000`
    );
    assert.strictEqual(priceRangeRes.status, 200);
    assert.deepStrictEqual((priceRangeRes.json.data.products as any[]).map((p) => p.id), [pubMidId]);

    const emptyMinPriceRes = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/products?category_id=${catPrimaryId}&min_price=`
    );
    assert.strictEqual(emptyMinPriceRes.status, 200);
    assert.deepStrictEqual(
      (emptyMinPriceRes.json.data.products as any[]).map((p) => p.id),
      [pubHighId, pubMidId, pubLowPausedId]
    );

    const emptyMaxPriceRes = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/products?category_id=${catPrimaryId}&max_price=`
    );
    assert.strictEqual(emptyMaxPriceRes.status, 200);
    assert.deepStrictEqual(
      (emptyMaxPriceRes.json.data.products as any[]).map((p) => p.id),
      [pubHighId, pubMidId, pubLowPausedId]
    );

    const whitespacePriceRes = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/products?category_id=${catPrimaryId}&min_price=%20%20%20&max_price=%20%20%20`
    );
    assert.strictEqual(whitespacePriceRes.status, 200);
    assert.deepStrictEqual(
      (whitespacePriceRes.json.data.products as any[]).map((p) => p.id),
      [pubHighId, pubMidId, pubLowPausedId]
    );

    const minZeroRes = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/products?category_id=${catPrimaryId}&min_price=0`
    );
    assert.strictEqual(minZeroRes.status, 200);
    assert.deepStrictEqual(
      (minZeroRes.json.data.products as any[]).map((p) => p.id),
      [pubHighId, pubMidId, pubLowPausedId]
    );

    const maxZeroRes = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/products?category_id=${catPrimaryId}&max_price=0`
    );
    assert.strictEqual(maxZeroRes.status, 200);
    assert.strictEqual(maxZeroRes.json.data.products.length, 0);

    const badPriceRangeRes = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/products?min_price=2000&max_price=1000`
    );
    assert.strictEqual(badPriceRangeRes.status, 400);

    const badPriceRangeZeroRes = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/products?min_price=1&max_price=0`
    );
    assert.strictEqual(badPriceRangeZeroRes.status, 400);
    pass('Price filtering, empty/whitespace/zero price handling, and invalid min_price > max_price verified');

    // 16. All three sorting modes work
    const sortNewest = await apiRequest(baseUrl, 'GET', `/api/v1/products?category_id=${catPrimaryId}&sort=newest`);
    assert.deepStrictEqual(
      (sortNewest.json.data.products as any[]).map((p) => p.id),
      [pubHighId, pubMidId, pubLowPausedId]
    );
    const sortAsc = await apiRequest(baseUrl, 'GET', `/api/v1/products?category_id=${catPrimaryId}&sort=price_asc`);
    assert.deepStrictEqual(
      (sortAsc.json.data.products as any[]).map((p) => p.id),
      [pubLowPausedId, pubMidId, pubHighId]
    );
    const sortDesc = await apiRequest(baseUrl, 'GET', `/api/v1/products?category_id=${catPrimaryId}&sort=price_desc`);
    assert.deepStrictEqual(
      (sortDesc.json.data.products as any[]).map((p) => p.id),
      [pubHighId, pubMidId, pubLowPausedId]
    );
    const pubImagePriorityOldId = await insertProduct({
      artisanProfileId: approvedArtisan.profileId,
      categoryId: catPrimaryId,
      name: `Image Priority Old ${suffix}`,
      description: `Older image-bearing product ${suffix}`,
      price: 1000,
      originRegion: 'Addis Ababa',
      status: 'published',
      publishedAt: '2026-12-19T08:00:00.000Z',
      stockQuantity: 1,
    });

    const pubImagePriorityNewNoImageId = await insertProduct({
      artisanProfileId: approvedArtisan.profileId,
      categoryId: catPrimaryId,
      name: `Image Priority New No Image ${suffix}`,
      description: `Newer imageless product ${suffix}`,
      price: 1000,
      originRegion: 'Addis Ababa',
      status: 'published',
      publishedAt: '2026-12-19T13:00:00.000Z',
      stockQuantity: 1,
    });

    await directClient.query(
      `INSERT INTO public.product_images (product_id, storage_bucket, storage_path, alt_text, display_order, is_primary)
       VALUES ($1, 'product-images', $2, 'Old priority image', 0, TRUE)`,
      [pubImagePriorityOldId, `${approvedArtisan.user.id}/priority-old.jpg`]
    );

    const sortImagesFirst = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/products?category_id=${catPrimaryId}&sort=newest_images_first`
    );
    assert.strictEqual(sortImagesFirst.status, 200);
    assert.deepStrictEqual(
      (sortImagesFirst.json.data.products as any[]).map((p) => p.id),
      [pubHighId, pubImagePriorityOldId, pubImagePriorityNewNoImageId, pubMidId, pubLowPausedId]
    );
    pass('Sorting modes newest, price_asc, price_desc, and newest_images_first work accurately');

    // 17. Pagination & total counts
    const page1 = await apiRequest(baseUrl, 'GET', `/api/v1/products?category_id=${catPrimaryId}&page=1&limit=2`);
    assert.strictEqual(page1.status, 200);
    assert.strictEqual(page1.json.data.products.length, 2);
    assert.deepStrictEqual(page1.json.data.pagination, {
      page: 1,
      limit: 2,
      total: 5,
      total_pages: 3,
    });
    const page2 = await apiRequest(baseUrl, 'GET', `/api/v1/products?category_id=${catPrimaryId}&page=2&limit=2`);
    assert.strictEqual(page2.status, 200);
    assert.strictEqual(page2.json.data.products.length, 2);
    assert.strictEqual(page2.json.data.products[0].id, pubMidId);
    pass('Pagination and total counts are accurate');

    // 18 & 19. Invalid query params & invalid UUID return 400
    for (const badQuery of [
      '?page=0',
      '?limit=51',
      '?category_id=not-a-uuid',
      '?min_price=-1',
      '?max_price=-5',
      '?min_price=abc',
      '?max_price=abc',
      '?min_price=NaN',
      '?max_price=Infinity',
      '?sort=popular',
    ]) {
      const badRes = await apiRequest(baseUrl, 'GET', `/api/v1/products${badQuery}`);
      assert.strictEqual(badRes.status, 400, `Expected 400 for query ${badQuery}`);
    }
    const badIdRes = await apiRequest(baseUrl, 'GET', '/api/v1/products/not-a-uuid');
    assert.strictEqual(badIdRes.status, 400);
    pass('Invalid query parameters and invalid UUID return 400');

    // 22, 23, 26, 27. Imageless product, primary image, out-of-stock in_stock=false, paused artisan visible
    const summaryById = new Map((unauthList.json.data.products as any[]).map((p) => [p.id, p]));
    const highSummary = summaryById.get(pubHighId);
    assert.strictEqual(highSummary.primary_image.id, detail.images[1].id);
    assert.strictEqual(highSummary.in_stock, true);

    const midSummary = summaryById.get(pubMidId);
    assert.deepStrictEqual(midSummary.images, []);
    assert.strictEqual(midSummary.primary_image, null);
    assert.strictEqual(midSummary.in_stock, false);
    assert.strictEqual(midSummary.default_variant.stock_quantity, 0);

    const pausedSummary = summaryById.get(pubLowPausedId);
    assert.strictEqual(pausedSummary.artisan.is_accepting_orders, false);
    assert.strictEqual(pausedSummary.in_stock, true);
    pass('Imageless products, primary image selection, zero-stock in_stock=false, and paused-orders artisan verified');

    const encodedPathProductId = await insertProduct({
      artisanProfileId: approvedArtisan.profileId,
      categoryId: catPrimaryId,
      name: `Encoded Path Product ${suffix}`,
      description: `Product with a spaced image path ${suffix}`,
      price: 1234,
      originRegion: 'Addis Ababa',
      status: 'published',
      publishedAt: '2026-12-19T07:00:00.000Z',
      stockQuantity: 1,
    });
    await directClient.query(
      `INSERT INTO public.product_images (product_id, storage_bucket, storage_path, alt_text, display_order, is_primary)
       VALUES ($1, 'product-images', $2, 'Spaced image', 0, TRUE)`,
      [encodedPathProductId, `${approvedArtisan.user.id}/my image (1).jpg`]
    );
    const encodedPathDetail = await apiRequest(baseUrl, 'GET', `/api/v1/products/${encodedPathProductId}`);
    assert.strictEqual(encodedPathDetail.status, 200);
    assert.ok(
      (encodedPathDetail.json.data.product.images[0].image_url as string).includes(
        'my%20image%20(1).jpg'
      )
    );
    pass('Storage paths with spaces and special characters are URL-encoded');

    console.log('\nAll Phase 2C Public Products API tests passed cleanly!');
  } finally {
    for (const productId of createdProductIds) {
      await directClient
        .query('DELETE FROM public.product_moderation_reviews WHERE product_id = $1', [productId])
        .catch(() => {});
      await directClient
        .query('DELETE FROM public.products WHERE id = $1', [productId])
        .catch(() => {});
    }
    for (const categoryId of createdCategoryIds) {
      await directClient
        .query('DELETE FROM public.categories WHERE id = $1', [categoryId])
        .catch(() => {});
    }
    for (const userId of createdUserIds) {
      await directClient
        .query('DELETE FROM public.artisan_profiles WHERE user_id = $1', [userId])
        .catch(() => {});
      await deleteSupabaseUser(userId);
    }
    await directClient.end().catch(() => {});
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    if (closePool) {
      await pool.end().catch(() => {});
    }
  }
}

if (require.main === module) {
  runPhase2cPublicProductsTests(true).catch((err) => {
    console.error(
      'Phase 2C Public Products API test suite failed:',
      err instanceof Error ? err.message : err
    );
    process.exit(1);
  });
}
