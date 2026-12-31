import assert from 'node:assert/strict';
import { PoolClient } from 'pg';

import {
  createReviewSchema,
  listProductReviewsQuerySchema,
  productIdParamSchema,
  reviewIdParamSchema,
  updateReviewSchema,
} from '../modules/reviews/reviews.schemas';
import {
  createCustomerReview,
  deleteCustomerReview,
  listPublicProductReviews,
  ReviewsServiceDeps,
  updateCustomerReview,
} from '../modules/reviews/reviews.service';
import { AppError } from '../utils/errors';

const PRODUCT_ID = '11111111-1111-4111-8111-111111111111';
const ORDER_ITEM_ID = '22222222-2222-4222-8222-222222222222';
const REVIEW_ID = '33333333-3333-4333-8333-333333333333';
const CUSTOMER_ID = '44444444-4444-4444-8444-444444444444';
const OTHER_CUSTOMER_ID = '55555555-5555-4555-8555-555555555555';

interface MockDbState {
  publishedProducts: Set<string>;
  orderItems: Map<
    string,
    { product_id: string; order_customer_id: string; order_status: string }
  >;
  reviews: {
    id: string;
    order_item_id: string;
    product_id: string;
    customer_id: string;
    rating: number;
    title: string | null;
    comment: string | null;
    is_visible: boolean;
    created_at: string;
    updated_at: string;
  }[];
  lastRole?: string;
  lastUserId?: string;
}

function createMockDeps(state: MockDbState): ReviewsServiceDeps {
  const makeClient = (userId: string | null): PoolClient => {
    const query = async (sql: string, params: unknown[] = []) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();

      if (normalized.startsWith('SELECT id FROM public.products')) {
        const id = String(params[0]);
        return {
          rows: state.publishedProducts.has(id) ? [{ id }] : [],
          rowCount: state.publishedProducts.has(id) ? 1 : 0,
        };
      }

      if (normalized.includes('ROUND(AVG(rating)::numeric, 2)::text AS average_rating')) {
        const productId = String(params[0]);
        const visible = state.reviews.filter(
          (r) => r.product_id === productId && r.is_visible
        );
        const count = visible.length;
        const avg =
          count === 0
            ? null
            : (visible.reduce((acc, r) => acc + r.rating, 0) / count).toFixed(2);
        return {
          rows: [{ review_count: String(count), average_rating: avg }],
          rowCount: 1,
        };
      }

      if (normalized.startsWith('SELECT id, rating, title, comment, created_at, updated_at FROM public.reviews')) {
        const productId = String(params[0]);
        const limit = Number(params[1]);
        const offset = Number(params[2]);
        const visible = state.reviews
          .filter((r) => r.product_id === productId && r.is_visible)
          .sort((a, b) => b.created_at.localeCompare(a.created_at));
        const sliced = visible.slice(offset, offset + limit).map((r) => ({
          id: r.id,
          rating: r.rating,
          title: r.title,
          comment: r.comment,
          created_at: r.created_at,
          updated_at: r.updated_at,
        }));
        return { rows: sliced, rowCount: sliced.length };
      }

      if (normalized.startsWith('SELECT oi.product_id, o.customer_id AS order_customer_id')) {
        const itemId = String(params[0]);
        const item = state.orderItems.get(itemId);
        return { rows: item ? [item] : [], rowCount: item ? 1 : 0 };
      }

      if (normalized.startsWith('INSERT INTO public.reviews')) {
        const [order_item_id, product_id, customer_id, rating, title, comment] =
          params as [string, string, string, number, string | null, string | null];
        if (state.reviews.some((r) => r.order_item_id === order_item_id)) {
          const err = Object.assign(new Error('duplicate key value'), { code: '23505' });
          throw err;
        }
        const now = '2026-12-30T12:00:00.000Z';
        const row = {
          id: REVIEW_ID,
          order_item_id,
          product_id,
          customer_id,
          rating,
          title,
          comment,
          is_visible: true,
          created_at: now,
          updated_at: now,
        };
        state.reviews.push(row);
        return { rows: [row], rowCount: 1 };
      }

      if (normalized.startsWith('UPDATE public.reviews SET')) {
        const id = String(params[params.length - 2]);
        const ownerId = String(params[params.length - 1]);
        const target = state.reviews.find(
          (r) => r.id === id && r.customer_id === ownerId
        );
        if (!target) return { rows: [], rowCount: 0 };

        const setClause = normalized.split('SET ')[1].split(' WHERE ')[0];
        const assignments = setClause.split(',').map((s) => s.trim());
        assignments.forEach((assign, idx) => {
          const field = assign.split('=')[0].trim();
          const val = params[idx];
          if (field === 'rating') target.rating = Number(val);
          if (field === 'title') target.title = (val as string | null) ?? null;
          if (field === 'comment') target.comment = (val as string | null) ?? null;
        });
        target.updated_at = '2026-12-30T13:00:00.000Z';
        return { rows: [{ ...target }], rowCount: 1 };
      }

      if (normalized.startsWith('DELETE FROM public.reviews')) {
        const id = String(params[0]);
        const ownerId = String(params[1]);
        const idx = state.reviews.findIndex(
          (r) => r.id === id && r.customer_id === ownerId
        );
        if (idx === -1) return { rows: [], rowCount: 0 };
        const [deleted] = state.reviews.splice(idx, 1);
        return { rows: [{ id: deleted.id }], rowCount: 1 };
      }

      throw new Error(`Unexpected SQL in mock: ${normalized} (userId=${userId})`);
    };

    return { query } as unknown as PoolClient;
  };

  return {
    runAsAnonymous: async (fn) => {
      state.lastRole = 'anon';
      state.lastUserId = undefined;
      return fn(makeClient(null));
    },
    runAsAuthenticated: async (userId, fn) => {
      state.lastRole = 'authenticated';
      state.lastUserId = userId;
      return fn(makeClient(userId));
    },
  };
}

