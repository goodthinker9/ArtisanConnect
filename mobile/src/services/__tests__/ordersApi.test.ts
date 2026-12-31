/// <reference types="jest" />

import { ApiError, apiRequest } from '@/lib/api';
import {
  cancelCustomerOrder,
  formatOrderError,
  getCustomerOrder,
} from '@/services/ordersApi';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    apiRequest: jest.fn(),
  };
});

const mockedApiRequest = apiRequest as jest.MockedFunction<typeof apiRequest>;

function buildBaseOrderDetail(items: unknown[]) {
  return {
    order: {
      id: '11111111-1111-4111-8111-111111111111',
      order_reference: 'AC-2026-0001',
      customer_id: '22222222-2222-4222-8222-222222222222',
      order_status: 'delivered',
      subtotal_etb: 1000,
      delivery_fee_etb: 0,
      total_etb: 1000,
      total_quantity: 1,
      currency: 'ETB',
      idempotency_key: null,
      cancellation_reason: null,
      cancelled_at: null,
      placed_at: '2026-12-20T00:00:00.000Z',
      created_at: '2026-12-20T00:00:00.000Z',
      updated_at: '2026-12-20T00:00:00.000Z',
    },
    items,
    address: null,
    payments: [],
    delivery: null,
    tracking_events: [],
  };
}

function buildItem(id: string, review?: unknown) {
  return {
    id,
    product_id: '33333333-3333-4333-8333-333333333333',
    product_variant_id: '44444444-4444-4444-8444-444444444444',
    artisan_profile_id: '55555555-5555-4555-8555-555555555555',
    product_name_snapshot: 'Tibeb Scarf',
    artisan_name_snapshot: 'Loom Studio',
    variant_title_snapshot: 'Standard',
    selected_variations_snapshot: {},
    image_url_snapshot: null,
    quantity: 1,
    unit_price_etb: 1000,
    line_total_etb: 1000,
    ...(review !== undefined ? { review } : {}),
  };
}

describe('ordersApi review hydration validation', () => {
  beforeEach(() => {
    mockedApiRequest.mockReset();
  });

  it('preserves valid hydrated review matching the order item id', async () => {
    const validReview = {
      id: 'rev-1',
      order_item_id: 'item-1',
      product_id: '33333333-3333-4333-8333-333333333333',
      rating: 5,
      title: 'Beautiful',
      comment: 'Fast delivery',
      is_visible: true,
      created_at: '2026-12-21T00:00:00.000Z',
      updated_at: '2026-12-21T00:00:00.000Z',
    };
    mockedApiRequest.mockResolvedValueOnce({
      data: buildBaseOrderDetail([buildItem('item-1', validReview)]),
    });

    const result = await getCustomerOrder('tok-1', '11111111-1111-4111-8111-111111111111');
    expect(result.items[0].review).toEqual(validReview);
  });

  it('normalizes missing, null, mismatched, and malformed reviews to null', async () => {
    mockedApiRequest.mockResolvedValueOnce({
      data: buildBaseOrderDetail([
        buildItem('item-missing'),
        buildItem('item-null', null),
        buildItem('item-mismatch', {
          id: 'rev-wrong',
          order_item_id: 'other-item',
          product_id: 'prod-1',
          rating: 5,
          title: null,
          comment: null,
          is_visible: true,
          created_at: '2026-12-21T00:00:00.000Z',
          updated_at: '2026-12-21T00:00:00.000Z',
        }),
        buildItem('item-bad-rating', {
          id: 'rev-bad',
          order_item_id: 'item-bad-rating',
          product_id: 'prod-1',
          rating: 6,
          title: null,
          comment: null,
          is_visible: true,
          created_at: '2026-12-21T00:00:00.000Z',
          updated_at: '2026-12-21T00:00:00.000Z',
        }),
        buildItem('item-garbage', 'not-an-object'),
      ]),
    });

    const result = await getCustomerOrder('tok-1', '11111111-1111-4111-8111-111111111111');
    for (const item of result.items) {
      expect(item.review).toBeNull();
    }
  });

  it('cancels a customer order via POST /api/v1/orders/:id/cancel and formats cancel errors', async () => {
    const cancelled = buildBaseOrderDetail([]);
    cancelled.order.order_status = 'cancelled';
    mockedApiRequest.mockResolvedValueOnce({ data: cancelled });

    const res = await cancelCustomerOrder(
      'tok-1',
      '11111111-1111-4111-8111-111111111111',
      '  Changed mind  '
    );
    expect(mockedApiRequest).toHaveBeenCalledWith(
      '/api/v1/orders/11111111-1111-4111-8111-111111111111/cancel',
      {
        method: 'POST',
        body: { reason: 'Changed mind' },
        accessToken: 'tok-1',
        signal: undefined,
      }
    );
    expect(res.order.order_status).toBe('cancelled');

    expect(
      formatOrderError(new ApiError(409, 'ORDER_ALREADY_PAID', 'paid'))
    ).toMatch(/paid orders cannot be cancelled/i);
    expect(
      formatOrderError(new ApiError(409, 'ORDER_NOT_CANCELLABLE', 'nope'))
    ).toMatch(/only pending unpaid orders/i);
  });
});
