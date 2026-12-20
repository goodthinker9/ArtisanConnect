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

export async function runPhase2cAdminProductModerationTests(closePool = false): Promise<void> {
  const suffix = crypto.randomBytes(4).toString('hex');
  const createdUserIds: string[] = [];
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

    const categoryRes = await directClient.query<{ id: string }>(
      `SELECT id FROM public.categories WHERE is_active = TRUE ORDER BY display_order, name LIMIT 1`
    );
    const categoryId = categoryRes.rows[0].id;

    const adminUser = await createAndSignInSupabaseUser(
      `phase2c-adminmod-admin-${suffix}@example.com`,
      'Admin Moderator'
    );
    createdUserIds.push(adminUser.id);
    await directClient.query(`UPDATE public.users SET role = 'admin' WHERE id = $1`, [adminUser.id]);

    const customerUser = await createAndSignInSupabaseUser(
      `phase2c-adminmod-cust-${suffix}@example.com`,
      'Customer User'
    );
    createdUserIds.push(customerUser.id);

    const artisanUser = await createAndSignInSupabaseUser(
      `phase2c-adminmod-artisan-${suffix}@example.com`,
      'Artisan User'
    );
    createdUserIds.push(artisanUser.id);

    const makeApprovedArtisan = async (user: { id: string; accessToken: string }, label: string) => {
      const profileRes = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me', {
        token: user.accessToken,
        body: {
          business_name: `${label} ${suffix}`,
          slug: `${label.toLowerCase().replace(/\s+/g, '-')}-${suffix}-${crypto.randomBytes(2).toString('hex')}`,
          craft_specialty: 'Weaving',
          region: 'Addis Ababa',
          city: 'Bole',
        },
      });
      assert.strictEqual(profileRes.status, 201, JSON.stringify(profileRes.json));
      await directClient.query(`UPDATE public.users SET role = 'artisan' WHERE id = $1`, [user.id]);
      await directClient.query(
        `UPDATE public.artisan_profiles SET verification_status = 'approved', verified_at = now() WHERE user_id = $1`,
        [user.id]
      );
    };

    await makeApprovedArtisan(artisanUser, 'Artisan');

    const createPendingProduct = async (token: string, name: string) => {
      const createRes = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me/products', {
        token,
        body: {
          category_id: categoryId,
          name,
          description: 'Pending moderation product',
          base_price_etb: 100,
          origin_region: 'Addis Ababa',
          stock_quantity: 5,
        },
      });
      assert.strictEqual(createRes.status, 201, JSON.stringify(createRes.json));
      const productId = createRes.json.data.product.id as string;
      await directClient.query(
        `INSERT INTO public.product_images (product_id, storage_bucket, storage_path, alt_text, display_order, is_primary)
         VALUES ($1, 'product-images', $2, $3, 0, TRUE)`,
        [productId, `test/${productId}/seed.jpg`, name]
      );
      const submitRes = await apiRequest(baseUrl, 'POST', `/api/v1/artisans/me/products/${productId}/submit`, {
        token,
      });
      assert.strictEqual(submitRes.status, 200, JSON.stringify(submitRes.json));
      assert.strictEqual(submitRes.json.data.product.status, 'pending');
      return productId;
    };

    // 1. Unauthenticated access
    const unauthList = await apiRequest(baseUrl, 'GET', '/api/v1/admin/products');
    assert.strictEqual(unauthList.status, 401);
    pass('Unauthenticated admin product list returns 401');

    // 2. Customer access denied
    const customerList = await apiRequest(baseUrl, 'GET', '/api/v1/admin/products', {
      token: customerUser.accessToken,
    });
    assert.strictEqual(customerList.status, 403);
    pass('Customer admin product list returns 403');

    // 3. Artisan access denied
    const artisanList = await apiRequest(baseUrl, 'GET', '/api/v1/admin/products', {
      token: artisanUser.accessToken,
    });
    assert.strictEqual(artisanList.status, 403);
    pass('Artisan admin product list returns 403');

    // 4. Admin list
    const adminList = await apiRequest(baseUrl, 'GET', '/api/v1/admin/products', {
      token: adminUser.accessToken,
    });
    assert.strictEqual(adminList.status, 200);
    assert.ok(Array.isArray(adminList.json.data.products));
    assert.ok(adminList.json.data.pagination);
    pass('Admin product list returns 200');

    // 5. Invalid query
    const invalidQuery = await apiRequest(baseUrl, 'GET', '/api/v1/admin/products?limit=0', {
      token: adminUser.accessToken,
    });
    assert.strictEqual(invalidQuery.status, 400);
    pass('Invalid admin product query returns 400');

    const productId = await createPendingProduct(artisanUser.accessToken, `Moderate Me ${suffix}`);

    const detailOptionRes = await directClient.query<{ id: string }>(
      `INSERT INTO public.product_options (product_id, name, is_required, display_order)
       VALUES ($1, 'Size', TRUE, 0)
       RETURNING id`,
      [productId]
    );
    const detailOptionId = detailOptionRes.rows[0].id;
    await directClient.query(
      `INSERT INTO public.product_option_values (option_id, value, display_order)
       VALUES ($1, 'Medium', 0)`,
      [detailOptionId]
    );

    // 6. Status filter
    const filtered = await apiRequest(baseUrl, 'GET', '/api/v1/admin/products?status=pending', {
      token: adminUser.accessToken,
    });
    assert.strictEqual(filtered.status, 200);
    assert.ok(filtered.json.data.products.some((p: any) => p.id === productId));
    pass('Admin product status filter works');

    // 7. Search
    const searched = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/admin/products?search=${encodeURIComponent('Moderate Me')}`,
      { token: adminUser.accessToken }
    );
    assert.strictEqual(searched.status, 200);
    assert.ok(searched.json.data.products.some((p: any) => p.id === productId));
    pass('Admin product search works');

    // 8. Detail
    const detail = await apiRequest(baseUrl, 'GET', `/api/v1/admin/products/${productId}`, {
      token: adminUser.accessToken,
    });
    assert.strictEqual(detail.status, 200);
    assert.strictEqual(detail.json.data.product.id, productId);
    assert.strictEqual(detail.json.data.product.status, 'pending');
    assert.ok(detail.json.data.product.artisan);
    assert.ok(Array.isArray(detail.json.data.product.images));
    assert.ok(Array.isArray(detail.json.data.product.options));
    assert.strictEqual(detail.json.data.product.options.length, 1);
    assert.strictEqual(detail.json.data.product.options[0].values.length, 1);
    assert.ok(Array.isArray(detail.json.data.product.variants));
    assert.ok(Array.isArray(detail.json.data.product.moderation_history));
    pass('Admin product detail returns 200');

    // 9. Nonexistent detail
    const missingDetail = await apiRequest(
      baseUrl,
      'GET',
      '/api/v1/admin/products/00000000-0000-4000-8000-000000000000',
      { token: adminUser.accessToken }
    );
    assert.strictEqual(missingDetail.status, 404);
    pass('Nonexistent admin product detail returns 404');

    // 10. Invalid UUID
    const invalidUuid = await apiRequest(baseUrl, 'GET', '/api/v1/admin/products/not-a-uuid', {
      token: adminUser.accessToken,
    });
    assert.strictEqual(invalidUuid.status, 400);
    pass('Invalid admin product UUID returns 400');

    // 11. Successful approval
    const approveRes = await apiRequest(baseUrl, 'POST', `/api/v1/admin/products/${productId}/approve`, {
      token: adminUser.accessToken,
      body: {},
    });
    assert.strictEqual(approveRes.status, 200, JSON.stringify(approveRes.json));
    assert.strictEqual(approveRes.json.data.product.status, 'published');
    assert.ok(approveRes.json.data.product.published_at);
    assert.strictEqual(approveRes.json.data.product.rejection_reason, null);
    assert.strictEqual(approveRes.json.data.product.moderation_history.length, 1);
    assert.strictEqual(approveRes.json.data.product.moderation_history[0].decision, 'approved');
    assert.strictEqual(approveRes.json.data.product.moderation_history[0].previous_status, 'pending');
    assert.strictEqual(approveRes.json.data.product.moderation_history[0].reviewer_id, adminUser.id);
    pass('Admin product approval succeeds');

    // 12. Duplicate approval
    const duplicateApprove = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/products/${productId}/approve`,
      { token: adminUser.accessToken, body: {} }
    );
    assert.strictEqual(duplicateApprove.status, 409);
    assert.strictEqual(duplicateApprove.json.error.code, 'INVALID_STATUS_TRANSITION');
    pass('Duplicate product approval returns 409');

    // 13. Reject after approval is invalid
    const rejectPublished = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/products/${productId}/reject`,
      { token: adminUser.accessToken, body: { rejection_reason: 'Too late' } }
    );
    assert.strictEqual(rejectPublished.status, 409);
    pass('Rejecting a published product returns 409');

    // 14. Successful rejection
    const rejectProductId = await createPendingProduct(artisanUser.accessToken, `Reject Me ${suffix}`);
    const rejectRes = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/products/${rejectProductId}/reject`,
      {
        token: adminUser.accessToken,
        body: { rejection_reason: 'Images do not match product', review_notes: 'Please upload clearer photos' },
      }
    );
    assert.strictEqual(rejectRes.status, 200, JSON.stringify(rejectRes.json));
    assert.strictEqual(rejectRes.json.data.product.status, 'rejected');
    assert.strictEqual(rejectRes.json.data.product.rejection_reason, 'Images do not match product');
    assert.strictEqual(rejectRes.json.data.product.moderation_history.length, 1);
    assert.strictEqual(rejectRes.json.data.product.moderation_history[0].decision, 'rejected');
    assert.strictEqual(rejectRes.json.data.product.moderation_history[0].rejection_reason, 'Images do not match product');
    pass('Admin product rejection succeeds');

    // 15. Duplicate rejection
    const duplicateReject = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/products/${rejectProductId}/reject`,
      { token: adminUser.accessToken, body: { rejection_reason: 'Again' } }
    );
    assert.strictEqual(duplicateReject.status, 409);
    pass('Duplicate product rejection returns 409');

    // 16. Approving a rejected product is invalid through admin endpoint
    const approveRejected = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/products/${rejectProductId}/approve`,
      { token: adminUser.accessToken, body: {} }
    );
    assert.strictEqual(approveRejected.status, 409);
    pass('Approving a rejected product returns 409');

    // 16b. Batched multi-product list isolation, empty children, and empty-page safety
    const bareProductId = await createPendingProduct(
      artisanUser.accessToken,
      `Bare Product ${suffix}`
    );

    const batchedListRes = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/admin/products?search=${encodeURIComponent(suffix)}&limit=20`,
      { token: adminUser.accessToken }
    );
    assert.strictEqual(batchedListRes.status, 200);
    const listedProducts = batchedListRes.json.data.products as any[];
    assert.ok(listedProducts.length >= 3, 'Expected at least 3 products in batched list');

    const listedPublished = listedProducts.find((p) => p.id === productId);
    const listedRejected = listedProducts.find((p) => p.id === rejectProductId);
    const listedBare = listedProducts.find((p) => p.id === bareProductId);
    assert.ok(listedPublished && listedRejected && listedBare);

    assert.strictEqual(listedPublished.options.length, 1);
    assert.strictEqual(listedPublished.options[0].values.length, 1);
    assert.strictEqual(listedPublished.moderation_history.length, 1);
    assert.strictEqual(listedPublished.moderation_history[0].decision, 'approved');
    assert.strictEqual(listedPublished.images.length, 1);
    assert.ok(listedPublished.default_variant);

    assert.strictEqual(listedRejected.options.length, 0);
    assert.strictEqual(listedRejected.moderation_history.length, 1);
    assert.strictEqual(listedRejected.moderation_history[0].decision, 'rejected');
    assert.strictEqual(listedRejected.images.length, 1);

    assert.strictEqual(listedBare.options.length, 0);
    assert.strictEqual(listedBare.moderation_history.length, 0);
    assert.strictEqual(listedBare.images.length, 1);
    assert.strictEqual(listedBare.images[0].alt_text, `Bare Product ${suffix}`);

    const emptySearchRes = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/admin/products?search=${encodeURIComponent(`no-match-${suffix}-xyz`)}`,
      { token: adminUser.accessToken }
    );
    assert.strictEqual(emptySearchRes.status, 200);
    assert.deepStrictEqual(emptySearchRes.json.data.products, []);
    assert.strictEqual(emptySearchRes.json.data.pagination.total, 0);
    pass('Batched multi-product admin list isolates child records and handles empty pages');

    // 17. Self-review prevention
    const selfAdmin = await createAndSignInSupabaseUser(
      `phase2c-adminmod-self-${suffix}@example.com`,
      'Self Admin'
    );
    createdUserIds.push(selfAdmin.id);
    await directClient.query(`UPDATE public.users SET role = 'admin' WHERE id = $1`, [selfAdmin.id]);
    const selfProfileRes = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me', {
      token: selfAdmin.accessToken,
      body: {
        business_name: `Self Shop ${suffix}`,
        slug: `self-shop-${suffix}-${crypto.randomBytes(2).toString('hex')}`,
        craft_specialty: 'Weaving',
        region: 'Addis Ababa',
        city: 'Bole',
      },
    });
    assert.strictEqual(selfProfileRes.status, 201);
    await directClient.query(
      `UPDATE public.artisan_profiles SET verification_status = 'approved', verified_at = now() WHERE user_id = $1`,
      [selfAdmin.id]
    );
    const selfProductId = await createPendingProduct(selfAdmin.accessToken, `Self Product ${suffix}`);
    const selfApprove = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/products/${selfProductId}/approve`,
      { token: selfAdmin.accessToken, body: {} }
    );
    assert.strictEqual(selfApprove.status, 403);
    assert.strictEqual(selfApprove.json.error.code, 'SELF_REVIEW_NOT_ALLOWED');
    pass('Self-review is prevented for product moderation');

    // 18. Inactive owner
    const inactiveArtisan = await createAndSignInSupabaseUser(
      `phase2c-adminmod-inactive-${suffix}@example.com`,
      'Inactive Artisan'
    );
    createdUserIds.push(inactiveArtisan.id);
    await makeApprovedArtisan(inactiveArtisan, 'Inactive');
    const inactiveProductId = await createPendingProduct(inactiveArtisan.accessToken, `Inactive Product ${suffix}`);
    await directClient.query(`UPDATE public.users SET account_status = 'suspended' WHERE id = $1`, [inactiveArtisan.id]);
    const inactiveApprove = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/products/${inactiveProductId}/approve`,
      { token: adminUser.accessToken, body: {} }
    );
    assert.strictEqual(inactiveApprove.status, 409);
    assert.strictEqual(inactiveApprove.json.error.code, 'ARTISAN_NOT_ELIGIBLE');
    pass('Inactive product owner approval returns 409');

    // Rejection remains allowed for an ineligible artisan's pending product.
    const inactiveReject = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/products/${inactiveProductId}/reject`,
      { token: adminUser.accessToken, body: { rejection_reason: 'Rejected while suspended' } }
    );
    assert.strictEqual(inactiveReject.status, 200, JSON.stringify(inactiveReject.json));
    assert.strictEqual(inactiveReject.json.data.product.status, 'rejected');
    pass('Pending product of ineligible artisan can be rejected');

    // 19. Concurrent moderation
    const concurrentProductId = await createPendingProduct(artisanUser.accessToken, `Concurrent Product ${suffix}`);
    const [first, second] = await Promise.all([
      apiRequest(baseUrl, 'POST', `/api/v1/admin/products/${concurrentProductId}/approve`, {
        token: adminUser.accessToken,
        body: {},
      }),
      apiRequest(baseUrl, 'POST', `/api/v1/admin/products/${concurrentProductId}/approve`, {
        token: adminUser.accessToken,
        body: {},
      }),
    ]);
    const statuses = [first.status, second.status].sort();
    assert.deepStrictEqual(statuses, [200, 409]);
    pass('Concurrent product moderation is serialized');

    // 20. Invalid bodies
    const unknownField = await apiRequest(baseUrl, 'POST', `/api/v1/admin/products/${concurrentProductId}/approve`, {
      token: adminUser.accessToken,
      body: { unexpected: true },
    });
    assert.strictEqual(unknownField.status, 400);
    pass('Unknown approval field returns 400');

    const missingReason = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/products/${rejectProductId}/reject`,
      { token: adminUser.accessToken, body: {} }
    );
    // Already rejected, so this may return 409 before body validation? Route validates body first.
    assert.strictEqual(missingReason.status, 400);
    pass('Missing rejection reason returns 400');

    const tooLongReason = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/products/${concurrentProductId}/reject`,
      { token: adminUser.accessToken, body: { rejection_reason: 'a'.repeat(2001) } }
    );
    assert.strictEqual(tooLongReason.status, 400);
    pass('Over-long rejection reason returns 400');

    // 21. Transaction rollback after simulated history insert failure
    {
      const rollbackProductId = await createPendingProduct(artisanUser.accessToken, `Rollback Product ${suffix}`);
      const originalConnect = pool.connect.bind(pool);
      const originalConsoleError = console.error;
      console.error = () => {};
      pool.connect = (async () => {
        const client = await originalConnect();
        const originalQuery = client.query.bind(client);
        client.query = (async (sql: any, params?: any) => {
          if (typeof sql === 'string' && sql.includes('INSERT INTO public.product_moderation_reviews')) {
            throw new Error('simulated moderation history insert failure');
          }
          return originalQuery(sql, params);
        }) as any;
        return client;
      }) as any;

      let status = 0;
      let code: string | undefined;
      try {
        const res = await apiRequest(baseUrl, 'POST', `/api/v1/admin/products/${rollbackProductId}/approve`, {
          token: adminUser.accessToken,
          body: {},
        });
        status = res.status;
        code = res.json.error?.code;
      } finally {
        pool.connect = originalConnect as any;
        console.error = originalConsoleError;
      }

      assert.strictEqual(status, 500);
      assert.strictEqual(code, 'DATABASE_ERROR');

      const after = await directClient.query<{ status: string }>(
        `SELECT status FROM public.products WHERE id = $1`,
        [rollbackProductId]
      );
      assert.strictEqual(after.rows[0].status, 'pending');
      const historyCount = await directClient.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM public.product_moderation_reviews WHERE product_id = $1`,
        [rollbackProductId]
      );
      assert.strictEqual(historyCount.rows[0].count, '0');
      pass('Transaction rolls back after simulated moderation failure');
    }

    assert.strictEqual(
      pgQueryWarnings.length,
      0,
      `Expected no pg concurrent query warnings, saw: ${pgQueryWarnings.join('; ')}`
    );
    pass('No pg concurrent client.query() warnings emitted');

    console.log('\\nAll Phase 2C Admin Product Moderation API tests passed cleanly!');
  } finally {
    process.off('warning', onWarning);
    for (const userId of createdUserIds) {
      await directClient
        .query(
          `DELETE FROM public.product_moderation_reviews WHERE product_id IN (SELECT id FROM public.products WHERE artisan_profile_id IN (SELECT id FROM public.artisan_profiles WHERE user_id = $1))`,
          [userId]
        )
        .catch(() => {});
      await directClient
        .query(
          `DELETE FROM public.products WHERE artisan_profile_id IN (SELECT id FROM public.artisan_profiles WHERE user_id = $1)`,
          [userId]
        )
        .catch(() => {});
      await directClient
        .query('DELETE FROM public.artisan_profiles WHERE user_id = $1', [userId])
        .catch(() => {});
      await directClient
        .query('DELETE FROM public.users WHERE id = $1', [userId])
        .catch(() => {});
      await deleteSupabaseUser(userId);
    }
    await directClient.end().catch(() => {});
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    if (closePool) await pool.end().catch(() => {});
  }
}

if (require.main === module) {
  runPhase2cAdminProductModerationTests(true).catch((err) => {
    console.error('Phase 2C Admin Product Moderation API test suite failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}