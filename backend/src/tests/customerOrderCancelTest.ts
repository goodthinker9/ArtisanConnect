import assert from 'node:assert/strict';
import { PoolClient } from 'pg';

import { cancelCustomerOrderSchema } from '../modules/orders/orders.schemas';
import {
  cancelCustomerOrder,
  OrdersServiceDeps,
} from '../modules/orders/orders.service';
import { AppError } from '../utils/errors';

const CUSTOMER_A = '11111111-1111-4111-8111-111111111111';
const CUSTOMER_B = '22222222-2222-4222-8222-222222222222';
const ORDER_ID = '33333333-3333-4333-8333-333333333333';
const ITEM_1 = '44444444-4444-4444-8444-444444444444';
const VAR_1 = '55555555-5555-4555-8555-555555555555';
const PROD_1 = '66666666-6666-4666-8666-666666666666';
const ART_1 = '77777777-7777-4777-8777-777777777777';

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
  stock_restored_at: string | null;
  placed_at: string;
  created_at: string;
  updated_at: string;
}

interface MockPayment {
  id: string;
  order_id: string;
  payment_status: string;
  is_server_verified: boolean;
}

interface MockState {
  orders: MockOrder[];
  payments: MockPayment[];
  items: Array<{ id: string; order_id: string; product_variant_id: string; quantity: number }>;
  variantStock: Map<string, number>;
  lockOrder: string[];
}

function makeDeps(state: MockState): OrdersServiceDeps {
  const makeClient = (): PoolClient => {
    const query = async (sql: string, params: unknown[] = []) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();

      if (normalized.includes('FROM public.orders WHERE id = $1 AND customer_id = $2 FOR UPDATE')) {
        state.lockOrder.push('orders');
        const [orderId, customerId] = params as [string, string];
        const found = state.orders.find(
          (o) => o.id === orderId && o.customer_id === customerId
        );
        return { rows: found ? [{ ...found }] : [], rowCount: found ? 1 : 0 };
      }

      if (normalized.includes('FROM public.payments WHERE order_id = $1 ORDER BY id ASC FOR UPDATE')) {
        state.lockOrder.push('payments');
        const orderId = String(params[0]);
        const rows = state.payments.filter((p) => p.order_id === orderId);
        return { rows, rowCount: rows.length };
      }

      if (normalized.includes('SELECT id, product_variant_id, quantity FROM public.order_items')) {
        const orderId = String(params[0]);
        const rows = state.items.filter((i) => i.order_id === orderId);
        return { rows, rowCount: rows.length };
      }

      if (normalized.startsWith('SELECT id FROM public.product_variants WHERE id = $1 FOR UPDATE')) {
        state.lockOrder.push('variants');
        const variantId = String(params[0]);
        return { rows: [{ id: variantId }], rowCount: 1 };
      }

      if (normalized.startsWith('UPDATE public.product_variants SET stock_quantity = stock_quantity + $1')) {
        const [qty, variantId] = params as [number, string];
        state.variantStock.set(variantId, (state.variantStock.get(variantId) ?? 0) + qty);
        return { rows: [], rowCount: 1 };
      }

      if (normalized.startsWith("UPDATE public.orders SET order_status = 'cancelled'")) {
        const [reason, orderId, customerId] = params as [string | null, string, string];
        const target = state.orders.find(
          (o) => o.id === orderId && o.customer_id === customerId && o.order_status === 'pending'
        );
        if (!target) return { rows: [], rowCount: 0 };
        const now = '2026-12-31T06:00:00.000Z';
        target.order_status = 'cancelled';
        target.cancellation_reason = reason;
        target.cancelled_at = target.cancelled_at ?? now;
        target.stock_restored_at = target.stock_restored_at ?? now;
        target.updated_at = now;
        return { rows: [], rowCount: 1 };
      }

      if (normalized.includes('FROM public.orders o WHERE o.id = $1 AND o.customer_id = $2')) {
        const [orderId, customerId] = params as [string, string];
        const found = state.orders.find(
          (o) => o.id === orderId && o.customer_id === customerId
        );
        return { rows: found ? [{ ...found }] : [], rowCount: found ? 1 : 0 };
      }

      if (normalized.includes('FROM public.order_items oi LEFT JOIN public.reviews r')) {
        const orderId = String(params[0]);
        const rows = state.items
          .filter((i) => i.order_id === orderId)
          .map((i) => ({
            id: i.id,
            product_id: PROD_1,
            product_variant_id: i.product_variant_id,
            artisan_profile_id: ART_1,
            product_name_snapshot: 'Netela',
            artisan_name_snapshot: 'Studio',
            variant_title_snapshot: 'Standard',
            selected_variations_snapshot: {},
            image_url_snapshot: null,
            quantity: i.quantity,
            unit_price_etb: 500,
            line_total_etb: 500 * i.quantity,
            review_id: null,
            review_order_item_id: null,
            review_product_id: null,
            review_rating: null,
            review_title: null,
            review_comment: null,
            review_is_visible: null,
            review_created_at: null,
            review_updated_at: null,
          }));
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

      throw new Error(`Unexpected SQL: ${normalized}`);
    };
    return { query } as unknown as PoolClient;
  };

  return {
    runAsServiceRole: async (fn) => fn(makeClient()),
    runAsAuthenticated: async (_uid, fn) => fn(makeClient()),
  };
}

