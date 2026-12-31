import assert from 'node:assert/strict';
import { PoolClient } from 'pg';

import {
  adminReviewIdParamSchema,
  listAdminReviewsQuerySchema,
  updateAdminReviewVisibilitySchema,
} from '../modules/admin/adminReviews.schemas';
import {
  AdminReviewsServiceDeps,
  listAdminReviews,
  updateAdminReviewVisibility,
} from '../modules/admin/adminReviews.service';
import { listPublicProductReviews } from '../modules/reviews/reviews.service';
import { AppError } from '../utils/errors';

const ADMIN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PROD_1 = '11111111-1111-4111-8111-111111111111';
const PROD_2 = '22222222-2222-4222-8222-222222222222';
const REV_1 = '33333333-3333-4333-8333-333333333333';
const REV_2 = '44444444-4444-4444-8444-444444444444';
const REV_MISSING = '99999999-9999-4999-8999-999999999999';

interface Row {
  id: string;
  product_id: string;
  product_name: string;
  order_item_id: string;
  order_reference: string | null;
  rating: number;
  title: string | null;
  comment: string | null;
  is_visible: boolean;
  reviewer_name: string | null;
  created_at: string;
  updated_at: string;
}

function makeDeps(rows: Row[]): {
  adminDeps: AdminReviewsServiceDeps;
  getLastUserId: () => string | undefined;
} {
  let lastUserId: string | undefined;

  const client = {
    query: async (sql: string, params: unknown[] = []) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();

      if (normalized.startsWith('UPDATE public.reviews SET is_visible = $1')) {
        const isVisible = Boolean(params[0]);
        const id = String(params[1]);
        const found = rows.find((r) => r.id === id);
        if (!found) return { rows: [], rowCount: 0 };
        found.is_visible = isVisible;
        found.updated_at = '2026-12-30T15:00:00.000Z';
        return { rows: [{ id: found.id }], rowCount: 1 };
      }

      if (normalized.includes('WHERE r.id = $1')) {
        const id = String(params[0]);
        const found = rows.find((r) => r.id === id);
        return { rows: found ? [{ ...found }] : [], rowCount: found ? 1 : 0 };
      }

      if (normalized.startsWith('SELECT COUNT(*)::text AS total FROM public.reviews r')) {
        const filtered = applyFilter(rows, normalized, params);
        return { rows: [{ total: String(filtered.length) }], rowCount: 1 };
      }

      if (normalized.startsWith('SELECT r.id, r.product_id, p.name AS product_name')) {
        const filtered = applyFilter(rows, normalized, params.slice(0, -2));
        const limit = Number(params[params.length - 2]);
        const offset = Number(params[params.length - 1]);
        const sorted = [...filtered].sort((a, b) =>
          b.created_at.localeCompare(a.created_at)
        );
        return { rows: sorted.slice(offset, offset + limit), rowCount: sorted.length };
      }

      throw new Error(`Unexpected SQL: ${normalized}`);
    },
  } as unknown as PoolClient;

  return {
    adminDeps: {
      runAsAuthenticated: async (userId, fn) => {
        lastUserId = userId;
        return fn(client);
      },
    },
    getLastUserId: () => lastUserId,
  };
}

function applyFilter(rows: Row[], sql: string, params: unknown[]): Row[] {
  let result = [...rows];
  let paramIdx = 0;

  if (sql.includes('r.is_visible = TRUE')) {
    result = result.filter((r) => r.is_visible);
  } else if (sql.includes('r.is_visible = FALSE')) {
    result = result.filter((r) => !r.is_visible);
  }

  if (sql.includes('r.rating = $')) {
    const rating = Number(params[paramIdx++]);
    result = result.filter((r) => r.rating === rating);
  }

  if (sql.includes('r.product_id = $')) {
    const pid = String(params[paramIdx++]);
    result = result.filter((r) => r.product_id === pid);
  }

  if (sql.includes('ILIKE $')) {
    const q = String(params[paramIdx++]).replace(/^%|%$/g, '').toLowerCase();
    result = result.filter(
      (r) =>
        (r.title ?? '').toLowerCase().includes(q) ||
        (r.comment ?? '').toLowerCase().includes(q) ||
        r.product_name.toLowerCase().includes(q) ||
        (r.reviewer_name ?? '').toLowerCase().includes(q)
    );
  }

  return result;
}

function seedRows(): Row[] {
  return [
    {
      id: REV_1,
      product_id: PROD_1,
      product_name: 'Woven Basket',
      order_item_id: 'oi-1',
      order_reference: 'AC-1001',
      rating: 5,
      title: 'Lovely basket',
      comment: 'Handwoven perfection.',
      is_visible: true,
      reviewer_name: 'Abebe',
      created_at: '2026-12-10T00:00:00.000Z',
      updated_at: '2026-12-10T00:00:00.000Z',
    },
    {
      id: REV_2,
      product_id: PROD_2,
      product_name: 'Clay Coffee Pot',
      order_item_id: 'oi-2',
      order_reference: 'AC-1002',
      rating: 1,
      title: 'Spam review',
      comment: 'Buy cheap stuff elsewhere',
      is_visible: false,
      reviewer_name: null,
      created_at: '2026-12-12T00:00:00.000Z',
      updated_at: '2026-12-12T00:00:00.000Z',
    },
  ];
}

