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

export async function runPhase2cArtisanProductsTests(
  closePool = false
): Promise<void> {
  const suffix = crypto.randomBytes(4).toString('hex');
  const createdUserIds: string[] = [];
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

    const categoryRes = await directClient.query<{ id: string }>(
      `SELECT id FROM public.categories WHERE is_active = TRUE ORDER BY display_order, name LIMIT 1`
    );
    let categoryId = categoryRes.rows[0]?.id;
    if (!categoryId) {
      const insertCat = await directClient.query<{ id: string }>(
        `INSERT INTO public.categories (name, slug, is_active, display_order)
         VALUES ($1, $2, TRUE, 0) RETURNING id`,
        [`Test Category ${suffix}`, `test-category-${suffix}`]
      );
      categoryId = insertCat.rows[0].id;
    }

    const makeApprovedArtisan = async (email: string, name: string) => {
      const user = await createAndSignInSupabaseUser(email, name);
      createdUserIds.push(user.id);
      const profileRes = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me', {
        token: user.accessToken,
        body: {
          business_name: `Shop ${suffix}`,
          slug: `shop-${suffix}-${crypto.randomBytes(3).toString('hex')}`,
          craft_specialty: 'Weaving',
          region: 'Addis Ababa',
          city: 'Bole',
        },
      });
      assert.strictEqual(profileRes.status, 201);
      await directClient.query(
        `UPDATE public.users SET role = 'artisan' WHERE id = $1`,
        [user.id]
      );
      await directClient.query(
        `UPDATE public.artisan_profiles SET verification_status = 'approved', verified_at = now() WHERE user_id = $1`,
        [user.id]
      );
      return user;
    };

    // 1. Unauthenticated access
    const unauth = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me/products');
    assert.strictEqual(unauth.status, 401);
    pass('Unauthenticated product list returns 401');

    const customer = await createAndSignInSupabaseUser(
      `phase2c-cust-${suffix}@example.com`,
      'Phase2C Customer'
    );
    createdUserIds.push(customer.id);

    // 2. Customer access rejection
    const customerList = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me/products', {
      token: customer.accessToken,
    });
    assert.strictEqual(customerList.status, 403);
    pass('Customer product access returns 403');

    // 3. Unapproved artisan rejection
    const unapproved = await createAndSignInSupabaseUser(
      `phase2c-unapproved-${suffix}@example.com`,
      'Unapproved Artisan'
    );
    createdUserIds.push(unapproved.id);
    await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me', {
      token: unapproved.accessToken,
      body: {
        business_name: `Unapproved ${suffix}`,
        slug: `unapproved-${suffix}`,
        craft_specialty: 'Weaving',
        region: 'Addis Ababa',
        city: 'Bole',
      },
    });
    const unapprovedCreate = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me/products', {
      token: unapproved.accessToken,
      body: {
        category_id: categoryId,
        name: 'Unapproved Product',
        description: 'Desc',
        base_price_etb: 100,
        origin_region: 'Addis Ababa',
      },
    });
    assert.strictEqual(unapprovedCreate.status, 403);
    pass('Unapproved artisan product creation returns 403');

    // 4. Suspended account rejection
    const suspended = await createAndSignInSupabaseUser(
      `phase2c-suspended-${suffix}@example.com`,
      'Suspended Artisan'
    );
    createdUserIds.push(suspended.id);
    await directClient.query(
      `UPDATE public.users SET account_status = 'suspended' WHERE id = $1`,
      [suspended.id]
    );
    const suspendedList = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me/products', {
      token: suspended.accessToken,
    });
    assert.strictEqual(suspendedList.status, 403);
    pass('Suspended account product access returns 403');

    const artisanA = await makeApprovedArtisan(
      `phase2c-a-${suffix}@example.com`,
      'Artisan A'
    );
    const artisanB = await makeApprovedArtisan(
      `phase2c-b-${suffix}@example.com`,
      'Artisan B'
    );

    // 5. Approved artisan product creation
    const createA = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me/products', {
      token: artisanA.accessToken,
      body: {
        category_id: categoryId,
        name: `Handwoven Scarf ${suffix}`,
        description: 'A handwoven scarf',
        base_price_etb: 250.5,
        materials: ['cotton'],
        origin_region: 'Addis Ababa',
      },
    });
    assert.strictEqual(createA.status, 201);
    const productAId = createA.json.data.product.id as string;
    assert.strictEqual(createA.json.data.product.status, 'draft');
    assert.strictEqual(createA.json.data.product.default_variant.price_etb, 250.5);
    assert.strictEqual(createA.json.data.product.default_variant.is_default, true);
    pass('Approved artisan creates draft product with Standard variant');

    const slugSeed = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me/products', {
      token: artisanA.accessToken,
      body: {
        category_id: categoryId,
        name: `Slug Seed ${suffix}`,
        slug: `conflict-slug-${suffix}`,
        description: 'Slug seed',
        base_price_etb: 10,
        origin_region: 'Addis Ababa',
      },
    });
    assert.strictEqual(slugSeed.status, 201);

    const duplicateSlugCreate = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me/products', {
      token: artisanA.accessToken,
      body: {
        category_id: categoryId,
        name: `Slug Duplicate ${suffix}`,
        slug: `conflict-slug-${suffix}`,
        description: 'Slug duplicate',
        base_price_etb: 10,
        origin_region: 'Addis Ababa',
      },
    });
    assert.strictEqual(duplicateSlugCreate.status, 409);
    assert.strictEqual(duplicateSlugCreate.json.error.code, 'SLUG_CONFLICT');
    pass('Explicit slug conflict returns 409 on create');

    const duplicateSlugUpdate = await apiRequest(baseUrl, 'PATCH', `/api/v1/artisans/me/products/${productAId}`, {
      token: artisanA.accessToken,
      body: { slug: `conflict-slug-${suffix}` },
    });
    assert.strictEqual(duplicateSlugUpdate.status, 409);
    assert.strictEqual(duplicateSlugUpdate.json.error.code, 'SLUG_CONFLICT');
    pass('Explicit slug conflict returns 409 on update');

    // 6. Invalid category
    const invalidCategory = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me/products', {
      token: artisanA.accessToken,
      body: {
        category_id: '00000000-0000-0000-0000-000000000000',
        name: 'Bad Category Product',
        description: 'Desc',
        base_price_etb: 10,
        origin_region: 'Addis Ababa',
      },
    });
    assert.strictEqual(invalidCategory.status, 400);
    pass('Invalid category returns 400');

    // 7. Invalid price
    const invalidPrice = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me/products', {
      token: artisanA.accessToken,
      body: {
        category_id: categoryId,
        name: 'Bad Price Product',
        description: 'Desc',
        base_price_etb: -5,
        origin_region: 'Addis Ababa',
      },
    });
    assert.strictEqual(invalidPrice.status, 400);
    pass('Invalid price returns 400');

    // 8. Invalid required fields
    const missingFields = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me/products', {
      token: artisanA.accessToken,
      body: {
        category_id: categoryId,
        name: 'X',
      },
    });
    assert.strictEqual(missingFields.status, 400);
    pass('Missing required fields returns 400');

    // 9. Protected field injection
    const protectedAttempt = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me/products', {
      token: artisanA.accessToken,
      body: {
        category_id: categoryId,
        name: 'Protected Product',
        description: 'Desc',
        base_price_etb: 10,
        origin_region: 'Addis Ababa',
        status: 'published',
      },
    });
    assert.strictEqual(protectedAttempt.status, 403);
    pass('Protected field injection returns 403');

    // 10. Cross-artisan access
    const crossGet = await apiRequest(baseUrl, 'GET', `/api/v1/artisans/me/products/${productAId}`, {
      token: artisanB.accessToken,
    });
    assert.strictEqual(crossGet.status, 404);
    pass('Artisan B cannot get Artisan A product');

    const crossPatch = await apiRequest(baseUrl, 'PATCH', `/api/v1/artisans/me/products/${productAId}`, {
      token: artisanB.accessToken,
      body: { description: 'Hacked' },
    });
    assert.strictEqual(crossPatch.status, 404);
    pass('Artisan B cannot update Artisan A product');

    const crossSubmit = await apiRequest(baseUrl, 'POST', `/api/v1/artisans/me/products/${productAId}/submit`, {
      token: artisanB.accessToken,
    });
    assert.strictEqual(crossSubmit.status, 404);
    pass('Artisan B cannot submit Artisan A product');

    // 11. Draft editing
    const draftEdit = await apiRequest(baseUrl, 'PATCH', `/api/v1/artisans/me/products/${productAId}`, {
      token: artisanA.accessToken,
      body: { description: 'Updated description', base_price_etb: 300 },
    });
    assert.strictEqual(draftEdit.status, 200);
    assert.strictEqual(draftEdit.json.data.product.description, 'Updated description');
    assert.strictEqual(draftEdit.json.data.product.base_price_etb, 300);
    assert.strictEqual(draftEdit.json.data.product.default_variant.price_etb, 300);
    pass('Draft editing updates default variant price');

    // 12. Submit for review
    const submitA = await apiRequest(baseUrl, 'POST', `/api/v1/artisans/me/products/${productAId}/submit`, {
      token: artisanA.accessToken,
    });
    assert.strictEqual(submitA.status, 200);
    assert.strictEqual(submitA.json.data.product.status, 'pending');
    pass('Draft submits to pending');

    // 13. Pending editing rejection
    const pendingEdit = await apiRequest(baseUrl, 'PATCH', `/api/v1/artisans/me/products/${productAId}`, {
      token: artisanA.accessToken,
      body: { description: 'Should fail' },
    });
    assert.strictEqual(pendingEdit.status, 409);
    pass('Pending product editing returns 409');

    // 14. Duplicate submission
    const duplicateSubmit = await apiRequest(baseUrl, 'POST', `/api/v1/artisans/me/products/${productAId}/submit`, {
      token: artisanA.accessToken,
    });
    assert.strictEqual(duplicateSubmit.status, 409);
    pass('Duplicate submission returns 409');

    // Rejected product flow
    await directClient.query(
      `UPDATE public.products SET status = 'rejected', rejection_reason = 'Needs fixes' WHERE id = $1`,
      [productAId]
    );
    const rejectedGet = await apiRequest(baseUrl, 'GET', `/api/v1/artisans/me/products/${productAId}`, {
      token: artisanA.accessToken,
    });
    assert.strictEqual(rejectedGet.json.data.product.status, 'rejected');

    // 15. Rejected editing
    const rejectedEdit = await apiRequest(baseUrl, 'PATCH', `/api/v1/artisans/me/products/${productAId}`, {
      token: artisanA.accessToken,
      body: { description: 'Fixed description' },
    });
    assert.strictEqual(rejectedEdit.status, 200);
    pass('Rejected product can be edited');

    // Resubmission
    const resubmit = await apiRequest(baseUrl, 'POST', `/api/v1/artisans/me/products/${productAId}/submit`, {
      token: artisanA.accessToken,
    });
    assert.strictEqual(resubmit.status, 200);
    assert.strictEqual(resubmit.json.data.product.status, 'pending');
    pass('Rejected product resubmits to pending');

    // 16. Archiving
    // Create another product for archiving
    const createB = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me/products', {
      token: artisanA.accessToken,
      body: {
        category_id: categoryId,
        name: `Archive Product ${suffix}`,
        description: 'Archive me',
        base_price_etb: 50,
        origin_region: 'Addis Ababa',
      },
    });
    assert.strictEqual(createB.status, 201);
    const archiveId = createB.json.data.product.id as string;

    const archiveDraft = await apiRequest(baseUrl, 'PATCH', `/api/v1/artisans/me/products/${archiveId}/archive`, {
      token: artisanA.accessToken,
    });
    assert.strictEqual(archiveDraft.status, 200);
    assert.strictEqual(archiveDraft.json.data.product.status, 'archived');
    pass('Draft product can be archived');

    // Invalid archive transition on pending
    const invalidArchive = await apiRequest(baseUrl, 'PATCH', `/api/v1/artisans/me/products/${productAId}/archive`, {
      token: artisanA.accessToken,
    });
    assert.strictEqual(invalidArchive.status, 409);
    pass('Pending product cannot be archived');

    // Published can be archived (simulate published)
    await directClient.query(
      `UPDATE public.products SET status = 'published', published_at = now() WHERE id = $1`,
      [archiveId]
    );
    // archiveId already archived; create another
    const createC = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me/products', {
      token: artisanA.accessToken,
      body: {
        category_id: categoryId,
        name: `Published Archive ${suffix}`,
        description: 'Publish archive',
        base_price_etb: 75,
        origin_region: 'Addis Ababa',
      },
    });
    const publishedArchiveId = createC.json.data.product.id as string;
    await directClient.query(
      `UPDATE public.products SET status = 'published', published_at = now() WHERE id = $1`,
      [publishedArchiveId]
    );
    const archivePublished = await apiRequest(baseUrl, 'PATCH', `/api/v1/artisans/me/products/${publishedArchiveId}/archive`, {
      token: artisanA.accessToken,
    });
    assert.strictEqual(archivePublished.status, 200);
    assert.strictEqual(archivePublished.json.data.product.status, 'archived');
    pass('Published product can be archived');

    // 17. Pagination
    const page1 = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me/products?page=1&limit=1', {
      token: artisanA.accessToken,
    });
    assert.strictEqual(page1.status, 200);
    assert.strictEqual(page1.json.data.products.length, 1);
    assert.ok(page1.json.data.pagination.total >= 1);
    pass('Product pagination works');

    // 18. Invalid lifecycle transition: archive already archived
    const archiveAgain = await apiRequest(baseUrl, "PATCH", `/api/v1/artisans/me/products/${publishedArchiveId}/archive`, {
      token: artisanA.accessToken,
    });
    assert.strictEqual(archiveAgain.status, 409);
    pass('Already archived product cannot be archived again');

    console.log('\\nAll Phase 2C Artisan Products API tests passed cleanly!');
  } finally {
    for (const userId of createdUserIds) {
      await directClient
        .query(
          `DELETE FROM public.products WHERE artisan_profile_id IN (SELECT id FROM public.artisan_profiles WHERE user_id = $1)`,
          [userId]
        )
        .catch(() => {});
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
  runPhase2cArtisanProductsTests(true).catch((err) => {
    console.error('Phase 2C Artisan Products API test suite failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}