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

export async function runPhase2aCategoriesTests(
  closePool = false
): Promise<void> {
  const suffix = crypto.randomBytes(4).toString('hex');
  const createdUserIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdProductIds: string[] = [];
  const createdArtisanProfileIds: string[] = [];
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

    // 1. Public category listing (stable ordering + pagination)
    const publicList = await apiRequest(baseUrl, 'GET', '/api/v1/categories');
    assert.strictEqual(publicList.status, 200);
    assert.ok(publicList.json.data.categories.length >= 8);
    assert.strictEqual(publicList.json.data.categories[0].slug, 'traditional-clothing');
    assert.strictEqual(publicList.json.data.pagination.page, 1);

    const pagedList = await apiRequest(baseUrl, 'GET', '/api/v1/categories?page=2&limit=3');
    assert.strictEqual(pagedList.status, 200);
    assert.strictEqual(pagedList.json.data.categories.length, 3);
    assert.strictEqual(pagedList.json.data.pagination.page, 2);
    assert.strictEqual(pagedList.json.data.pagination.limit, 3);
    pass('GET /api/v1/categories lists active categories in stable order with pagination');

    // 2. Public category details & 404 for missing UUID
    const firstId = publicList.json.data.categories[0].id as string;
    const publicDetail = await apiRequest(baseUrl, 'GET', `/api/v1/categories/${firstId}`);
    assert.strictEqual(publicDetail.status, 200);
    assert.strictEqual(publicDetail.json.data.category.id, firstId);

    const missingDetail = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/categories/${crypto.randomUUID()}`
    );
    assert.strictEqual(missingDetail.status, 404);
    assert.strictEqual(missingDetail.json.error?.code, 'CATEGORY_NOT_FOUND');

    const badUuidDetail = await apiRequest(baseUrl, 'GET', '/api/v1/categories/not-a-uuid');
    assert.strictEqual(badUuidDetail.status, 400);
    pass('GET /api/v1/categories/:id returns active category and handles missing/invalid IDs');

    // 3. Admin missing token rejected
    const missingToken = await apiRequest(baseUrl, 'GET', '/api/v1/admin/categories');
    assert.strictEqual(missingToken.status, 401);
    assert.strictEqual(missingToken.json.error?.code, 'UNAUTHORIZED');
    pass('Missing token on /api/v1/admin/categories returns 401 UNAUTHORIZED');

    // Create customer, artisan, and admin test users in Supabase Auth
    const customerUser = await createAndSignInSupabaseUser(
      `phase2a-cust-${suffix}@example.com`,
      'Phase2A Customer'
    );
    createdUserIds.push(customerUser.id);

    const artisanUser = await createAndSignInSupabaseUser(
      `phase2a-art-${suffix}@example.com`,
      'Phase2A Artisan'
    );
    createdUserIds.push(artisanUser.id);

    const adminUser = await createAndSignInSupabaseUser(
      `phase2a-admin-${suffix}@example.com`,
      'Phase2A Admin'
    );
    createdUserIds.push(adminUser.id);

    await directClient.connect();
    await directClient.query(`UPDATE public.users SET role = 'artisan' WHERE id = $1`, [
      artisanUser.id,
    ]);
    await directClient.query(`UPDATE public.users SET role = 'admin' WHERE id = $1`, [
      adminUser.id,
    ]);

    // 4. Customer and Artisan cannot access admin endpoints
    for (const [roleLabel, token] of [
      ['Customer', customerUser.accessToken],
      ['Artisan', artisanUser.accessToken],
    ] as const) {
      const getRes = await apiRequest(baseUrl, 'GET', '/api/v1/admin/categories', { token });
      assert.strictEqual(getRes.status, 403);
      assert.strictEqual(getRes.json.error?.code, 'FORBIDDEN_ROLE');

      const postRes = await apiRequest(baseUrl, 'POST', '/api/v1/admin/categories', {
        token,
        body: { name: `Blocked ${roleLabel} ${suffix}` },
      });
      assert.strictEqual(postRes.status, 403);

      const patchRes = await apiRequest(
        baseUrl,
        'PATCH',
        `/api/v1/admin/categories/${firstId}`,
        { token, body: { name: 'Blocked Update' } }
      );
      assert.strictEqual(patchRes.status, 403);

      const delRes = await apiRequest(
        baseUrl,
        'DELETE',
        `/api/v1/admin/categories/${firstId}`,
        { token }
      );
      assert.strictEqual(delRes.status, 403);
    }
    pass('Customer and Artisan roles rejected with 403 on all admin category endpoints');

    // 5. Admin creates an inactive category (excluded from public) and an active category
    const inactiveCreate = await apiRequest(baseUrl, 'POST', '/api/v1/admin/categories', {
      token: adminUser.accessToken,
      body: {
        name: `Seasonal Crafts ${suffix}`,
        slug: `seasonal-crafts-${suffix}`,
        description: 'Temporary seasonal collection',
        icon_name: 'sparkles-outline',
        display_order: 98,
        is_active: false,
      },
    });
    assert.strictEqual(inactiveCreate.status, 201);
    const inactiveCatId = inactiveCreate.json.data.category.id as string;
    createdCategoryIds.push(inactiveCatId);

    // Confirm inactive category is excluded from public listing and public detail
    const publicAfterInactive = await apiRequest(
      baseUrl,
      'GET',
      '/api/v1/categories?page=1&limit=50'
    );
    assert.strictEqual(publicAfterInactive.status, 200);
    assert.strictEqual(
      publicAfterInactive.json.data.categories.some((c: any) => c.id === inactiveCatId),
      false
    );
    const publicInactiveDetail = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/categories/${inactiveCatId}`
    );
    assert.strictEqual(publicInactiveDetail.status, 404);
    pass('Admin can create categories and inactive categories are excluded from public endpoints');

    // Admin creates active category
    const activeName = `Ceremonial Brassware ${suffix}`;
    const activeSlug = `ceremonial-brassware-${suffix}`;
    const activeCreate = await apiRequest(baseUrl, 'POST', '/api/v1/admin/categories', {
      token: adminUser.accessToken,
      body: {
        name: activeName,
        slug: activeSlug,
        description: 'Hand-cast Ethiopian brassware',
        icon_name: 'flame-outline',
        display_order: 99,
        is_active: true,
      },
    });
    assert.strictEqual(activeCreate.status, 201);
    const activeCatId = activeCreate.json.data.category.id as string;
    createdCategoryIds.push(activeCatId);

    // Admin listing includes BOTH active and inactive categories
    const adminList = await apiRequest(
      baseUrl,
      'GET',
      '/api/v1/admin/categories?page=1&limit=100',
      { token: adminUser.accessToken }
    );
    assert.strictEqual(adminList.status, 200);
    assert.ok(adminList.json.data.categories.some((c: any) => c.id === activeCatId));
    assert.ok(adminList.json.data.categories.some((c: any) => c.id === inactiveCatId));

    // 6. Duplicate category validation (case-insensitive name & duplicate slug)
    const dupName = await apiRequest(baseUrl, 'POST', '/api/v1/admin/categories', {
      token: adminUser.accessToken,
      body: {
        name: activeName.toUpperCase(),
        slug: `another-slug-${suffix}`,
      },
    });
    assert.strictEqual(dupName.status, 409);
    assert.strictEqual(dupName.json.error?.code, 'CATEGORY_ALREADY_EXISTS');

    const dupSlug = await apiRequest(baseUrl, 'POST', '/api/v1/admin/categories', {
      token: adminUser.accessToken,
      body: {
        name: `Different Name ${suffix}`,
        slug: activeSlug,
      },
    });
    assert.strictEqual(dupSlug.status, 409);
    assert.strictEqual(dupSlug.json.error?.code, 'CATEGORY_ALREADY_EXISTS');
    pass('Duplicate category name and slug return 409 CATEGORY_ALREADY_EXISTS');

    // 7. Admin updates category & protected/unsupported fields rejected
    const badProtectedPatch = await apiRequest(
      baseUrl,
      'PATCH',
      `/api/v1/admin/categories/${activeCatId}`,
      {
        token: adminUser.accessToken,
        body: { id: crypto.randomUUID(), name: 'Should Fail' },
      }
    );
    assert.strictEqual(badProtectedPatch.status, 403);
    assert.strictEqual(badProtectedPatch.json.error?.code, 'FORBIDDEN_FIELD_UPDATE');

    const badUnknownPatch = await apiRequest(
      baseUrl,
      'PATCH',
      `/api/v1/admin/categories/${activeCatId}`,
      {
        token: adminUser.accessToken,
        body: { unsupported_field: true },
      }
    );
    assert.strictEqual(badUnknownPatch.status, 400);

    const patchRes = await apiRequest(
      baseUrl,
      'PATCH',
      `/api/v1/admin/categories/${activeCatId}`,
      {
        token: adminUser.accessToken,
        body: {
          name: `Ethiopian Brassware ${suffix}`,
          description: 'Updated hand-cast brassware description',
          display_order: 25,
        },
      }
    );
    assert.strictEqual(patchRes.status, 200);
    assert.strictEqual(
      patchRes.json.data.category.name,
      `Ethiopian Brassware ${suffix}`
    );
    assert.strictEqual(patchRes.json.data.category.display_order, 25);
    pass('Admin PATCH updates allowed fields and rejects protected/unsupported fields');

    // 8. Link a temporary product to activeCatId, then soft-deactivate category via DELETE
    const apRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.artisan_profiles
         (user_id, business_name, slug, craft_specialty, region, city, verification_status)
       VALUES ($1, 'Lalibela Brass Studio', $2, 'Metalwork', 'Amhara', 'Lalibela', 'approved')
       RETURNING id`,
      [artisanUser.id, `lalibela-brass-${suffix}`]
    );
    const artisanProfileId = apRes.rows[0].id;
    createdArtisanProfileIds.push(artisanProfileId);

    const prodRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.products
         (artisan_profile_id, category_id, name, slug, description, base_price_etb, origin_region, status)
       VALUES ($1, $2, 'Brass Incense Burner', $3, 'Handcrafted brassware', 2400.00, 'Lalibela', 'published')
       RETURNING id`,
      [artisanProfileId, activeCatId, `brass-burner-${suffix}`]
    );
    const productId = prodRes.rows[0].id;
    createdProductIds.push(productId);

    // Admin soft-deactivates category -> succeeds cleanly without breaking product reference
    const deactivateRes = await apiRequest(
      baseUrl,
      'DELETE',
      `/api/v1/admin/categories/${activeCatId}`,
      { token: adminUser.accessToken }
    );
    assert.strictEqual(deactivateRes.status, 200);
    assert.strictEqual(deactivateRes.json.data.deactivated, true);
    assert.strictEqual(deactivateRes.json.data.category.is_active, false);

    // Confirm deactivated category disappeared from public listing & detail
    const publicAfterDeactivate = await apiRequest(
      baseUrl,
      'GET',
      '/api/v1/categories?page=1&limit=50'
    );
    assert.strictEqual(
      publicAfterDeactivate.json.data.categories.some((c: any) => c.id === activeCatId),
      false
    );
    const publicDetailAfterDeactivate = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/categories/${activeCatId}`
    );
    assert.strictEqual(publicDetailAfterDeactivate.status, 404);

    // Confirm existing product reference in DB remains intact
    const productCheck = await directClient.query<{ category_id: string }>(
      `SELECT category_id FROM public.products WHERE id = $1`,
      [productId]
    );
    assert.strictEqual(productCheck.rows[0]?.category_id, activeCatId);
    pass('Soft-deactivation hides category publicly while keeping existing product references intact');

    console.log('\nAll Phase 2A Categories API tests passed cleanly!');
  } finally {
    // Clean up temporary test rows in FK-safe order
    for (const prodId of createdProductIds) {
      await directClient.query(`DELETE FROM public.products WHERE id = $1`, [prodId]).catch(() => {});
    }
    for (const apId of createdArtisanProfileIds) {
      await directClient
        .query(`DELETE FROM public.artisan_profiles WHERE id = $1`, [apId])
        .catch(() => {});
    }
    for (const catId of createdCategoryIds) {
      await directClient
        .query(`DELETE FROM public.categories WHERE id = $1`, [catId])
        .catch(() => {});
    }
    for (const userId of createdUserIds) {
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
  runPhase2aCategoriesTests(true).catch((err) => {
    console.error(
      'Phase 2A Categories API test suite failed:',
      err instanceof Error ? err.message : err
    );
    process.exit(1);
  });
}