function freshState(): MockDbState {
  return {
    publishedProducts: new Set([PRODUCT_ID]),
    orderItems: new Map([
      [
        ORDER_ITEM_ID,
        {
          product_id: PRODUCT_ID,
          order_customer_id: CUSTOMER_ID,
          order_status: 'delivered',
        },
      ],
    ]),
    reviews: [],
  };
}

async function runTests() {
  let passed = 0;
  async function test(name: string, fn: () => Promise<void> | void) {
    await fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  }

  // 1. Public review listing & pagination (newest first)
  await test('1. public review listing and pagination', async () => {
    const state = freshState();
    state.reviews.push(
      {
        id: 'r-1',
        order_item_id: 'oi-1',
        product_id: PRODUCT_ID,
        customer_id: CUSTOMER_ID,
        rating: 4,
        title: 'Older',
        comment: 'Nice',
        is_visible: true,
        created_at: '2026-12-01T00:00:00.000Z',
        updated_at: '2026-12-01T00:00:00.000Z',
      },
      {
        id: 'r-2',
        order_item_id: 'oi-2',
        product_id: PRODUCT_ID,
        customer_id: CUSTOMER_ID,
        rating: 5,
        title: 'Newer',
        comment: 'Amazing',
        is_visible: true,
        created_at: '2026-12-05T00:00:00.000Z',
        updated_at: '2026-12-05T00:00:00.000Z',
      }
    );
    const deps = createMockDeps(state);
    const res = await listPublicProductReviews(PRODUCT_ID, { page: 1, limit: 1 }, deps);
    assert.equal(state.lastRole, 'anon');
    assert.equal(res.reviews.length, 1);
    assert.equal(res.reviews[0].id, 'r-2');
    assert.equal(res.pagination.total, 2);
    assert.equal(res.pagination.total_pages, 2);
    assert.equal(res.summary.average_rating, 4.5);
    assert.equal(res.summary.review_count, 2);
  });

  // 2. Missing or unpublished product returns 404
  await test('2. missing or unpublished product returns 404', async () => {
    const state = freshState();
    state.publishedProducts.clear();
    const deps = createMockDeps(state);
    await assert.rejects(
      () => listPublicProductReviews(PRODUCT_ID, { page: 1, limit: 10 }, deps),
      (err: unknown) =>
        err instanceof AppError && err.statusCode === 404 && err.code === 'PRODUCT_NOT_FOUND'
    );
  });

  // 3 & 4. Hidden reviews excluded from results, average, and count
  await test('3-4. hidden reviews excluded from results, average, and count', async () => {
    const state = freshState();
    state.reviews.push(
      {
        id: 'vis',
        order_item_id: 'oi-v',
        product_id: PRODUCT_ID,
        customer_id: CUSTOMER_ID,
        rating: 5,
        title: 'Visible',
        comment: 'Great',
        is_visible: true,
        created_at: '2026-12-02T00:00:00.000Z',
        updated_at: '2026-12-02T00:00:00.000Z',
      },
      {
        id: 'hid',
        order_item_id: 'oi-h',
        product_id: PRODUCT_ID,
        customer_id: CUSTOMER_ID,
        rating: 1,
        title: 'Hidden',
        comment: 'Spam',
        is_visible: false,
        created_at: '2026-12-03T00:00:00.000Z',
        updated_at: '2026-12-03T00:00:00.000Z',
      }
    );
    const res = await listPublicProductReviews(
      PRODUCT_ID,
      { page: 1, limit: 10 },
      createMockDeps(state)
    );
    assert.deepEqual(res.reviews.map((r) => r.id), ['vis']);
    assert.equal(res.summary.average_rating, 5);
    assert.equal(res.summary.review_count, 1);
  });

  // 5. No reviewer PII returned
  await test('5. reviewer PII is not returned', async () => {
    const state = freshState();
    state.reviews.push({
      id: 'pub-1',
      order_item_id: ORDER_ITEM_ID,
      product_id: PRODUCT_ID,
      customer_id: CUSTOMER_ID,
      rating: 5,
      title: 'Great',
      comment: 'Loved it',
      is_visible: true,
      created_at: '2026-12-02T00:00:00.000Z',
      updated_at: '2026-12-02T00:00:00.000Z',
    });
    const res = await listPublicProductReviews(
      PRODUCT_ID,
      { page: 1, limit: 10 },
      createMockDeps(state)
    );
    const keys = Object.keys(res.reviews[0]);
    assert.equal(res.reviews[0].reviewer_name, 'Verified Buyer');
    assert.ok(!keys.includes('customer_id'));
    assert.ok(!keys.includes('email'));
    assert.ok(!keys.includes('phone_number'));
    assert.ok(!keys.includes('order_item_id'));
  });

  // 6. Valid verified-purchase review creation
  await test('6. valid verified-purchase review creation', async () => {
    const state = freshState();
    const deps = createMockDeps(state);
    const created = await createCustomerReview(
      CUSTOMER_ID,
      { order_item_id: ORDER_ITEM_ID, rating: 5, title: 'Superb', comment: 'Handmade gem.' },
      deps
    );
    assert.equal(state.lastRole, 'authenticated');
    assert.equal(state.lastUserId, CUSTOMER_ID);
    assert.equal(created.product_id, PRODUCT_ID);
    assert.equal(created.rating, 5);
  });

  // 7. Non-owner order item rejection
  await test('7. non-owner order item rejected with 404', async () => {
    const state = freshState();
    await assert.rejects(
      () =>
        createCustomerReview(
          OTHER_CUSTOMER_ID,
          { order_item_id: ORDER_ITEM_ID, rating: 5 },
          createMockDeps(state)
        ),
      (err: unknown) =>
        err instanceof AppError && err.statusCode === 404 && err.code === 'ORDER_ITEM_NOT_FOUND'
    );
  });

  // 8. Undelivered order rejection
  await test('8. undelivered order rejected with 400 ORDER_NOT_DELIVERED', async () => {
    const state = freshState();
    state.orderItems.set(ORDER_ITEM_ID, {
      product_id: PRODUCT_ID,
      order_customer_id: CUSTOMER_ID,
      order_status: 'shipped',
    });
    await assert.rejects(
      () =>
        createCustomerReview(
          CUSTOMER_ID,
          { order_item_id: ORDER_ITEM_ID, rating: 4 },
          createMockDeps(state)
        ),
      (err: unknown) =>
        err instanceof AppError && err.statusCode === 400 && err.code === 'ORDER_NOT_DELIVERED'
    );
  });

  // 9. Duplicate review returns 409 REVIEW_ALREADY_EXISTS
  await test('9. duplicate review maps 23505 to 409 REVIEW_ALREADY_EXISTS', async () => {
    const state = freshState();
    const deps = createMockDeps(state);
    await createCustomerReview(CUSTOMER_ID, { order_item_id: ORDER_ITEM_ID, rating: 5 }, deps);
    await assert.rejects(
      () => createCustomerReview(CUSTOMER_ID, { order_item_id: ORDER_ITEM_ID, rating: 3 }, deps),
      (err: unknown) =>
        err instanceof AppError && err.statusCode === 409 && err.code === 'REVIEW_ALREADY_EXISTS'
    );
  });

  // 10-12. Schema validations
  await test('10. invalid rating rejected', () => {
    assert.equal(createReviewSchema.safeParse({ order_item_id: ORDER_ITEM_ID, rating: 0 }).success, false);
    assert.equal(createReviewSchema.safeParse({ order_item_id: ORDER_ITEM_ID, rating: 6 }).success, false);
    assert.equal(createReviewSchema.safeParse({ order_item_id: ORDER_ITEM_ID, rating: 3.5 }).success, false);
  });

  await test('11. excessively long title/comment rejected', () => {
    assert.equal(
      createReviewSchema.safeParse({
        order_item_id: ORDER_ITEM_ID,
        rating: 4,
        title: 'a'.repeat(121),
      }).success,
      false
    );
    assert.equal(
      createReviewSchema.safeParse({
        order_item_id: ORDER_ITEM_ID,
        rating: 4,
        comment: 'a'.repeat(1501),
      }).success,
      false
    );
  });

  await test('12. unknown and protected fields rejected', () => {
    assert.equal(
      createReviewSchema.safeParse({
        order_item_id: ORDER_ITEM_ID,
        rating: 5,
        product_id: PRODUCT_ID,
      }).success,
      false
    );
    assert.equal(
      createReviewSchema.safeParse({
        order_item_id: ORDER_ITEM_ID,
        rating: 5,
        customer_id: CUSTOMER_ID,
      }).success,
      false
    );
    assert.equal(
      updateReviewSchema.safeParse({ rating: 4, is_visible: false }).success,
      false
    );
    assert.equal(
      updateReviewSchema.safeParse({ rating: 4, product_id: PRODUCT_ID }).success,
      false
    );
    assert.equal(
      updateReviewSchema.safeParse({ rating: 4, order_item_id: ORDER_ITEM_ID }).success,
      false
    );
    assert.equal(
      updateReviewSchema.safeParse({ rating: 4, customer_id: CUSTOMER_ID }).success,
      false
    );
  });

  // 13-14. Owner-only edit & non-owner rejected
  await test('13. owner-only edit succeeds', async () => {
    const state = freshState();
    const deps = createMockDeps(state);
    await createCustomerReview(CUSTOMER_ID, { order_item_id: ORDER_ITEM_ID, rating: 4, title: 'Good' }, deps);
    const updated = await updateCustomerReview(CUSTOMER_ID, REVIEW_ID, { rating: 5, title: null }, deps);
    assert.equal(updated.rating, 5);
    assert.equal(updated.title, null);
  });

  await test('14. non-owner edit returns 404', async () => {
    const state = freshState();
    const deps = createMockDeps(state);
    await createCustomerReview(CUSTOMER_ID, { order_item_id: ORDER_ITEM_ID, rating: 4 }, deps);
    await assert.rejects(
      () => updateCustomerReview(OTHER_CUSTOMER_ID, REVIEW_ID, { rating: 1 }, deps),
      (err: unknown) =>
        err instanceof AppError && err.statusCode === 404 && err.code === 'REVIEW_NOT_FOUND'
    );
  });

  // 15-16. Owner-only delete & non-owner rejected
  await test('15-16. owner delete succeeds and non-owner delete returns 404', async () => {
    const state = freshState();
    const deps = createMockDeps(state);
    await createCustomerReview(CUSTOMER_ID, { order_item_id: ORDER_ITEM_ID, rating: 4 }, deps);
    await assert.rejects(
      () => deleteCustomerReview(OTHER_CUSTOMER_ID, REVIEW_ID, deps),
      (err: unknown) =>
        err instanceof AppError && err.statusCode === 404 && err.code === 'REVIEW_NOT_FOUND'
    );
    const deleted = await deleteCustomerReview(CUSTOMER_ID, REVIEW_ID, deps);
    assert.deepEqual(deleted, { deleted_review_id: REVIEW_ID });
    assert.equal(state.reviews.length, 0);
  });

  // 17. Empty PATCH body and query/param bounds rejected
  await test('17. empty PATCH body and invalid query/params rejected', () => {
    assert.equal(updateReviewSchema.safeParse({}).success, false);
    assert.equal(listProductReviewsQuerySchema.safeParse({ limit: 51 }).success, false);
    assert.equal(listProductReviewsQuerySchema.safeParse({ page: 0 }).success, false);
    assert.equal(productIdParamSchema.safeParse({ productId: 'bad' }).success, false);
    assert.equal(reviewIdParamSchema.safeParse({ reviewId: 'bad' }).success, false);
  });

  console.log(`\nALL ${passed}/${passed} REVIEW API TESTS PASSED.`);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
