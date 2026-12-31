import assert from 'node:assert/strict';

import { pool } from '../config/db';
import { getCustomerOrderById } from '../modules/orders/orders.service';
import { AppError } from '../utils/errors';

const CUSTOMER_A = '11111111-1111-4111-8111-111111111111';
const CUSTOMER_B = '22222222-2222-4222-8222-222222222222';
const ORDER_DELIVERED = '33333333-3333-4333-8333-333333333333';
const ORDER_SHIPPED = '44444444-4444-4444-8444-444444444444';
const ITEM_1 = '55555555-5555-4555-8555-555555555555';
const ITEM_2 = '66666666-6666-4666-8666-666666666666';
const ITEM_SHIPPED = '77777777-7777-4777-8777-777777777777';
const PROD_1 = '88888888-8888-4888-8888-888888888888';
const PROD_2 = '99999999-9999-4999-8999-999999999999';
const VARIANT_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ARTISAN_1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const REV_1 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const REV_2 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const REV_FOREIGN = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

const ALLOWED_REVIEW_KEYS = [
  'comment',
  'created_at',
  'id',
  'is_visible',
  'order_item_id',
  'product_id',
  'rating',
  'title',
  'updated_at',
].sort();

const ALLOWED_ITEM_KEYS = [
  'artisan_name_snapshot',
  'artisan_profile_id',
  'id',
  'image_url_snapshot',
  'line_total_etb',
  'product_id',
  'product_name_snapshot',
  'product_variant_id',
  'quantity',
  'review',
  'selected_variations_snapshot',
  'unit_price_etb',
  'variant_title_snapshot',
].sort();

interface MockOrder {
  id: string;
  order_reference: string;
  customer_id: string;
  order_status: string;
  subtotal_etb: number;
  delivery_fee_etb: number;
  total_etb: number;
  total_quantity: number;
  currency: string;
  idempotency_key: string | null;
  cancellation_reason: string | null;
  cancelled_at: string | null;
  placed_at: string;
  created_at: string;
  updated_at: string;
}

interface MockItem {
  id: string;
  order_id: string;
  product_id: string;
  product_variant_id: string;
  artisan_profile_id: string;
  product_name_snapshot: string;
  artisan_name_snapshot: string;
  variant_title_snapshot: string;
  selected_variations_snapshot: Record<string, unknown> | null;
  image_url_snapshot: string | null;
  quantity: number;
  unit_price_etb: number;
  line_total_etb: number;
}

interface MockReview {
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
}

interface MockState {
  orders: MockOrder[];
  items: MockItem[];
  reviews: MockReview[];
  recordedQueries: Array<{ sql: string; params: unknown[] }>;
  activeQueries: number;
  maxConcurrentQueries: number;
}

function makeOrder(id: string, customer_id: string, order_status: string): MockOrder {
  const ts = '2026-12-20T10:00:00.000Z';
  return {
    id,
    order_reference: `AC-${id.slice(0, 8)}`,
    customer_id,
    order_status,
    subtotal_etb: 1500,
    delivery_fee_etb: 0,
    total_etb: 1500,
    total_quantity: 2,
    currency: 'ETB',
    idempotency_key: null,
    cancellation_reason: null,
    cancelled_at: null,
    placed_at: ts,
    created_at: ts,
    updated_at: ts,
  };
}

function makeItem(id: string, order_id: string, product_id: string, name: string): MockItem {
  return {
    id,
    order_id,
    product_id,
    product_variant_id: VARIANT_1,
    artisan_profile_id: ARTISAN_1,
    product_name_snapshot: name,
    artisan_name_snapshot: 'Test Artisan',
    variant_title_snapshot: 'Standard',
    selected_variations_snapshot: {},
    image_url_snapshot: null,
    quantity: 1,
    unit_price_etb: 750,
    line_total_etb: 750,
  };
}