async function runTests() {
  let passed = 0;
  async function test(name: string, fn: () => Promise<void> | void) {
    await fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  }

  await test('1. admin can list reviews with pagination and newest-first order', async () => {
    const rows = seedRows();
    const { adminDeps, getLastUserId } = makeDeps(rows);
    const res = await listAdminReviews(
      ADMIN_ID,
      { page: 1, limit: 1, visibility: 'all' },
      adminDeps
    );
    assert.equal(getLastUserId(), ADMIN_ID);
    assert.equal(res.reviews.length, 1);
    assert.equal(res.reviews[0].id, REV_2);
    assert.equal(res.reviews[0].reviewer_name, 'Verified Buyer');
    assert.equal(res.pagination.total, 2);
    assert.equal(res.pagination.total_pages, 2);
  });

  await test('2. visible-only and hidden-only filters work', async () => {
    const rows = seedRows();
    const { adminDeps } = makeDeps(rows);
    const vis = await listAdminReviews(ADMIN_ID, { page: 1, limit: 10, visibility: 'visible' }, adminDeps);
    assert.deepEqual(vis.reviews.map((r) => r.id), [REV_1]);

    const hid = await listAdminReviews(ADMIN_ID, { page: 1, limit: 10, visibility: 'hidden' }, adminDeps);
    assert.deepEqual(hid.reviews.map((r) => r.id), [REV_2]);
  });

  await test('3. rating, product_id, and search filters work', async () => {
    const rows = seedRows();
    const { adminDeps } = makeDeps(rows);
    const byRating = await listAdminReviews(
      ADMIN_ID,
      { page: 1, limit: 10, visibility: 'all', rating: 5 },
      adminDeps
    );
    assert.deepEqual(byRating.reviews.map((r) => r.id), [REV_1]);

    const byProd = await listAdminReviews(
      ADMIN_ID,
      { page: 1, limit: 10, visibility: 'all', product_id: PROD_2 },
      adminDeps
    );
    assert.deepEqual(byProd.reviews.map((r) => r.id), [REV_2]);

    const bySearch = await listAdminReviews(
      ADMIN_ID,
      { page: 1, limit: 10, visibility: 'all', search: 'basket' },
      adminDeps
    );
    assert.deepEqual(bySearch.reviews.map((r) => r.id), [REV_1]);
  });

  await test('4. invalid query, param, and visibility body schemas are rejected', () => {
    assert.equal(listAdminReviewsQuerySchema.safeParse({ limit: 51 }).success, false);
    assert.equal(listAdminReviewsQuerySchema.safeParse({ visibility: 'deleted' }).success, false);
    assert.equal(listAdminReviewsQuerySchema.safeParse({ rating: 6 }).success, false);
    assert.equal(adminReviewIdParamSchema.safeParse({ reviewId: 'bad' }).success, false);
    assert.equal(updateAdminReviewVisibilitySchema.safeParse({ is_visible: 'true' }).success, false);
    assert.equal(
      updateAdminReviewVisibilitySchema.safeParse({ is_visible: false, rating: 1 }).success,
      false
    );
    assert.equal(
      updateAdminReviewVisibilitySchema.safeParse({ is_visible: false, comment: 'x' }).success,
      false
    );
  });

  await test('5. admin can hide a visible review and restore a hidden review (idempotent)', async () => {
    const rows = seedRows();
    const { adminDeps } = makeDeps(rows);

    const hidden = await updateAdminReviewVisibility(ADMIN_ID, REV_1, false, adminDeps);
    assert.equal(hidden.is_visible, false);

    const stillHidden = await updateAdminReviewVisibility(ADMIN_ID, REV_1, false, adminDeps);
    assert.equal(stillHidden.is_visible, false);

    const restored = await updateAdminReviewVisibility(ADMIN_ID, REV_1, true, adminDeps);
    assert.equal(restored.is_visible, true);
  });

  await test('6. missing review returns 404 REVIEW_NOT_FOUND', async () => {
    const rows = seedRows();
    const { adminDeps } = makeDeps(rows);
    await assert.rejects(
      () => updateAdminReviewVisibility(ADMIN_ID, REV_MISSING, false, adminDeps),
      (err: unknown) =>
        err instanceof AppError && err.statusCode === 404 && err.code === 'REVIEW_NOT_FOUND'
    );
  });

  await test('7. hidden reviews are immediately excluded from public aggregates', async () => {
    const rows = seedRows();
    rows[1].product_id = PROD_1;
    rows[1].is_visible = true;
    const { adminDeps } = makeDeps(rows);

    const publicClient = {
      query: async (sql: string, params: unknown[] = []) => {
        const normalized = sql.replace(/\s+/g, ' ').trim();
        if (normalized.startsWith('SELECT id FROM public.products')) {
          return { rows: [{ id: String(params[0]) }], rowCount: 1 };
        }
        if (normalized.includes('ROUND(AVG(rating)::numeric, 2)::text AS average_rating')) {
          const visible = rows.filter((r) => r.product_id === params[0] && r.is_visible);
          const avg =
            visible.length === 0
              ? null
              : (visible.reduce((s, r) => s + r.rating, 0) / visible.length).toFixed(2);
          return { rows: [{ review_count: String(visible.length), average_rating: avg }], rowCount: 1 };
        }
        const visible = rows.filter((r) => r.product_id === params[0] && r.is_visible);
        return { rows: visible, rowCount: visible.length };
      },
    } as unknown as PoolClient;

    const before = await listPublicProductReviews(PROD_1, { page: 1, limit: 10 }, {
      runAsAnonymous: async (fn) => fn(publicClient),
    });
    assert.equal(before.summary.review_count, 2);
    assert.equal(before.summary.average_rating, 3);

    await updateAdminReviewVisibility(ADMIN_ID, REV_2, false, adminDeps);

    const after = await listPublicProductReviews(PROD_1, { page: 1, limit: 10 }, {
      runAsAnonymous: async (fn) => fn(publicClient),
    });
    assert.equal(after.summary.review_count, 1);
    assert.equal(after.summary.average_rating, 5);
  });

  console.log(`\nALL ${passed}/${passed} ADMIN REVIEW API TESTS PASSED.`);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
