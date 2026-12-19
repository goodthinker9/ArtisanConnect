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

const ALLOWED_REVIEW_FIELDS = [
  'id',
  'previous_status',
  'decision',
  'submission_round',
  'review_notes',
  'rejection_reasons',
  'created_at',
].sort();

export async function runPhase2bArtisanReviewsTests(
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

    const unauth = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me/reviews');
    assert.strictEqual(unauth.status, 401);
    assert.strictEqual(unauth.json.error?.code, 'UNAUTHORIZED');
    pass('Unauthenticated review history request returns 401');

    const customerA = await createAndSignInSupabaseUser(
      `phase2b-review-a-${suffix}@example.com`,
      'Phase2B Review A'
    );
    createdUserIds.push(customerA.id);

    const customerB = await createAndSignInSupabaseUser(
      `phase2b-review-b-${suffix}@example.com`,
      'Phase2B Review B'
    );
    createdUserIds.push(customerB.id);

    const customerC = await createAndSignInSupabaseUser(
      `phase2b-review-c-${suffix}@example.com`,
      'Phase2B Review C'
    );
    createdUserIds.push(customerC.id);

    const customerD = await createAndSignInSupabaseUser(
      `phase2b-review-d-${suffix}@example.com`,
      'Phase2B Review D'
    );
    createdUserIds.push(customerD.id);

    const createA = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me', {
      token: customerA.accessToken,
      body: {
        business_name: 'Review Artisan A',
        slug: `review-artisan-a-${suffix}`,
        craft_specialty: 'Weaving',
        region: 'Addis Ababa',
        city: 'Bole',
      },
    });
    assert.strictEqual(createA.status, 201);
    const profileAId = createA.json.data.artisan_profile.id as string;

    const createB = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me', {
      token: customerB.accessToken,
      body: {
        business_name: 'Review Artisan B',
        slug: `review-artisan-b-${suffix}`,
        craft_specialty: 'Pottery',
        region: 'Oromia',
        city: 'Adama',
      },
    });
    assert.strictEqual(createB.status, 201);
    const profileBId = createB.json.data.artisan_profile.id as string;

    const createD = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me', {
      token: customerD.accessToken,
      body: {
        business_name: 'Empty Review Artisan',
        slug: `empty-review-${suffix}`,
        craft_specialty: 'Weaving',
        region: 'Addis Ababa',
        city: 'Bole',
      },
    });
    assert.strictEqual(createD.status, 201);

    const reviewA1 = crypto.randomUUID();
    const reviewA2 = crypto.randomUUID();
    const reviewB1 = crypto.randomUUID();

    await directClient.query(
      `INSERT INTO public.artisan_verification_reviews
         (id, artisan_profile_id, reviewer_id, previous_status, decision, submission_round, review_notes, rejection_reasons)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
      [
        reviewA1,
        profileAId,
        customerA.id,
        'not_submitted',
        'approved',
        1,
        'First review for artisan A',
        JSON.stringify([]),
      ]
    );

    await directClient.query(
      `INSERT INTO public.artisan_verification_reviews
         (id, artisan_profile_id, reviewer_id, previous_status, decision, submission_round, review_notes, rejection_reasons)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
      [
        reviewA2,
        profileAId,
        customerA.id,
        'approved',
        'suspended',
        2,
        'Second review for artisan A',
        JSON.stringify(['quality issue']),
      ]
    );

    await directClient.query(
      `INSERT INTO public.artisan_verification_reviews
         (id, artisan_profile_id, reviewer_id, previous_status, decision, submission_round, review_notes, rejection_reasons)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
      [
        reviewB1,
        profileBId,
        customerB.id,
        'pending',
        'rejected',
        1,
        'Review for artisan B',
        JSON.stringify(['missing document']),
      ]
    );

    const historyA = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me/reviews', {
      token: customerA.accessToken,
    });
    assert.strictEqual(historyA.status, 200);
    const reviewsA = historyA.json.data.reviews as Array<Record<string, unknown>>;
    assert.strictEqual(reviewsA.length, 2);
    assert.ok(reviewsA.some((review) => review.id === reviewA1));
    assert.ok(reviewsA.some((review) => review.id === reviewA2));
    assert.ok(!reviewsA.some((review) => review.id === reviewB1));
    for (const review of reviewsA) {
      assert.deepStrictEqual(Object.keys(review).sort(), ALLOWED_REVIEW_FIELDS);
      assert.strictEqual(review.reviewer_id, undefined);
      assert.strictEqual(review.storage_path, undefined);
      assert.strictEqual(review.artisan_profile_id, undefined);
    }
    pass('Authenticated artisan retrieves only their own reviews with approved fields');

    const historyB = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me/reviews', {
      token: customerB.accessToken,
    });
    assert.strictEqual(historyB.status, 200);
    const reviewsB = historyB.json.data.reviews as Array<Record<string, unknown>>;
    assert.strictEqual(reviewsB.length, 1);
    assert.strictEqual(reviewsB[0].id, reviewB1);
    assert.ok(!reviewsB.some((review) => review.id === reviewA1 || review.id === reviewA2));
    pass('Another artisan cannot access the first artisan reviews');

    const page1 = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me/reviews?page=1&limit=1', {
      token: customerA.accessToken,
    });
    assert.strictEqual(page1.status, 200);
    assert.strictEqual((page1.json.data.reviews as unknown[]).length, 1);
    assert.strictEqual(page1.json.data.pagination.page, 1);
    assert.strictEqual(page1.json.data.pagination.limit, 1);
    assert.strictEqual(page1.json.data.pagination.total, 2);
    assert.strictEqual(page1.json.data.pagination.total_pages, 2);

    const page2 = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me/reviews?page=2&limit=1', {
      token: customerA.accessToken,
    });
    assert.strictEqual(page2.status, 200);
    assert.strictEqual((page2.json.data.reviews as unknown[]).length, 1);
    assert.strictEqual(page2.json.data.pagination.page, 2);
    pass('Review history pagination works');

    for (const query of [
      '/api/v1/artisans/me/reviews?page=0&limit=1',
      '/api/v1/artisans/me/reviews?page=1&limit=0',
      '/api/v1/artisans/me/reviews?page=1&limit=51',
      '/api/v1/artisans/me/reviews?page=abc&limit=1',
    ]) {
      const invalid = await apiRequest(baseUrl, 'GET', query, {
        token: customerA.accessToken,
      });
      assert.strictEqual(invalid.status, 400, query);
      assert.strictEqual(invalid.json.error?.code, 'VALIDATION_ERROR', query);
    }
    pass('Invalid review history pagination is rejected');

    const noProfile = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me/reviews', {
      token: customerC.accessToken,
    });
    assert.strictEqual(noProfile.status, 404);
    assert.strictEqual(noProfile.json.error?.code, 'ARTISAN_PROFILE_NOT_FOUND');
    pass('User without artisan profile receives 404');

    const emptyHistory = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me/reviews', {
      token: customerD.accessToken,
    });
    assert.strictEqual(emptyHistory.status, 200);
    assert.deepStrictEqual(emptyHistory.json.data.reviews, []);
    assert.strictEqual(emptyHistory.json.data.pagination.total, 0);
    assert.strictEqual(emptyHistory.json.data.pagination.total_pages, 0);
    pass('Empty review history behaves correctly');

    console.log('\\nAll Phase 2B Artisan Reviews API tests passed cleanly!');
  } finally {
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
  runPhase2bArtisanReviewsTests(true).catch((err) => {
    console.error(
      'Phase 2B Artisan Reviews API test suite failed:',
      err instanceof Error ? err.message : err
    );
    process.exit(1);
  });
}