function installMockPool(state: MockState): () => void {
  const originalConnect = pool.connect.bind(pool);

  (pool as any).connect = async () => {
    const client = {
      query: async (sql: string, params: unknown[] = []) => {
        state.activeQueries += 1;
        state.maxConcurrentQueries = Math.max(
          state.maxConcurrentQueries,
          state.activeQueries
        );
        try {
          const normalized = sql.replace(/\s+/g, ' ').trim();
          state.recordedQueries.push({ sql: normalized, params });

          if (
            normalized === 'BEGIN' ||
            normalized === 'COMMIT' ||
            normalized === 'ROLLBACK' ||
            normalized.startsWith('SET LOCAL ROLE') ||
            normalized.startsWith('SELECT set_config(')
          ) {
            return { rows: [], rowCount: 0 };
          }

          if (normalized.includes('FROM public.orders o WHERE o.id = $1 AND o.customer_id = $2')) {
            const [orderId, customerId] = params as [string, string];
            const found = state.orders.find(
              (o) => o.id === orderId && o.customer_id === customerId
            );
            return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
          }

          if (normalized.includes('FROM public.order_items oi LEFT JOIN public.reviews r')) {
            assert.match(
              normalized,
              /LEFT JOIN public\.reviews r ON r\.order_item_id = oi\.id AND r\.customer_id = \$2/,
              'LEFT JOIN must scope reviews by both order_item_id and authenticated customer_id'
            );
            const [orderId, customerId] = params as [string, string];
            const rows = state.items
              .filter((item) => item.order_id === orderId)
              .map((item) => {
                const review = state.reviews.find(
                  (r) =>
                    r.order_item_id === item.id && r.customer_id === customerId
                );
                return {
                  id: item.id,
                  product_id: item.product_id,
                  product_variant_id: item.product_variant_id,
                  artisan_profile_id: item.artisan_profile_id,
                  product_name_snapshot: item.product_name_snapshot,
                  artisan_name_snapshot: item.artisan_name_snapshot,
                  variant_title_snapshot: item.variant_title_snapshot,
                  selected_variations_snapshot: item.selected_variations_snapshot,
                  image_url_snapshot: item.image_url_snapshot,
                  quantity: item.quantity,
                  unit_price_etb: item.unit_price_etb,
                  line_total_etb: item.line_total_etb,
                  review_id: review?.id ?? null,
                  review_order_item_id: review?.order_item_id ?? null,
                  review_product_id: review?.product_id ?? null,
                  review_rating: review?.rating ?? null,
                  review_title: review?.title ?? null,
                  review_comment: review?.comment ?? null,
                  review_is_visible: review?.is_visible ?? null,
                  review_created_at: review?.created_at ?? null,
                  review_updated_at: review?.updated_at ?? null,
                };
              });
            return { rows, rowCount: rows.length };
          }

          if (
            normalized.includes('FROM public.order_addresses') ||
            normalized.includes('FROM public.payments') ||
            normalized.includes('FROM public.deliveries') ||
            normalized.includes('FROM public.delivery_tracking_events')
          ) {
            return { rows: [], rowCount: 0 };
          }

          throw new Error(`Unexpected SQL in mock pool: ${normalized}`);
        } finally {
          state.activeQueries -= 1;
        }
      },
      release: () => {},
    };
    return client;
  };

  return () => {
    (pool as any).connect = originalConnect;
  };
}

function createFreshState(): MockState {
  return {
    orders: [
      makeOrder(ORDER_DELIVERED, CUSTOMER_A, 'delivered'),
      makeOrder(ORDER_SHIPPED, CUSTOMER_A, 'shipped'),
    ],
    items: [
      makeItem(ITEM_1, ORDER_DELIVERED, PROD_1, 'Handwoven Scarf'),
      makeItem(ITEM_2, ORDER_DELIVERED, PROD_2, 'Clay Jebena'),
      makeItem(ITEM_SHIPPED, ORDER_SHIPPED, PROD_1, 'Pending Delivery Scarf'),
    ],
    reviews: [],
    recordedQueries: [],
    activeQueries: 0,
    maxConcurrentQueries: 0,
  };
}

