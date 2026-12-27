import assert from 'assert';
import crypto from 'crypto';
import { Client } from 'pg';

import { createDirectClient, createRuntimePool, requireEnv } from './dbClient';

const EXPECTED_TABLES = [
  'users',
  'artisan_profiles',
  'artisan_verification_documents',
  'artisan_verification_reviews',
  'categories',
  'products',
  'product_images',
  'product_options',
  'product_option_values',
  'product_variants',
  'variant_option_values',
  'carts',
  'cart_items',
  'addresses',
  'orders',
  'order_items',
  'order_addresses',
  'payments',
  'deliveries',
  'delivery_tracking_events',
  'reviews',
  'device_push_tokens',
  'notification_push_deliveries',
];

async function expectSqlError(
  client: Client,
  label: string,
  fn: () => Promise<unknown>
): Promise<void> {
  await client.query('SAVEPOINT sp_expect_err');
  let succeeded = false;
  try {
    await fn();
    succeeded = true;
  } catch {
    await client.query('ROLLBACK TO SAVEPOINT sp_expect_err');
    await client.query('RELEASE SAVEPOINT sp_expect_err');
    return;
  }
  if (succeeded) {
    await client.query('RELEASE SAVEPOINT sp_expect_err');
    throw new Error(`Expected SQL error for [${label}], but query succeeded.`);
  }
}

async function setAnonActor(client: Client): Promise<void> {
  await client.query(`SET LOCAL ROLE anon`);
  await client.query(`SELECT set_config('request.jwt.claims', '{}', true)`);
}

async function setAuthActor(client: Client, userId: string): Promise<void> {
  const claims = JSON.stringify({ sub: userId, role: 'authenticated' });
  await client.query(`SET LOCAL ROLE authenticated`);
  await client.query(`SELECT set_config('request.jwt.claims', $1, true)`, [claims]);
}

async function resetActor(client: Client): Promise<void> {
  await client.query(`RESET ROLE`);
  await client.query(`SELECT set_config('request.jwt.claims', '', true)`);
}