function freshState(): MockState {
  const ts = '2026-12-30T10:00:00.000Z';
  return {
    orders: [
      {
        id: ORDER_ID,
        order_reference: 'AC-TEST-1',
        customer_id: CUSTOMER_A,
        order_status: 'pending',
        subtotal_etb: 1000,
        delivery_fee_etb: 0,
        total_etb: 1000,
        total_quantity: 2,
        currency: 'ETB',
        idempotency_key: null,
        cancellation_reason: null,
        cancelled_at: null,
        stock_restored_at: null,
        placed_at: ts,
        created_at: ts,
        updated_at: ts,
      },
    ],
    payments: [],
    items: [{ id: ITEM_1, order_id: ORDER_ID, product_variant_id: VAR_1, quantity: 2 }],
    variantStock: new Map([[VAR_1, 3]]),
    lockOrder: [],
  };
}

async function runTests() {
  let passed = 0;
  async function test(name: string, fn: () => Promise<void> | void) {
    await fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  }

  await test('1. cancels own pending unpaid order, locks in order, and restores stock once', async () => {
    const state = freshState();
    const res = await cancelCustomerOrder(
      CUSTOMER_A,
      ORDER_ID,
      '  Ordered by mistake  ',
      makeDeps(state)
    );
    assert.equal(res.order.order_status, 'cancelled');
    assert.equal(res.order.cancellation_reason, 'Ordered by mistake');
    assert.ok(res.order.cancelled_at);
    assert.equal(state.variantStock.get(VAR_1), 5);
    assert.deepEqual(state.lockOrder, ['orders', 'payments', 'variants']);
  });

  await test('2. other customer order returns 404 ORDER_NOT_FOUND without mutating stock', async () => {
    const state = freshState();
    await assert.rejects(
      () => cancelCustomerOrder(CUSTOMER_B, ORDER_ID, 'nope', makeDeps(state)),
      (err: unknown) =>
        err instanceof AppError && err.statusCode === 404 && err.code === 'ORDER_NOT_FOUND'
    );
    assert.equal(state.orders[0].order_status, 'pending');
    assert.equal(state.variantStock.get(VAR_1), 3);
  });

  await test('3. non-pending order returns 409 ORDER_NOT_CANCELLABLE', async () => {
    for (const status of ['confirmed', 'processing', 'shipped', 'delivered', 'cancelled']) {
      const state = freshState();
      state.orders[0].order_status = status;
      await assert.rejects(
        () => cancelCustomerOrder(CUSTOMER_A, ORDER_ID, null, makeDeps(state)),
        (err: unknown) =>
          err instanceof AppError &&
          err.statusCode === 409 &&
          err.code === 'ORDER_NOT_CANCELLABLE'
      );
      assert.equal(state.variantStock.get(VAR_1), 3);
    }
  });

  await test('4. paid or server-verified payment returns 409 ORDER_ALREADY_PAID', async () => {
    const state = freshState();
    state.payments.push({
      id: 'pay-1',
      order_id: ORDER_ID,
      payment_status: 'succeeded',
      is_server_verified: true,
    });
    await assert.rejects(
      () => cancelCustomerOrder(CUSTOMER_A, ORDER_ID, null, makeDeps(state)),
      (err: unknown) =>
        err instanceof AppError &&
        err.statusCode === 409 &&
        err.code === 'ORDER_ALREADY_PAID'
    );
    assert.equal(state.orders[0].order_status, 'pending');
    assert.equal(state.variantStock.get(VAR_1), 3);
  });

  await test('5. repeated cancellation returns 409 and never double-restores stock', async () => {
    const state = freshState();
    const deps = makeDeps(state);
    await cancelCustomerOrder(CUSTOMER_A, ORDER_ID, null, deps);
    assert.equal(state.variantStock.get(VAR_1), 5);

    await assert.rejects(
      () => cancelCustomerOrder(CUSTOMER_A, ORDER_ID, null, deps),
      (err: unknown) =>
        err instanceof AppError &&
        err.statusCode === 409 &&
        err.code === 'ORDER_NOT_CANCELLABLE'
    );
    assert.equal(state.variantStock.get(VAR_1), 5);
  });

  await test('6. cancel schema trims reason, normalizes blank to null, rejects >300 chars and unknown fields', () => {
    assert.deepEqual(cancelCustomerOrderSchema.parse(undefined), {});
    assert.deepEqual(cancelCustomerOrderSchema.parse({ reason: '   ' }), { reason: null });
    assert.deepEqual(cancelCustomerOrderSchema.parse({ reason: '  Changed mind  ' }), {
      reason: 'Changed mind',
    });
    assert.equal(
      cancelCustomerOrderSchema.safeParse({ reason: 'x'.repeat(301) }).success,
      false
    );
    assert.equal(
      cancelCustomerOrderSchema.safeParse({ customer_id: CUSTOMER_B }).success,
      false
    );
  });

  console.log(`\nALL ${passed}/${passed} CUSTOMER ORDER CANCELLATION TESTS PASSED.`);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