async function runTests() {
  let passed = 0;
  async function test(name: string, fn: () => Promise<void>) {
    await fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  }

  await test('1. delivered order with no reviews returns review: null on all items', async () => {
    const state = createFreshState();
    const restore = installMockPool(state);
    try {
      const result = await getCustomerOrderById(CUSTOMER_A, ORDER_DELIVERED);
      assert.equal(result.items.length, 2);
      for (const item of result.items) {
        assert.deepEqual(Object.keys(item).sort(), ALLOWED_ITEM_KEYS);
        assert.equal(item.review, null);
      }
      assert.equal(state.maxConcurrentQueries, 1);
      const itemQueries = state.recordedQueries.filter((q) =>
        q.sql.includes('FROM public.order_items')
      );
      assert.equal(itemQueries.length, 1, 'should hydrate reviews in a single LEFT JOIN query');
    } finally {
      restore();
    }
  });

  await test('2. hydrates one and multiple reviews with exact item association and allowlist', async () => {
    const state = createFreshState();
    state.reviews.push({
      id: REV_1,
      order_item_id: ITEM_1,
      product_id: PROD_1,
      customer_id: CUSTOMER_A,
      rating: 5,
      title: 'Superb scarf',
      comment: 'Loved the weave',
      is_visible: true,
      created_at: '2026-12-21T00:00:00.000Z',
      updated_at: '2026-12-21T00:00:00.000Z',
    });
    const restore = installMockPool(state);
    try {
      const oneReview = await getCustomerOrderById(CUSTOMER_A, ORDER_DELIVERED);
      const item1 = oneReview.items.find((i) => i.id === ITEM_1)!;
      const item2 = oneReview.items.find((i) => i.id === ITEM_2)!;

      assert.ok(item1.review);
      assert.deepEqual(Object.keys(item1.review).sort(), ALLOWED_REVIEW_KEYS);
      assert.equal(item1.review.id, REV_1);
      assert.equal(item1.review.order_item_id, ITEM_1);
      assert.equal(item1.review.rating, 5);
      assert.equal(item2.review, null);

      // Verify no PII keys leaked
      const serialized = JSON.stringify(item1.review);
      assert.ok(!serialized.includes('customer_id'));
      assert.ok(!serialized.includes('email'));
      assert.ok(!serialized.includes('phone_number'));

      // Add second review
      state.reviews.push({
        id: REV_2,
        order_item_id: ITEM_2,
        product_id: PROD_2,
        customer_id: CUSTOMER_A,
        rating: 4,
        title: null,
        comment: 'Great craft',
        is_visible: false,
        created_at: '2026-12-22T00:00:00.000Z',
        updated_at: '2026-12-22T00:00:00.000Z',
      });

      const twoReviews = await getCustomerOrderById(CUSTOMER_A, ORDER_DELIVERED);
      assert.equal(twoReviews.items.find((i) => i.id === ITEM_1)!.review?.id, REV_1);
      const hiddenReview = twoReviews.items.find((i) => i.id === ITEM_2)!.review;
      assert.ok(hiddenReview, 'owner must still see their own hidden review');
      assert.equal(hiddenReview.id, REV_2);
      assert.equal(hiddenReview.is_visible, false);
      assert.equal(hiddenReview.title, null);
    } finally {
      restore();
    }
  });

  await test('3. enforces customer ownership and excludes foreign visible reviews', async () => {
    const state = createFreshState();
    state.reviews.push({
      id: REV_FOREIGN,
      order_item_id: ITEM_1,
      product_id: PROD_1,
      customer_id: CUSTOMER_B,
      rating: 1,
      title: 'Foreign',
      comment: 'Should never be attached',
      is_visible: true,
      created_at: '2026-12-23T00:00:00.000Z',
      updated_at: '2026-12-23T00:00:00.000Z',
    });
    const restore = installMockPool(state);
    try {
      // Customer B cannot read Customer A's order at all
      await assert.rejects(
        () => getCustomerOrderById(CUSTOMER_B, ORDER_DELIVERED),
        (err: unknown) =>
          err instanceof AppError &&
          err.statusCode === 404 &&
          err.code === 'ORDER_NOT_FOUND'
      );

      // Even if a foreign visible review existed on the item, customer_id scope blocks it
      const detail = await getCustomerOrderById(CUSTOMER_A, ORDER_DELIVERED);
      assert.equal(detail.items.find((i) => i.id === ITEM_1)!.review, null);
      assert.ok(!JSON.stringify(detail).includes(REV_FOREIGN));
    } finally {
      restore();
    }
  });

  await test('4. non-delivered order returns review: null', async () => {
    const state = createFreshState();
    const restore = installMockPool(state);
    try {
      const detail = await getCustomerOrderById(CUSTOMER_A, ORDER_SHIPPED);
      assert.equal(detail.order.order_status, 'shipped');
      assert.equal(detail.items.length, 1);
      assert.equal(detail.items[0].review, null);
    } finally {
      restore();
    }
  });

  await test('5. create -> hydrate -> edit -> hydrate -> delete -> hydrate lifecycle', async () => {
    const state = createFreshState();
    const restore = installMockPool(state);
    try {
      // Initially empty
      let detail = await getCustomerOrderById(CUSTOMER_A, ORDER_DELIVERED);
      assert.equal(detail.items[0].review, null);

      // Create
      state.reviews.push({
        id: REV_1,
        order_item_id: ITEM_1,
        product_id: PROD_1,
        customer_id: CUSTOMER_A,
        rating: 3,
        title: 'Initial',
        comment: 'Okay',
        is_visible: true,
        created_at: '2026-12-24T00:00:00.000Z',
        updated_at: '2026-12-24T00:00:00.000Z',
      });
      detail = await getCustomerOrderById(CUSTOMER_A, ORDER_DELIVERED);
      assert.equal(detail.items[0].review?.rating, 3);
      assert.equal(detail.items[0].review?.title, 'Initial');

      // Edit
      state.reviews[0].rating = 5;
      state.reviews[0].title = 'Updated';
      state.reviews[0].comment = 'Actually wonderful';
      state.reviews[0].updated_at = '2026-12-25T00:00:00.000Z';
      detail = await getCustomerOrderById(CUSTOMER_A, ORDER_DELIVERED);
      assert.equal(detail.items[0].review?.rating, 5);
      assert.equal(detail.items[0].review?.title, 'Updated');
      assert.equal(detail.items[0].review?.comment, 'Actually wonderful');

      // Delete
      state.reviews = [];
      detail = await getCustomerOrderById(CUSTOMER_A, ORDER_DELIVERED);
      assert.equal(detail.items[0].review, null);
      assert.equal(state.maxConcurrentQueries, 1);
    } finally {
      restore();
    }
  });

  console.log(`\nALL ${passed}/${passed} ORDER DETAIL REVIEW HYDRATION TESTS PASSED.`);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