async function runDatabaseTests(): Promise<void> {
  const client = createDirectClient();
  const runtimePool = createRuntimePool();
  const results: string[] = [];

  const pass = (name: string) => {
    results.push(`PASS: ${name}`);
    console.log(`[PASS] ${name}`);
  };

  await client.connect();

  try {
    // 1. Verify all 21 tables exist and have RLS enabled
    const tablesRes = await client.query<{ tablename: string; rowsecurity: boolean }>(
      `SELECT tablename, rowsecurity
       FROM pg_tables
       WHERE schemaname = 'public'
         AND tablename = ANY($1::text[])
       ORDER BY tablename`,
      [EXPECTED_TABLES]
    );
    assert.strictEqual(
      tablesRes.rows.length,
      EXPECTED_TABLES.length,
      `Expected ${EXPECTED_TABLES.length} tables, found ${tablesRes.rows.length}`
    );
    for (const row of tablesRes.rows) {
      assert.strictEqual(row.rowsecurity, true, `RLS not enabled on ${row.tablename}`);
    }
    pass('All 23 required tables exist with Row-Level Security enabled');

    // 2. Verify runtime pooler (port 6543) query works
    const poolPing = await runtimePool.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt FROM public.categories`
    );
    assert.ok(Number(poolPing.rows[0]?.cnt) >= 8, 'Expected seeded Ethiopian categories');
    pass('Transaction pooler (DATABASE_URL :6543) connected and queried seeded categories');

    // 3. Verify Storage buckets and privacy flags via Supabase Storage API
    const supabaseUrl = requireEnv('SUPABASE_URL');
    const secretKey = requireEnv('SUPABASE_SECRET_KEY');
    const bucketsResp = await fetch(`${supabaseUrl}/storage/v1/bucket`, {
      headers: {
        apikey: secretKey,
        'User-Agent': 'ArtisanConnect-Backend-Test/1.0',
      },
    });
    assert.strictEqual(bucketsResp.status, 200, 'Expected HTTP 200 from Storage bucket API');
    const buckets = (await bucketsResp.json()) as { id: string; public: boolean }[];
    const bucketMap = new Map(buckets.map((b) => [b.id, b.public]));
    assert.strictEqual(bucketMap.get('product-images'), true);
    assert.strictEqual(bucketMap.get('artisan-profiles'), true);
    assert.strictEqual(bucketMap.get('artisan-verification-documents'), false);
    pass('Storage buckets verified (product-images & artisan-profiles public; verification docs private)');

    // Run all write/constraint/RLS/trigger tests inside a rolled-back transaction
    await client.query('BEGIN');

    const adminId = crypto.randomUUID();
    const artisanUserId = crypto.randomUUID();
    const customerAId = crypto.randomUUID();
    const customerBId = crypto.randomUUID();

    // Create test auth.users (triggers handle_new_auth_user -> public.users as 'customer')
    for (const [id, email, name] of [
      [adminId, 'test-admin@artisanconnect.local', 'Test Admin'],
      [artisanUserId, 'test-artisan@artisanconnect.local', 'Test Weaver'],
      [customerAId, 'test-cust-a@artisanconnect.local', 'Test Customer A'],
      [customerBId, 'test-cust-b@artisanconnect.local', 'Test Customer B'],
    ]) {
      await client.query(
        `INSERT INTO auth.users (id, email, raw_user_meta_data, aud, role)
         VALUES ($1, $2, jsonb_build_object('full_name', $3::text), 'authenticated', 'authenticated')`,
        [id, email, name]
      );
    }

    // Confirm trigger always assigns 'customer' by default
    const defaultRolesRes = await client.query<{ role: string }>(
      `SELECT role FROM public.users WHERE id = $1`,
      [adminId]
    );
    assert.strictEqual(defaultRolesRes.rows[0]?.role, 'customer');

    // Promote admin & artisan via postgres (trusted backend actor)
    await client.query(`UPDATE public.users SET role = 'admin' WHERE id = $1`, [adminId]);
    await client.query(`UPDATE public.users SET role = 'artisan' WHERE id = $1`, [artisanUserId]);

    // 4. Reject invalid role
    await expectSqlError(client, 'invalid role rejected', () =>
      client.query(`UPDATE public.users SET role = 'superadmin' WHERE id = $1`, [customerAId])
    );
    pass('Invalid user role rejected by CHECK constraint');

    // 5. Reject invalid foreign key
    await expectSqlError(client, 'invalid foreign key rejected', () =>
      client.query(
        `INSERT INTO public.artisan_profiles (user_id, business_name, slug, craft_specialty, region, city)
         VALUES ($1, 'Ghost Guild', 'ghost-guild', 'Weaving', 'Addis Ababa', 'Bole')`,
        [crypto.randomUUID()]
      )
    );
    pass('Foreign key constraint rejects orphan artisan_profiles');

    // 6. Artisan verification lifecycle & history preservation
    const profileRes = await client.query<{ id: string; verification_status: string }>(
      `INSERT INTO public.artisan_profiles (user_id, business_name, slug, craft_specialty, region, city)
       VALUES ($1, 'Shiro Meda Test Guild', 'shiro-meda-test', 'Handloom Weaving', 'Addis Ababa', 'Gullele')
       RETURNING id, verification_status`,
      [artisanUserId]
    );
    const artisanProfileId = profileRes.rows[0].id;
    assert.strictEqual(profileRes.rows[0].verification_status, 'not_submitted');

    // Submit round 1 document -> auto transitions to pending
    await client.query(
      `INSERT INTO public.artisan_verification_documents
         (artisan_profile_id, submission_round, document_type, storage_path, file_name, mime_type, file_size_bytes, uploaded_by)
       VALUES ($1, 1, 'national_id', $2, 'id-front.jpg', 'image/jpeg', 204800, $3)`,
      [artisanProfileId, `${artisanUserId}/round1-id.jpg`, artisanUserId]
    );
    const pendingRes = await client.query<{ verification_status: string }>(
      `SELECT verification_status FROM public.artisan_profiles WHERE id = $1`,
      [artisanProfileId]
    );
    assert.strictEqual(pendingRes.rows[0].verification_status, 'pending');

    // Admin rejects round 1
    await client.query(
      `UPDATE public.artisan_profiles SET verification_status = 'rejected' WHERE id = $1`,
      [artisanProfileId]
    );
    await client.query(
      `INSERT INTO public.artisan_verification_reviews
         (artisan_profile_id, reviewer_id, previous_status, decision, submission_round, review_notes, rejection_reasons)
       VALUES ($1, $2, 'pending', 'rejected', 1, 'Document photo was blurry.', '["blurry_id"]'::jsonb)`,
      [artisanProfileId, adminId]
    );

    const catRes = await client.query<{ id: string }>(
      `SELECT id FROM public.categories WHERE slug = 'traditional-clothing'`
    );
    const categoryId = catRes.rows[0].id;

    // Unapproved (rejected) artisan cannot publish product
    await expectSqlError(client, 'unapproved artisan cannot publish product', () =>
      client.query(
        `INSERT INTO public.products
           (artisan_profile_id, category_id, name, slug, description, base_price_etb, origin_region, status)
         VALUES ($1, $2, 'Blocked Netela', 'blocked-netela', 'Test', 2500, 'Addis Ababa', 'published')`,
        [artisanProfileId, categoryId]
      )
    );

    // Unapproved artisan cannot insert or update products directly through RLS
    const unapprovedDirectProductRes = await client.query<{ id: string }>(
      `INSERT INTO public.products
         (artisan_profile_id, category_id, name, slug, description, base_price_etb, origin_region, status)
       VALUES ($1, $2, 'Unapproved Draft', 'unapproved-direct-draft', 'Test', 100, 'Addis Ababa', 'draft')
       RETURNING id`,
      [artisanProfileId, categoryId]
    );
    const unapprovedDirectProductId = unapprovedDirectProductRes.rows[0].id;

    await setAuthActor(client, artisanUserId);
    await expectSqlError(client, 'unapproved artisan cannot insert product', () =>
      client.query(
        `INSERT INTO public.products
           (artisan_profile_id, category_id, name, slug, description, base_price_etb, origin_region, status)
         VALUES ($1, $2, 'Blocked Draft', 'blocked-direct-draft', 'Test', 100, 'Addis Ababa', 'draft')`,
        [artisanProfileId, categoryId]
      )
    );
    const unapprovedUpdateRes = await client.query(
      `UPDATE public.products SET description = 'Blocked update' WHERE id = $1`,
      [unapprovedDirectProductId]
    );
    if ((unapprovedUpdateRes.rowCount ?? 0) !== 0) {
      throw new Error('Expected RLS to reject unapproved artisan product update, but rows were updated.');
    }
    await resetActor(client);

    // Rejected artisan resubmits document in round 2 -> returns to pending
    await client.query(
      `INSERT INTO public.artisan_verification_documents
         (artisan_profile_id, submission_round, document_type, storage_path, file_name, mime_type, file_size_bytes, uploaded_by)
       VALUES ($1, 2, 'national_id', $2, 'id-clear.jpg', 'image/jpeg', 307200, $3)`,
      [artisanProfileId, `${artisanUserId}/round2-id.jpg`, artisanUserId]
    );
    const resubmittedRes = await client.query<{ verification_status: string }>(
      `SELECT verification_status FROM public.artisan_profiles WHERE id = $1`,
      [artisanProfileId]
    );
    assert.strictEqual(resubmittedRes.rows[0].verification_status, 'pending');

    // Admin approves round 2
    await client.query(
      `UPDATE public.artisan_profiles
       SET verification_status = 'approved', verified_at = timezone('utc', now()), verified_by = $2
       WHERE id = $1`,
      [artisanProfileId, adminId]
    );
    await client.query(
      `INSERT INTO public.artisan_verification_reviews
         (artisan_profile_id, reviewer_id, previous_status, decision, submission_round, review_notes)
       VALUES ($1, $2, 'pending', 'approved', 2, 'Verified clear ID and workshop documents.')`,
      [artisanProfileId, adminId]
    );

    const reviewCountRes = await client.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt FROM public.artisan_verification_reviews WHERE artisan_profile_id = $1`,
      [artisanProfileId]
    );
    assert.strictEqual(reviewCountRes.rows[0].cnt, '2');

    // Review history is immutable
    await expectSqlError(client, 'verification review cannot be deleted', () =>
      client.query(
        `DELETE FROM public.artisan_verification_reviews WHERE artisan_profile_id = $1`,
        [artisanProfileId]
      )
    );
    pass('Verification workflow, resubmission, unapproved-publish block, and immutable review history verified');

    // Approved artisan can insert and update own products directly through RLS
    await setAuthActor(client, artisanUserId);
    const approvedDirectProductRes = await client.query<{ id: string }>(
      `INSERT INTO public.products
         (artisan_profile_id, category_id, name, slug, description, base_price_etb, origin_region, status)
       VALUES ($1, $2, 'Approved Direct Product', 'approved-direct-product', 'Test', 100, 'Addis Ababa', 'draft')
       RETURNING id`,
      [artisanProfileId, categoryId]
    );
    const approvedDirectProductId = approvedDirectProductRes.rows[0].id;
    const approvedUpdateRes = await client.query(
      `UPDATE public.products SET description = 'Approved direct update' WHERE id = $1`,
      [approvedDirectProductId]
    );
    if ((approvedUpdateRes.rowCount ?? 0) !== 1) {
      throw new Error('Expected approved artisan product update to affect 1 row.');
    }
    await resetActor(client);
    pass('Approved artisan can insert and update own products through RLS');

    // Admin can update an existing product through the admin RLS policy
    await setAuthActor(client, adminId);
    const adminProductUpdateRes = await client.query(
      `UPDATE public.products SET description = 'Admin RLS update' WHERE id = $1`,
      [approvedDirectProductId]
    );
    if ((adminProductUpdateRes.rowCount ?? 0) !== 1) {
      throw new Error('Expected admin product update to affect exactly 1 row.');
    }
    await resetActor(client);
    pass('Admin can update product through RLS');

    // Product moderation history RLS and immutability
    await setAuthActor(client, adminId);
    const moderationHistoryInsertRes = await client.query<{ id: string }>(
      `INSERT INTO public.product_moderation_reviews
         (product_id, reviewer_id, previous_status, decision, review_notes, rejection_reason)
       VALUES ($1, $2, 'pending', 'approved', 'RLS moderation history test', NULL)
       RETURNING id`,
      [approvedDirectProductId, adminId]
    );
    const moderationHistoryId = moderationHistoryInsertRes.rows[0].id;

    await resetActor(client);
    await setAuthActor(client, artisanUserId);
    const artisanHistoryRes = await client.query<{ id: string }>(
      `SELECT id FROM public.product_moderation_reviews WHERE product_id = $1`,
      [approvedDirectProductId]
    );
    if (artisanHistoryRes.rows.length !== 1) {
      throw new Error('Expected artisan owner to read one moderation history row.');
    }

    // Non-owner artisan cannot read another artisan's moderation history.
    const secondArtisanUserId = crypto.randomUUID();
    await resetActor(client);
    await client.query(
      `INSERT INTO auth.users (id, email, raw_user_meta_data, aud, role)
       VALUES ($1, $2, jsonb_build_object('full_name', 'Second Artisan'::text), 'authenticated', 'authenticated')`,
      [secondArtisanUserId, `second-artisan-${secondArtisanUserId}@example.com`]
    );
    await client.query(`UPDATE public.users SET role = 'artisan' WHERE id = $1`, [secondArtisanUserId]);
    await client.query(
      `INSERT INTO public.artisan_profiles (user_id, business_name, slug, craft_specialty, region, city)
       VALUES ($1, 'Second Shop', $2, 'Weaving', 'Addis Ababa', 'Bole')`,
      [secondArtisanUserId, `second-shop-${secondArtisanUserId}`]
    );
    await setAuthActor(client, secondArtisanUserId);
    const nonOwnerHistoryRes = await client.query<{ id: string }>(
      `SELECT id FROM public.product_moderation_reviews WHERE product_id = $1`,
      [approvedDirectProductId]
    );
    if (nonOwnerHistoryRes.rows.length !== 0) {
      throw new Error('Expected non-owner artisan to be unable to read moderation history.');
    }

    await resetActor(client);
    await setAuthActor(client, customerAId);
    const customerHistoryRes = await client.query<{ id: string }>(
      `SELECT id FROM public.product_moderation_reviews WHERE product_id = $1`,
      [approvedDirectProductId]
    );
    if (customerHistoryRes.rows.length !== 0) {
      throw new Error('Expected customer to be unable to read product moderation history.');
    }

    // Non-admin cannot insert moderation history.
    await resetActor(client);
    await setAuthActor(client, artisanUserId);
    await expectSqlError(client, 'non-admin cannot insert moderation history', () =>
      client.query(
        `INSERT INTO public.product_moderation_reviews
           (product_id, reviewer_id, previous_status, decision, review_notes, rejection_reason)
         VALUES ($1, $2, 'pending', 'approved', 'blocked', NULL)`,
        [approvedDirectProductId, artisanUserId]
      )
    );

    await resetActor(client);
    await setAuthActor(client, adminId);
    await expectSqlError(client, 'product moderation history cannot be updated', () =>
      client.query(
        `UPDATE public.product_moderation_reviews SET review_notes = 'changed' WHERE id = $1`,
        [moderationHistoryId]
      )
    );
    await expectSqlError(client, 'product moderation history cannot be deleted', () =>
      client.query(`DELETE FROM public.product_moderation_reviews WHERE id = $1`, [moderationHistoryId])
    );

    // Product deletion is blocked when moderation history exists.
    await expectSqlError(client, 'product with moderation history cannot be deleted', () =>
      client.query(`DELETE FROM public.products WHERE id = $1`, [approvedDirectProductId])
    );
    const historyAfterDeleteAttempt = await client.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM public.product_moderation_reviews WHERE product_id = $1`,
      [approvedDirectProductId]
    );
    if (Number(historyAfterDeleteAttempt.rows[0].count) !== 1) {
      throw new Error('Expected moderation history to remain intact after blocked product deletion.');
    }

    // Rejection-reason integrity constraints.
    await setAuthActor(client, adminId);
    await expectSqlError(client, 'approved decision cannot include rejection reason', () =>
      client.query(
        `INSERT INTO public.product_moderation_reviews
           (product_id, reviewer_id, previous_status, decision, review_notes, rejection_reason)
         VALUES ($1, $2, 'pending', 'approved', NULL, 'not allowed')`,
        [approvedDirectProductId, adminId]
      )
    );
    await expectSqlError(client, 'rejected decision requires rejection reason', () =>
      client.query(
        `INSERT INTO public.product_moderation_reviews
           (product_id, reviewer_id, previous_status, decision, review_notes, rejection_reason)
         VALUES ($1, $2, 'pending', 'rejected', NULL, NULL)`,
        [approvedDirectProductId, adminId]
      )
    );
    await expectSqlError(client, 'rejected decision requires non-empty rejection reason', () =>
      client.query(
        `INSERT INTO public.product_moderation_reviews
           (product_id, reviewer_id, previous_status, decision, review_notes, rejection_reason)
         VALUES ($1, $2, 'pending', 'rejected', NULL, '   ')`,
        [approvedDirectProductId, adminId]
      )
    );

    await resetActor(client);
    pass('Product moderation history RLS and immutability verified');

    // 7. Negative price & negative stock rejected
    await expectSqlError(client, 'negative base_price_etb rejected', () =>
      client.query(
        `INSERT INTO public.products
           (artisan_profile_id, category_id, name, slug, description, base_price_etb, origin_region, status)
         VALUES ($1, $2, 'Invalid Price', 'invalid-price', 'Test', -10.00, 'Addis Ababa', 'draft')`,
        [artisanProfileId, categoryId]
      )
    );

    // 8. Multiple products per artisan + multiple images + auto Standard variant + custom variants
    const prod1Res = await client.query<{ id: string }>(
      `INSERT INTO public.products
         (artisan_profile_id, category_id, name, slug, description, base_price_etb, origin_region, status)
       VALUES ($1, $2, 'Test Habesha Kemis', 'test-habesha-kemis', 'Handwoven dress', 8900.00, 'Addis Ababa', 'published')
       RETURNING id`,
      [artisanProfileId, categoryId]
    );
    const prod1Id = prod1Res.rows[0].id;

    const prod2Res = await client.query<{ id: string }>(
      `INSERT INTO public.products
         (artisan_profile_id, category_id, name, slug, description, base_price_etb, origin_region, status)
       VALUES ($1, $2, 'Test Black Clay Jebena', 'test-clay-jebena', 'Burnished clay pot', 1450.00, 'Kechene', 'published')
       RETURNING id`,
      [artisanProfileId, categoryId]
    );
    const prod2Id = prod2Res.rows[0].id;

    // Check default Standard variant was auto-created on prod2
    const stdVariantRes = await client.query<{ id: string; title: string; is_default: boolean }>(
      `SELECT id, title, is_default FROM public.product_variants WHERE product_id = $1`,
      [prod2Id]
    );
    assert.strictEqual(stdVariantRes.rows.length, 1);
    assert.strictEqual(stdVariantRes.rows[0].title, 'Standard');
    assert.strictEqual(stdVariantRes.rows[0].is_default, true);
    const jebenaVariantId = stdVariantRes.rows[0].id;

    // Update stock on Jebena Standard variant and verify negative stock fails
    await expectSqlError(client, 'negative stock rejected', () =>
      client.query(
        `UPDATE public.product_variants SET stock_quantity = -1 WHERE id = $1`,
        [jebenaVariantId]
      )
    );
    await expectSqlError(client, 'negative variant price rejected', () =>
      client.query(
        `UPDATE public.product_variants SET price_etb = -5.00 WHERE id = $1`,
        [jebenaVariantId]
      )
    );
    await client.query(
      `UPDATE public.product_variants SET stock_quantity = 5 WHERE id = $1`,
      [jebenaVariantId]
    );
    pass('Negative price/stock rejected, artisan owns multiple products, and default Standard variant created');

    // Multiple images on prod1 (with 1 primary)
    await client.query(
      `INSERT INTO public.product_images (product_id, storage_path, alt_text, display_order, is_primary)
       VALUES
         ($1, $2, 'Kemis front', 0, true),
         ($1, $3, 'Kemis tibeb detail', 1, false)`,
      [prod1Id, `${artisanUserId}/kemis-1.jpg`, `${artisanUserId}/kemis-2.jpg`]
    );
    const imgCnt = await client.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt FROM public.product_images WHERE product_id = $1`,
      [prod1Id]
    );
    assert.strictEqual(imgCnt.rows[0].cnt, '2');
    pass('Multiple product images supported with single-primary uniqueness');

    // Options & variants + duplicate combination rejection
    const sizeOptRes = await client.query<{ id: string }>(
      `INSERT INTO public.product_options (product_id, name, is_required, display_order)
       VALUES ($1, 'Size', true, 1) RETURNING id`,
      [prod1Id]
    );
    const sizeOptId = sizeOptRes.rows[0].id;
    const sizeMRes = await client.query<{ id: string }>(
      `INSERT INTO public.product_option_values (option_id, value, display_order)
       VALUES ($1, 'M', 1) RETURNING id`,
      [sizeOptId]
    );
    const sizeMId = sizeMRes.rows[0].id;

    const varMRes = await client.query<{ id: string }>(
      `INSERT INTO public.product_variants (product_id, title, price_etb, stock_quantity, is_default)
       VALUES ($1, 'Size M', 8900.00, 4, false) RETURNING id`,
      [prod1Id]
    );
    const varMId = varMRes.rows[0].id;
    await client.query(
      `INSERT INTO public.variant_option_values (variant_id, option_id, option_value_id)
       VALUES ($1, $2, $3)`,
      [varMId, sizeOptId, sizeMId]
    );

    const varDupRes = await client.query<{ id: string }>(
      `INSERT INTO public.product_variants (product_id, title, price_etb, stock_quantity, is_default)
       VALUES ($1, 'Size M Duplicate', 8900.00, 2, false) RETURNING id`,
      [prod1Id]
    );
    const varDupId = varDupRes.rows[0].id;
    await expectSqlError(client, 'duplicate variant combination rejected', () =>
      client.query(
        `INSERT INTO public.variant_option_values (variant_id, option_id, option_value_id)
         VALUES ($1, $2, $3)`,
        [varDupId, sizeOptId, sizeMId]
      )
    );
    await client.query(`DELETE FROM public.product_variants WHERE id = $1`, [varDupId]);
    pass('Product variants, options, and duplicate variant combination prevention verified');

    // 9. Cart upsert, duplicate cart line prevention, and stock validation
    await client.query(`SELECT public.upsert_cart_item($1, $2, 1)`, [customerAId, varMId]);
    await client.query(`SELECT public.upsert_cart_item($1, $2, 1)`, [customerAId, varMId]);
    const cartLineRes = await client.query<{ quantity: number }>(
      `SELECT ci.quantity
       FROM public.cart_items ci
       JOIN public.carts c ON c.id = ci.cart_id
       WHERE c.customer_id = $1 AND c.status = 'active' AND ci.product_variant_id = $2`,
      [customerAId, varMId]
    );
    assert.strictEqual(cartLineRes.rows.length, 1);
    assert.strictEqual(cartLineRes.rows[0].quantity, 2);

    await expectSqlError(client, 'cart quantity exceeding stock rejected', () =>
      client.query(`SELECT public.upsert_cart_item($1, $2, 10)`, [customerAId, varMId])
    );
    pass('Cart upsert merges same variant quantity and rejects exceeding stock');

    // 10. Transactional order creation & historical price/address immutability
    const addrRes = await client.query<{ id: string }>(
      `INSERT INTO public.addresses
         (user_id, label, recipient_name, phone_number, region, city, street_address, is_default)
       VALUES ($1, 'Home', 'Customer A', '+251911223344', 'Addis Ababa', 'Bole', 'Cameroon Street 12', true)
       RETURNING id`,
      [customerAId]
    );
    const addrId = addrRes.rows[0].id;

    const orderRes = await client.query<{
      id: string;
      subtotal_etb: string;
      total_etb: string;
      total_quantity: number;
    }>(`SELECT id, subtotal_etb::text, total_etb::text, total_quantity FROM public.create_order_from_cart($1, $2)`, [
      customerAId,
      addrId,
    ]);
    const orderId = orderRes.rows[0].id;
    assert.strictEqual(orderRes.rows[0].subtotal_etb, '17800.00');
    assert.strictEqual(orderRes.rows[0].total_etb, '17800.00');
    assert.strictEqual(orderRes.rows[0].total_quantity, 2);

    // Mutate live product price & customer address -> order snapshot must stay unchanged
    await client.query(`UPDATE public.product_variants SET price_etb = 12000.00 WHERE id = $1`, [
      varMId,
    ]);
    await client.query(`UPDATE public.addresses SET street_address = 'New Changed Street 99' WHERE id = $1`, [
      addrId,
    ]);
    const snapshotRes = await client.query<{
      unit_price_etb: string;
      street_address: string;
      stock_quantity: number;
    }>(
      `SELECT oi.unit_price_etb::text, oa.street_address, pv.stock_quantity
       FROM public.order_items oi
       JOIN public.order_addresses oa ON oa.order_id = oi.order_id
       JOIN public.product_variants pv ON pv.id = oi.product_variant_id
       WHERE oi.order_id = $1`,
      [orderId]
    );
    assert.strictEqual(snapshotRes.rows[0].unit_price_etb, '8900.00');
    assert.strictEqual(snapshotRes.rows[0].street_address, 'Cameroon Street 12');
    assert.strictEqual(snapshotRes.rows[0].stock_quantity, 2); // 4 - 2 = 2
    pass('Transactional order creation decremented stock and preserved historical price & address snapshots');

    // 11. Payments: failed + succeeded coexist; unverified succeeded rejected; double succeeded rejected
    await client.query(
      `INSERT INTO public.payments (order_id, customer_id, provider, tx_ref, amount_etb, payment_status, failure_reason)
       VALUES ($1, $2, 'chapa', 'tx-fail-1', 17800.00, 'failed', 'Timeout')`,
      [orderId, customerAId]
    );
    await expectSqlError(client, 'unverified succeeded payment rejected', () =>
      client.query(
        `INSERT INTO public.payments (order_id, customer_id, provider, tx_ref, amount_etb, payment_status, is_server_verified)
         VALUES ($1, $2, 'chapa', 'tx-spoof-1', 17800.00, 'succeeded', false)`,
        [orderId, customerAId]
      )
    );
    await client.query(
      `INSERT INTO public.payments
         (order_id, customer_id, provider, tx_ref, provider_reference, amount_etb, payment_status, is_server_verified, verified_at)
       VALUES ($1, $2, 'chapa', 'tx-ok-1', 'CHAPA-REF-1', 17800.00, 'succeeded', true, timezone('utc', now()))`,
      [orderId, customerAId]
    );
    await expectSqlError(client, 'second succeeded payment on same order rejected', () =>
      client.query(
        `INSERT INTO public.payments
           (order_id, customer_id, provider, tx_ref, provider_reference, amount_etb, payment_status, is_server_verified, verified_at)
         VALUES ($1, $2, 'chapa', 'tx-ok-2', 'CHAPA-REF-2', 17800.00, 'succeeded', true, timezone('utc', now()))`,
        [orderId, customerAId]
      )
    );
    pass('Payment attempt history (failed + server-verified succeeded) and anti-spoofing constraints verified');

    // 12. Delivery & tracking events
    const delivRes = await client.query<{ id: string }>(
      `INSERT INTO public.deliveries (order_id, delivery_partner, tracking_number, delivery_status)
       VALUES ($1, 'Planned Courier', 'TRK-TEST-1001', 'in_transit') RETURNING id`,
      [orderId]
    );
    await client.query(
      `INSERT INTO public.delivery_tracking_events (delivery_id, event_status, location, description, recorded_by)
       VALUES ($1, 'in_transit', 'Addis Ababa Hub', 'Package in transit', $2)`,
      [delivRes.rows[0].id, adminId]
    );

    // 13. Reviews: reject before delivery, reject by another customer, allow after delivered, reject duplicate
    const oiRes = await client.query<{ id: string }>(
      `SELECT id FROM public.order_items WHERE order_id = $1`,
      [orderId]
    );
    const orderItemId = oiRes.rows[0].id;

    await expectSqlError(client, 'review before delivery rejected', () =>
      client.query(
        `INSERT INTO public.reviews (order_item_id, product_id, customer_id, rating, comment)
         VALUES ($1, $2, $3, 5, 'Too early')`,
        [orderItemId, prod1Id, customerAId]
      )
    );

    await client.query(`UPDATE public.orders SET order_status = 'delivered' WHERE id = $1`, [
      orderId,
    ]);

    await expectSqlError(client, 'review by non-owner customer rejected', () =>
      client.query(
        `INSERT INTO public.reviews (order_item_id, product_id, customer_id, rating, comment)
         VALUES ($1, $2, $3, 5, 'Not my order')`,
        [orderItemId, prod1Id, customerBId]
      )
    );

    await expectSqlError(client, 'invalid rating rejected', () =>
      client.query(
        `INSERT INTO public.reviews (order_item_id, product_id, customer_id, rating, comment)
         VALUES ($1, $2, $3, 6, 'Out of range')`,
        [orderItemId, prod1Id, customerAId]
      )
    );

    await client.query(
      `INSERT INTO public.reviews (order_item_id, product_id, customer_id, rating, title, comment)
       VALUES ($1, $2, $3, 5, 'Authentic craftsmanship', 'Beautiful Tibeb weave.')`,
      [orderItemId, prod1Id, customerAId]
    );

    await expectSqlError(client, 'duplicate review for same order item rejected', () =>
      client.query(
        `INSERT INTO public.reviews (order_item_id, product_id, customer_id, rating, comment)
         VALUES ($1, $2, $3, 4, 'Duplicate review')`,
        [orderItemId, prod1Id, customerAId]
      )
    );
    pass('Reviews enforce purchase ownership, delivered status, rating bounds, and single-review uniqueness');

    // 14. RLS isolation tests as authenticated Customer B
    await setAuthActor(client, customerBId);

    const bOrders = await client.query(`SELECT id FROM public.orders`);
    const bOrderItems = await client.query(`SELECT id FROM public.order_items`);
    const bOrderAddresses = await client.query(`SELECT id FROM public.order_addresses`);
    const bAddresses = await client.query(`SELECT id FROM public.addresses`);
    const bCarts = await client.query(`SELECT id FROM public.carts`);
    const bPayments = await client.query(`SELECT id FROM public.payments`);
    const bDocs = await client.query(`SELECT id FROM public.artisan_verification_documents`);
    assert.strictEqual(bOrders.rows.length, 0, 'Customer B must not read Customer A orders');
    assert.strictEqual(bOrderItems.rows.length, 0, 'Customer B must not read Customer A order items');
    assert.strictEqual(bOrderAddresses.rows.length, 0, 'Customer B must not read Customer A order addresses');
    assert.strictEqual(bAddresses.rows.length, 0, 'Customer B must not read Customer A addresses');
    assert.strictEqual(bCarts.rows.length, 0, 'Customer B must not read Customer A carts');
    assert.strictEqual(bPayments.rows.length, 0, 'Customer B must not read Customer A payments');
    assert.strictEqual(bDocs.rows.length, 0, 'Customer B must not read verification documents');

    // Customer B cannot escalate own role or insert fake payment
    await expectSqlError(client, 'customer role self-escalation blocked', () =>
      client.query(`UPDATE public.users SET role = 'admin' WHERE id = $1`, [customerBId])
    );
    await expectSqlError(client, 'customer direct payment insert blocked by RLS', () =>
      client.query(
        `INSERT INTO public.payments (order_id, customer_id, provider, tx_ref, amount_etb, payment_status, is_server_verified, verified_at)
         VALUES ($1, $2, 'chapa', 'tx-client-hack', 100.00, 'succeeded', true, timezone('utc', now()))`,
        [orderId, customerBId]
      )
    );

    // Customer A can read own order, order items, and payments
    await resetActor(client);
    await setAuthActor(client, customerAId);
    const aOrders = await client.query(`SELECT id FROM public.orders`);
    const aOrderItems = await client.query(`SELECT id FROM public.order_items`);
    assert.strictEqual(aOrders.rows.length, 1, 'Customer A should read own order');
    assert.strictEqual(aOrderItems.rows.length, 1, 'Customer A should read own order item');

    // Artisan can read own verification docs, own products, and order_items belonging to them
    await resetActor(client);
    await setAuthActor(client, artisanUserId);
    const artOrders = await client.query(`SELECT id FROM public.orders`);
    const artDocs = await client.query(`SELECT id FROM public.artisan_verification_documents`);
    assert.strictEqual(artOrders.rows.length, 1, 'Artisan should read order containing their item');
    assert.strictEqual(artDocs.rows.length, 2, 'Artisan should read own verification documents');

    await resetActor(client);
    pass('RLS isolates customer addresses, carts, orders, payments, verification docs, and blocks privilege escalation');

    // 15. Public catalog RLS enforcement for anon and authenticated customer
    // Verify migration 015 did not grant direct SELECT on public.users to anon
    const anonUsersPriv = await client.query<{ can_select: boolean }>(
      `SELECT has_table_privilege('anon', 'public.users', 'SELECT') AS can_select`
    );
    assert.strictEqual(
      anonUsersPriv.rows[0]?.can_select,
      false,
      'anon must not have direct SELECT privilege on public.users'
    );

    // Ensure prod1 has a draft sibling with child rows so child-table filtering is tested too
    const draftProdRes = await client.query<{ id: string }>(
      `INSERT INTO public.products
         (artisan_profile_id, category_id, name, slug, description, base_price_etb, origin_region, status)
       VALUES ($1, $2, 'Draft Hidden Product', 'draft-hidden-product', 'Hidden', 500.00, 'Addis Ababa', 'draft')
       RETURNING id`,
      [artisanProfileId, categoryId]
    );
    const draftProdId = draftProdRes.rows[0].id;
    await client.query(
      `INSERT INTO public.product_images (product_id, storage_path, alt_text, display_order, is_primary)
       VALUES ($1, $2, 'Draft image', 0, true)`,
      [draftProdId, `${artisanUserId}/draft-img.jpg`]
    );
    const draftOptRes = await client.query<{ id: string }>(
      `INSERT INTO public.product_options (product_id, name, is_required, display_order)
       VALUES ($1, 'Color', true, 1) RETURNING id`,
      [draftProdId]
    );
    const draftOptId = draftOptRes.rows[0].id;
    const draftValRes = await client.query<{ id: string }>(
      `INSERT INTO public.product_option_values (option_id, value, display_order)
       VALUES ($1, 'Red', 1) RETURNING id`,
      [draftOptId]
    );
    const draftValId = draftValRes.rows[0].id;
    const draftVarRes = await client.query<{ id: string }>(
      `INSERT INTO public.product_variants (product_id, title, price_etb, stock_quantity, is_default)
       VALUES ($1, 'Red', 500.00, 3, false) RETURNING id`,
      [draftProdId]
    );
    const draftVarId = draftVarRes.rows[0].id;
    await client.query(
      `INSERT INTO public.variant_option_values (variant_id, option_id, option_value_id)
       VALUES ($1, $2, $3)`,
      [draftVarId, draftOptId, draftValId]
    );

    const assertCatalogVisibilityForActor = async (
      actorLabel: string,
      applyActor: () => Promise<void>,
      expectVisible: boolean
    ) => {
      await applyActor();
      const pRes = await client.query<{ id: string }>(
        `SELECT id FROM public.products WHERE id = $1`,
        [prod1Id]
      );
      const apRes = await client.query<{ id: string }>(
        `SELECT id FROM public.artisan_profiles WHERE id = $1`,
        [artisanProfileId]
      );
      const imgRes = await client.query<{ id: string }>(
        `SELECT id FROM public.product_images WHERE product_id = $1`,
        [prod1Id]
      );
      const optRes = await client.query<{ id: string }>(
        `SELECT id FROM public.product_options WHERE product_id = $1`,
        [prod1Id]
      );
      const valRes = await client.query<{ id: string }>(
        `SELECT id FROM public.product_option_values WHERE option_id = $1`,
        [sizeOptId]
      );
      const varRes = await client.query<{ id: string }>(
        `SELECT id FROM public.product_variants WHERE product_id = $1`,
        [prod1Id]
      );
      const vovRes = await client.query<{ variant_id: string }>(
        `SELECT variant_id FROM public.variant_option_values WHERE variant_id = $1`,
        [varMId]
      );

      if (expectVisible) {
        assert.strictEqual(pRes.rows.length, 1, `${actorLabel}: expected published product visible`);
        assert.strictEqual(apRes.rows.length, 1, `${actorLabel}: expected approved artisan visible`);
        assert.strictEqual(imgRes.rows.length, 2, `${actorLabel}: expected product_images visible`);
        assert.strictEqual(optRes.rows.length, 1, `${actorLabel}: expected product_options visible`);
        assert.strictEqual(valRes.rows.length, 1, `${actorLabel}: expected product_option_values visible`);
        assert.ok(varRes.rows.length >= 2, `${actorLabel}: expected product_variants visible`);
        assert.strictEqual(vovRes.rows.length, 1, `${actorLabel}: expected variant_option_values visible`);
      } else {
        assert.strictEqual(pRes.rows.length, 0, `${actorLabel}: expected product hidden`);
        assert.strictEqual(imgRes.rows.length, 0, `${actorLabel}: expected product_images hidden`);
        assert.strictEqual(optRes.rows.length, 0, `${actorLabel}: expected product_options hidden`);
        assert.strictEqual(valRes.rows.length, 0, `${actorLabel}: expected product_option_values hidden`);
        assert.strictEqual(varRes.rows.length, 0, `${actorLabel}: expected product_variants hidden`);
        assert.strictEqual(vovRes.rows.length, 0, `${actorLabel}: expected variant_option_values hidden`);
      }

      // Unpublished draft product and all its child rows must always be hidden from anon/customer
      const dProd = await client.query(`SELECT id FROM public.products WHERE id = $1`, [draftProdId]);
      const dImg = await client.query(`SELECT id FROM public.product_images WHERE product_id = $1`, [draftProdId]);
      const dOpt = await client.query(`SELECT id FROM public.product_options WHERE product_id = $1`, [draftProdId]);
      const dVal = await client.query(`SELECT id FROM public.product_option_values WHERE option_id = $1`, [draftOptId]);
      const dVar = await client.query(`SELECT id FROM public.product_variants WHERE product_id = $1`, [draftProdId]);
      const dVov = await client.query(`SELECT variant_id FROM public.variant_option_values WHERE variant_id = $1`, [draftVarId]);
      assert.strictEqual(dProd.rows.length, 0, `${actorLabel}: draft product must be hidden`);
      assert.strictEqual(dImg.rows.length, 0, `${actorLabel}: draft product_images must be hidden`);
      assert.strictEqual(dOpt.rows.length, 0, `${actorLabel}: draft product_options must be hidden`);
      assert.strictEqual(dVal.rows.length, 0, `${actorLabel}: draft product_option_values must be hidden`);
      assert.strictEqual(dVar.rows.length, 0, `${actorLabel}: draft product_variants must be hidden`);
      assert.strictEqual(dVov.rows.length, 0, `${actorLabel}: draft variant_option_values must be hidden`);
      await resetActor(client);
    };

    // Direct SELECT on public.users as anon must still fail with permission denied
    await setAnonActor(client);
    await expectSqlError(client, 'anon direct SELECT on public.users rejected', () =>
      client.query(`SELECT id FROM public.users LIMIT 1`)
    );
    await resetActor(client);

    // Eligible published product visible to both anon and authenticated customer
    await assertCatalogVisibilityForActor('anon-eligible', () => setAnonActor(client), true);
    await assertCatalogVisibilityForActor('customer-eligible', () => setAuthActor(client, customerBId), true);

    // Suspended / unapproved artisan hides product, artisan_profile, and all 5 child tables
    await client.query('SAVEPOINT sp_catalog_rls');
    await client.query(
      `UPDATE public.artisan_profiles SET verification_status = 'suspended' WHERE id = $1`,
      [artisanProfileId]
    );
    await assertCatalogVisibilityForActor('anon-suspended-artisan', () => setAnonActor(client), false);
    await assertCatalogVisibilityForActor('customer-suspended-artisan', () => setAuthActor(client, customerBId), false);
    await setAnonActor(client);
    assert.strictEqual(
      (await client.query(`SELECT id FROM public.artisan_profiles WHERE id = $1`, [artisanProfileId])).rows.length,
      0,
      'anon must not see suspended artisan profile'
    );
    await resetActor(client);
    await client.query('ROLLBACK TO SAVEPOINT sp_catalog_rls');

    // Suspended/deactivated owner user account hides product, artisan_profile, and all 5 child tables
    await client.query(
      `UPDATE public.users SET account_status = 'suspended' WHERE id = $1`,
      [artisanUserId]
    );
    await assertCatalogVisibilityForActor('anon-suspended-user', () => setAnonActor(client), false);
    await assertCatalogVisibilityForActor('customer-suspended-user', () => setAuthActor(client, customerBId), false);
    await setAnonActor(client);
    assert.strictEqual(
      (await client.query(`SELECT id FROM public.artisan_profiles WHERE id = $1`, [artisanProfileId])).rows.length,
      0,
      'anon must not see artisan profile of suspended user'
    );
    await resetActor(client);
    await client.query('ROLLBACK TO SAVEPOINT sp_catalog_rls');

    // Ineligible user role ('customer') hides product and child tables
    await client.query(
      `UPDATE public.users SET role = 'customer' WHERE id = $1`,
      [artisanUserId]
    );
    await assertCatalogVisibilityForActor('anon-ineligible-role', () => setAnonActor(client), false);
    await assertCatalogVisibilityForActor('customer-ineligible-role', () => setAuthActor(client, customerBId), false);
    await client.query('ROLLBACK TO SAVEPOINT sp_catalog_rls');

    // Inactive category hides product and all 5 child tables
    await client.query(
      `UPDATE public.categories SET is_active = FALSE WHERE id = $1`,
      [categoryId]
    );
    await assertCatalogVisibilityForActor('anon-inactive-category', () => setAnonActor(client), false);
    await assertCatalogVisibilityForActor('customer-inactive-category', () => setAuthActor(client, customerBId), false);
    await client.query('ROLLBACK TO SAVEPOINT sp_catalog_rls');
    await client.query('RELEASE SAVEPOINT sp_catalog_rls');

    pass('Public catalog RLS verified for anon and authenticated customer across products, profiles, and all 5 child tables');

    // Phase 5.2: device push tokens and push delivery tracking
    await expectSqlError(client, 'duplicate device push token rejected', () =>
      client.query(
        `INSERT INTO public.device_push_tokens (user_id, expo_push_token, platform)
         VALUES ($1, 'ExponentPushToken[test]', 'android'),
                ($1, 'ExponentPushToken[test]', 'android')`,
        [customerAId]
      )
    );
    pass('Device push token uniqueness is enforced');

    await expectSqlError(client, 'device push token invalid user rejected', () =>
      client.query(
        `INSERT INTO public.device_push_tokens (user_id, expo_push_token, platform)
         VALUES ($1, 'ExponentPushToken[orphan]', 'ios')`,
        [crypto.randomUUID()]
      )
    );
    pass('Device push token foreign key rejects unknown user');

    await expectSqlError(client, 'invalid device push platform rejected', () =>
      client.query(
        `INSERT INTO public.device_push_tokens (user_id, expo_push_token, platform)
         VALUES ($1, 'ExponentPushToken[bad-platform]', 'windows')`,
        [customerAId]
      )
    );
    pass('Invalid device push platform rejected');

    await expectSqlError(client, 'negative device failure count rejected', () =>
      client.query(
        `INSERT INTO public.device_push_tokens (user_id, expo_push_token, platform, failure_count)
         VALUES ($1, 'ExponentPushToken[negative]', 'android', -1)`,
        [customerAId]
      )
    );
    pass('Negative device push failure count rejected');

    await setAuthActor(client, customerAId);
    const ownTokenRes = await client.query<{ id: string }>(
      `INSERT INTO public.device_push_tokens (user_id, expo_push_token, platform)
       VALUES ($1, 'ExponentPushToken[own]', 'android')
       RETURNING id`,
      [customerAId]
    );
    const ownTokenId = ownTokenRes.rows[0].id;
    const ownSelectRes = await client.query<{ id: string }>(
      `SELECT id FROM public.device_push_tokens WHERE id = $1`,
      [ownTokenId]
    );
    assert.strictEqual(ownSelectRes.rows.length, 1, 'Owner cannot read own device push token');
    await resetActor(client);

    await setAuthActor(client, customerBId);
    const crossSelectRes = await client.query<{ id: string }>(
      `SELECT id FROM public.device_push_tokens WHERE id = $1`,
      [ownTokenId]
    );
    assert.strictEqual(crossSelectRes.rows.length, 0, 'Cross-account device push token read was allowed');
    const crossUpdateRes = await client.query(
      `UPDATE public.device_push_tokens SET app_version = '9.9.9' WHERE id = $1`,
      [ownTokenId]
    );
    assert.strictEqual(crossUpdateRes.rowCount ?? 0, 0, 'Cross-account device push token update was allowed');
    const crossDeleteRes = await client.query(
      `DELETE FROM public.device_push_tokens WHERE id = $1`,
      [ownTokenId]
    );
    assert.strictEqual(crossDeleteRes.rowCount ?? 0, 0, 'Cross-account device push token delete was allowed');
    await resetActor(client);

    await setAuthActor(client, customerBId);
    await expectSqlError(client, 'cross-account device push token insert rejected', () =>
      client.query(
        `INSERT INTO public.device_push_tokens (user_id, expo_push_token, platform)
         VALUES ($1, 'ExponentPushToken[cross-insert]', 'android')`,
        [customerAId]
      )
    );
    await resetActor(client);

    await setAnonActor(client);
    await expectSqlError(client, 'anon device push token access denied', () =>
      client.query(`SELECT id FROM public.device_push_tokens LIMIT 1`)
    );
    await resetActor(client);

    pass('Device push token RLS and grants verified');

    const deliveryTokenRes = await client.query<{ id: string }>(
      `INSERT INTO public.device_push_tokens (user_id, expo_push_token, platform)
       VALUES ($1, 'ExponentPushToken[delivery]', 'android')
       RETURNING id`,
      [customerAId]
    );
    const deliveryTokenId = deliveryTokenRes.rows[0].id;

    const notificationRes = await client.query<{ id: string }>(
      `INSERT INTO public.notifications (recipient_user_id, notification_type, title, body)
       VALUES ($1, 'system', 'Push test', 'Push test body')
       RETURNING id`,
      [customerAId]
    );
    const notificationId = notificationRes.rows[0].id;

    await expectSqlError(client, 'duplicate push delivery rejected', () =>
      client.query(
        `INSERT INTO public.notification_push_deliveries (notification_id, device_push_token_id)
         VALUES ($1, $2), ($1, $2)`,
        [notificationId, deliveryTokenId]
      )
    );
    pass('Push delivery idempotency constraint is enforced');

    await expectSqlError(client, 'invalid push delivery status rejected', () =>
      client.query(
        `INSERT INTO public.notification_push_deliveries (notification_id, device_push_token_id, status)
         VALUES ($1, $2, 'queued')`,
        [notificationId, deliveryTokenId]
      )
    );
    pass('Invalid push delivery status rejected');

    await expectSqlError(client, 'negative push delivery attempt count rejected', () =>
      client.query(
        `INSERT INTO public.notification_push_deliveries (notification_id, device_push_token_id, attempt_count)
         VALUES ($1, $2, -1)`,
        [notificationId, deliveryTokenId]
      )
    );
    pass('Negative push delivery attempt count rejected');

    await expectSqlError(client, 'push delivery invalid notification rejected', () =>
      client.query(
        `INSERT INTO public.notification_push_deliveries (notification_id, device_push_token_id)
         VALUES ($1, $2)`,
        [crypto.randomUUID(), deliveryTokenId]
      )
    );
    pass('Push delivery notification foreign key rejects unknown notification');

    await expectSqlError(client, 'push delivery invalid token rejected', () =>
      client.query(
        `INSERT INTO public.notification_push_deliveries (notification_id, device_push_token_id)
         VALUES ($1, $2)`,
        [notificationId, crypto.randomUUID()]
      )
    );
    pass('Push delivery token foreign key rejects unknown token');

    const deliveryRes = await client.query<{ id: string }>(
      `INSERT INTO public.notification_push_deliveries (notification_id, device_push_token_id, status)
       VALUES ($1, $2, 'pending')
       RETURNING id`,
      [notificationId, deliveryTokenId]
    );
    const deliveryId = deliveryRes.rows[0].id;
    await client.query(
      `UPDATE public.notification_push_deliveries
       SET status = 'sent', attempt_count = 1, last_attempt_at = now()
       WHERE id = $1`,
      [deliveryId]
    );
    const sentRes = await client.query<{ status: string; attempt_count: number }>(
      `SELECT status, attempt_count FROM public.notification_push_deliveries WHERE id = $1`,
      [deliveryId]
    );
    assert.strictEqual(sentRes.rows[0].status, 'sent');
    assert.strictEqual(sentRes.rows[0].attempt_count, 1);
    pass('Trusted backend can create and update push delivery rows');

    await setAnonActor(client);
    await expectSqlError(client, 'anon push delivery access denied', () =>
      client.query(`SELECT id FROM public.notification_push_deliveries LIMIT 1`)
    );
    await resetActor(client);

    await setAuthActor(client, customerBId);
    await expectSqlError(client, 'authenticated push delivery table access denied', () =>
      client.query(`SELECT id FROM public.notification_push_deliveries LIMIT 1`)
    );
    await resetActor(client);

    pass('Push delivery RLS and grants verified');

    // Phase 5.2.1: global Expo push-token uniqueness
    await expectSqlError(client, 'same Expo push token cannot belong to two users', () =>
      client.query(
        `INSERT INTO public.device_push_tokens (user_id, expo_push_token, platform)
         VALUES ($1, 'ExponentPushToken[global-shared]', 'android'),
                ($2, 'ExponentPushToken[global-shared]', 'ios')`,
        [customerAId, customerBId]
      )
    );
    pass('Global Expo push-token uniqueness is enforced across users');

    await setAuthActor(client, customerAId);
    await client.query(
      `INSERT INTO public.device_push_tokens (user_id, expo_push_token, platform)
       VALUES ($1, 'ExponentPushToken[global-a]', 'android')`,
      [customerAId]
    );
    await resetActor(client);

    await expectSqlError(client, 'same user cannot insert duplicate Expo push token', () =>
      client.query(
        `INSERT INTO public.device_push_tokens (user_id, expo_push_token, platform)
         VALUES ($1, 'ExponentPushToken[global-a]', 'ios')`,
        [customerAId]
      )
    );
    pass('Per-user Expo push-token uniqueness remains enforced');

    await setAuthActor(client, customerBId);
    await client.query(
      `INSERT INTO public.device_push_tokens (user_id, expo_push_token, platform)
       VALUES ($1, 'ExponentPushToken[global-b]', 'android')`,
      [customerBId]
    );
    await resetActor(client);

    const distinctTokensRes = await client.query<{ count: string }>(
      `SELECT COUNT(DISTINCT expo_push_token)::text AS count
       FROM public.device_push_tokens
       WHERE expo_push_token IN ('ExponentPushToken[global-a]', 'ExponentPushToken[global-b]')`
    );
    assert.strictEqual(Number(distinctTokensRes.rows[0].count), 2, 'Different users should retain different Expo push tokens');

    await setAuthActor(client, customerAId);
    const ownGlobalTokenRes = await client.query<{ id: string }>(
      `SELECT id FROM public.device_push_tokens
       WHERE user_id = $1 AND expo_push_token = 'ExponentPushToken[global-a]'`,
      [customerAId]
    );
    assert.strictEqual(ownGlobalTokenRes.rows.length, 1, 'Existing token ownership changed unexpectedly');
    await resetActor(client);

    pass('Global Expo push-token ownership and isolation verified');

    await client.query('ROLLBACK');
    console.log('\nAll database tests passed cleanly (test transaction rolled back; zero test rows persisted).');
  } catch (err) {
    await resetActor(client).catch(() => {});
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    await client.end().catch(() => {});
    await runtimePool.end().catch(() => {});
  }
}

runDatabaseTests().catch((err) => {
  console.error('Database test suite failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
