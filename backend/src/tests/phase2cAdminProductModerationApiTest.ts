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

    const getProductNotifications = async (productId: string) => {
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
         WHERE related_entity_type = 'product' AND related_entity_id = $1::uuid
         ORDER BY created_at ASC, id ASC`,
        [productId]
      );
      return res.rows;
    };

    const getOtherRecipientProductNotificationCount = async (
      productId: string,
      excludedRecipientId: string
    ): Promise<number> => {
      const res = await directClient.query<{ c: string }>(
        `SELECT COUNT(*)::text AS c
         FROM public.notifications
         WHERE related_entity_type = 'product'
           AND related_entity_id = $1::uuid
           AND recipient_user_id <> $2::uuid`,
        [productId, excludedRecipientId]
      );
      return Number(res.rows[0].c);
    };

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

    const otherArtisanUser = await createAndSignInSupabaseUser(
      `phase2c-adminmod-other-${suffix}@example.com`,
      'Other Artisan User'
    );
    createdUserIds.push(otherArtisanUser.id);
    await makeApprovedArtisan(otherArtisanUser, 'Other');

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
      const patchedClients = new Map<any, any>();
      console.error = () => {};
      pool.connect = (async () => {
        const client = await originalConnect();
        if (!patchedClients.has(client)) {
          const originalQuery = client.query.bind(client);
          patchedClients.set(client, originalQuery);
          client.query = (async (sql: any, params?: any) => {
            if (typeof sql === 'string' && sql.includes('INSERT INTO public.product_moderation_reviews')) {
              throw new Error('simulated moderation history insert failure');
            }
            return originalQuery(sql, params);
          }) as any;
        }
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
        for (const [client, originalQuery] of patchedClients.entries()) {
          client.query = originalQuery;
        }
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
      assert.strictEqual((await getProductNotifications(rollbackProductId)).length, 0);
      pass('Transaction rolls back after simulated moderation failure');
    }

    // Notification integration checks
    {
      // Approval creates exactly one product_approved notification for the owning artisan.
      const approvedNotifs = await getProductNotifications(productId);
      assert.strictEqual(approvedNotifs.length, 1, 'approval must create exactly one notification');
      const approvedNotif = approvedNotifs[0];
      assert.strictEqual(approvedNotif.notification_type, 'product_approved');
      assert.strictEqual(approvedNotif.recipient_user_id, artisanUser.id);
      assert.strictEqual(approvedNotif.related_entity_type, 'product');
      assert.strictEqual(approvedNotif.related_entity_id, productId);
      assert.strictEqual(approvedNotif.metadata.product_id, productId);
      assert.strictEqual(approvedNotif.metadata.status, 'published');
      assert.deepStrictEqual(
        Object.keys(approvedNotif.metadata).sort(),
        ['product_id', 'product_name', 'status']
      );
      assert.strictEqual(
        await getOtherRecipientProductNotificationCount(productId, artisanUser.id),
        0,
        'only the product-owning artisan may receive the notification'
      );
      const approvedSerialized = JSON.stringify(approvedNotif);
      assert.ok(!approvedSerialized.includes(adminUser.id));
      assert.ok(!approvedSerialized.includes(adminUser.email));
      assert.ok(!approvedSerialized.includes(artisanUser.email));
      assert.ok(!approvedSerialized.includes('review_notes'));

      // Rejection creates exactly one product_rejected notification and hides private moderation details.
      const rejectedNotifs = await getProductNotifications(rejectProductId);
      assert.strictEqual(rejectedNotifs.length, 1, 'rejection must create exactly one notification');
      assert.strictEqual(rejectedNotifs[0].notification_type, 'product_rejected');
      assert.strictEqual(rejectedNotifs[0].recipient_user_id, artisanUser.id);
      assert.strictEqual(rejectedNotifs[0].related_entity_id, rejectProductId);
      assert.strictEqual(rejectedNotifs[0].metadata.status, 'rejected');
      assert.deepStrictEqual(
        Object.keys(rejectedNotifs[0].metadata).sort(),
        ['product_id', 'product_name', 'status']
      );
      assert.strictEqual(
        await getOtherRecipientProductNotificationCount(rejectProductId, artisanUser.id),
        0
      );
      const rejectedSerialized = JSON.stringify(rejectedNotifs[0]);
      assert.ok(!rejectedSerialized.includes('Please upload clearer photos'));
      assert.ok(!rejectedSerialized.includes('Images do not match product'));
      assert.ok(!rejectedSerialized.includes(adminUser.id));
      assert.ok(!rejectedSerialized.includes(adminUser.email));
      assert.ok(!rejectedSerialized.includes('review_notes'));
      assert.ok(!rejectedSerialized.includes('rejection_reason'));

      // Repeated decisions and invalid bodies create no duplicate notifications.
      const invalidProductId = await createPendingProduct(
        artisanUser.accessToken,
        `Invalid Moderation Product ${suffix}`
      );
      const invalidRejectBody = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/admin/products/${invalidProductId}/reject`,
        { token: adminUser.accessToken, body: {} }
      );
      assert.strictEqual(invalidRejectBody.status, 400);
      const invalidApproveBody = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/admin/products/${invalidProductId}/approve`,
        { token: adminUser.accessToken, body: { unexpected: true } }
      );
      assert.strictEqual(invalidApproveBody.status, 400);
      assert.strictEqual((await getProductNotifications(invalidProductId)).length, 0);
      assert.strictEqual((await getProductNotifications(selfProductId)).length, 0);
      assert.strictEqual((await getProductNotifications(bareProductId)).length, 0);
      assert.strictEqual((await getProductNotifications(productId)).length, 1);
      assert.strictEqual((await getProductNotifications(rejectProductId)).length, 1);

      // Concurrent moderation creates one notification for the single successful decision.
      const concurrentNotifs = await getProductNotifications(concurrentProductId);
      assert.strictEqual(concurrentNotifs.length, 1);
      assert.strictEqual(concurrentNotifs[0].notification_type, 'product_approved');
      assert.strictEqual(concurrentNotifs[0].recipient_user_id, artisanUser.id);

      // Successful rejection of an ineligible artisan's product still notifies the owner once.
      const inactiveNotifs = await getProductNotifications(inactiveProductId);
      assert.strictEqual(inactiveNotifs.length, 1);
      assert.strictEqual(inactiveNotifs[0].notification_type, 'product_rejected');
      assert.strictEqual(inactiveNotifs[0].recipient_user_id, inactiveArtisan.id);
      assert.ok(!inactiveNotifs.some((n) => n.notification_type === 'product_approved'));

      // Product edits and resubmissions do not create decision notifications.
      // A new genuine decision after resubmission uses the database idempotency key rule.
      const flowProductId = await createPendingProduct(
        artisanUser.accessToken,
        `Flow Moderation Product ${suffix}`
      );
      assert.strictEqual((await getProductNotifications(flowProductId)).length, 0);
      const flowRejectOne = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/admin/products/${flowProductId}/reject`,
        {
          token: adminUser.accessToken,
          body: {
            rejection_reason: 'Private internal rejection reason one',
            review_notes: 'Admin-only private note one',
          },
        }
      );
      assert.strictEqual(flowRejectOne.status, 200);
      const afterFlowRejectOne = await getProductNotifications(flowProductId);
      assert.strictEqual(afterFlowRejectOne.length, 1);
      assert.strictEqual(afterFlowRejectOne[0].notification_type, 'product_rejected');
      assert.ok(!JSON.stringify(afterFlowRejectOne[0]).includes('Admin-only private note one'));
      assert.ok(!JSON.stringify(afterFlowRejectOne[0]).includes('Private internal rejection reason one'));

      const flowEdit = await apiRequest(
        baseUrl,
        'PATCH',
        `/api/v1/artisans/me/products/${flowProductId}`,
        { token: artisanUser.accessToken, body: { description: 'Edited after rejection' } }
      );
      assert.strictEqual(flowEdit.status, 200);
      assert.strictEqual((await getProductNotifications(flowProductId)).length, 1);

      const flowResubmitOne = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/products/${flowProductId}/submit`,
        { token: artisanUser.accessToken }
      );
      assert.strictEqual(flowResubmitOne.status, 200);
      assert.strictEqual(flowResubmitOne.json.data.product.status, 'pending');
      assert.strictEqual((await getProductNotifications(flowProductId)).length, 1);

      const flowRejectTwo = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/admin/products/${flowProductId}/reject`,
        {
          token: adminUser.accessToken,
          body: { rejection_reason: 'Second genuine rejection reason' },
        }
      );
      assert.strictEqual(flowRejectTwo.status, 200);
      const afterFlowRejectTwo = await getProductNotifications(flowProductId);
      assert.strictEqual(
        afterFlowRejectTwo.length,
        2,
        'a new decision after resubmission must create a new notification'
      );
      assert.ok(afterFlowRejectTwo.every((n) => n.notification_type === 'product_rejected'));
      assert.notStrictEqual(afterFlowRejectTwo[0].id, afterFlowRejectTwo[1].id);
      assert.notStrictEqual(
        afterFlowRejectTwo[0].idempotency_key,
        afterFlowRejectTwo[1].idempotency_key
      );

      const flowResubmitTwo = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/artisans/me/products/${flowProductId}/submit`,
        { token: artisanUser.accessToken }
      );
      assert.strictEqual(flowResubmitTwo.status, 200);
      assert.strictEqual((await getProductNotifications(flowProductId)).length, 2);
      const flowApprove = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/admin/products/${flowProductId}/approve`,
        { token: adminUser.accessToken, body: {} }
      );
      assert.strictEqual(flowApprove.status, 200);
      const afterFlowApprove = await getProductNotifications(flowProductId);
      assert.strictEqual(afterFlowApprove.length, 3);
      assert.strictEqual(
        afterFlowApprove.filter((n) => n.notification_type === 'product_approved').length,
        1
      );
      assert.strictEqual(
        afterFlowApprove.filter((n) => n.notification_type === 'product_rejected').length,
        2
      );
      assert.strictEqual(
        await getOtherRecipientProductNotificationCount(flowProductId, artisanUser.id),
        0
      );

      // Notification access is scoped to the owning artisan.
      const ownerList = await apiRequest(baseUrl, 'GET', '/api/v1/notifications?limit=100', {
        token: artisanUser.accessToken,
      });
      assert.strictEqual(ownerList.status, 200);
      assert.ok(
        (ownerList.json.data.notifications as Array<Record<string, any>>).some(
          (n) => n.id === approvedNotif.id
        )
      );
      for (const token of [
        otherArtisanUser.accessToken,
        customerUser.accessToken,
        adminUser.accessToken,
      ]) {
        const res = await apiRequest(baseUrl, 'GET', '/api/v1/notifications?limit=100', { token });
        assert.strictEqual(res.status, 200);
        assert.ok(
          !(res.json.data.notifications as Array<Record<string, any>>).some(
            (n) => n.id === approvedNotif.id
          ),
          'other artisans, customers, and admins must not see this notification'
        );
      }
      const crossMarkRead = await apiRequest(
        baseUrl,
        'PATCH',
        `/api/v1/notifications/${approvedNotif.id}/read`,
        { token: otherArtisanUser.accessToken }
      );
      assert.strictEqual(crossMarkRead.status, 404);

      // Notification insertion failure must not roll back the successful moderation decision.
      const notifyFailProductId = await createPendingProduct(
        artisanUser.accessToken,
        `Notify Fail Product ${suffix}`
      );
      const failTriggerName = `trg_test_fail_product_notify_${suffix}`;
      const failFunctionName = `raise_test_fail_product_notify_${suffix}`;
      await directClient.query(
        `CREATE OR REPLACE FUNCTION public.${failFunctionName}()
         RETURNS trigger
         LANGUAGE plpgsql
         AS $fn$
         BEGIN
           IF NEW.recipient_user_id = '${artisanUser.id}'::uuid THEN
             RAISE EXCEPTION 'Injected product notification failure';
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
      let notifyFailRes: { status: number; json: any } | undefined;
      try {
        notifyFailRes = await apiRequest(
          baseUrl,
          'POST',
          `/api/v1/admin/products/${notifyFailProductId}/approve`,
          {
            token: adminUser.accessToken,
            body: { review_notes: 'private moderation note for fail test' },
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
      assert.strictEqual(notifyFailRes!.json.data.product.status, 'published');
      const failProductStatus = await directClient.query<{ status: string }>(
        `SELECT status FROM public.products WHERE id = $1`,
        [notifyFailProductId]
      );
      assert.strictEqual(failProductStatus.rows[0].status, 'published');
      const failReviewCount = await directClient.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM public.product_moderation_reviews WHERE product_id = $1`,
        [notifyFailProductId]
      );
      assert.strictEqual(failReviewCount.rows[0].count, '1');
      assert.strictEqual((await getProductNotifications(notifyFailProductId)).length, 0);
      const failLogsText = capturedFailLogs.join('\n');
      assert.ok(failLogsText.includes('Product moderation notification failed (best-effort)'));
      assert.ok(failLogsText.includes(notifyFailProductId));
      assert.ok(failLogsText.includes('notify_product_moderation_decision'));
      assert.ok(failLogsText.includes('P0001'));
      assert.ok(!failLogsText.includes('private moderation note for fail test'));
      assert.ok(!failLogsText.includes(adminUser.email));
      assert.ok(!failLogsText.includes(adminUser.id));

      pass('Product moderation notification integration, security, and savepoint checks passed');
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
    const cleanupErrors: string[] = [];

    try {
      await directClient.query('BEGIN');
      await directClient.query(
        `DROP TRIGGER IF EXISTS trg_test_fail_product_notify_${suffix} ON public.notifications`
      );
      await directClient.query(
        `DROP FUNCTION IF EXISTS public.raise_test_fail_product_notify_${suffix}()`
      );
      if (createdUserIds.length > 0) {
        await directClient.query(
          'ALTER TABLE public.product_moderation_reviews DISABLE TRIGGER trg_prevent_product_moderation_review_mutation'
        );
        await directClient.query(
          `DELETE FROM public.notifications WHERE recipient_user_id = ANY($1::uuid[])`,
          [createdUserIds]
        );
        await directClient.query(
          `DELETE FROM public.product_moderation_reviews
           WHERE product_id IN (
             SELECT id FROM public.products
             WHERE artisan_profile_id IN (
               SELECT id FROM public.artisan_profiles WHERE user_id = ANY($1::uuid[])
             )
           )`,
          [createdUserIds]
        );
        await directClient.query(
          `DELETE FROM public.products
           WHERE artisan_profile_id IN (
             SELECT id FROM public.artisan_profiles WHERE user_id = ANY($1::uuid[])
           )`,
          [createdUserIds]
        );
        await directClient.query(
          `DELETE FROM public.artisan_profiles WHERE user_id = ANY($1::uuid[])`,
          [createdUserIds]
        );
        await directClient.query(
          `DELETE FROM public.users WHERE id = ANY($1::uuid[])`,
          [createdUserIds]
        );
        await directClient.query(
          'ALTER TABLE public.product_moderation_reviews ENABLE TRIGGER trg_prevent_product_moderation_review_mutation'
        );
      }
      const trigRes = await directClient.query<{ tgenabled: string }>(
        `SELECT tgenabled FROM pg_trigger WHERE tgname = 'trg_prevent_product_moderation_review_mutation'`
      );
      if (trigRes.rows.length === 0 || trigRes.rows[0].tgenabled !== 'O') {
        throw new Error(
          `Moderation review trigger verification failed (tgenabled=${trigRes.rows[0]?.tgenabled ?? 'missing'}).`
        );
      }
      await directClient.query('COMMIT');
    } catch (err) {
      await directClient.query('ROLLBACK').catch(() => {});
      const message = err instanceof Error ? err.message : String(err);
      cleanupErrors.push(message);
      console.error('[CLEANUP ERROR]', message);
    }

    for (const userId of createdUserIds) {
      try {
        await deleteSupabaseUser(userId);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        cleanupErrors.push(`delete auth user ${userId}: ${message}`);
        console.error('[CLEANUP ERROR]', message);
      }
    }

    await directClient.end().catch(() => {});
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    if (closePool) await pool.end().catch(() => {});

    if (cleanupErrors.length > 0) {
      throw new Error('Admin product moderation test cleanup failed: ' + cleanupErrors.join('; '));
    }
  }
}

if (require.main === module) {
  runPhase2cAdminProductModerationTests(true).catch((err) => {
    console.error('Phase 2C Admin Product Moderation API test suite failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}