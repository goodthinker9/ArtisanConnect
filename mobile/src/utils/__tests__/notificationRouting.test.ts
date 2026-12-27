/// <reference types="jest" />

import { NotificationRecord, NotificationMetadata } from '@/types/notification';
import { resolveNotificationDestination } from '@/utils/notificationRouting';

const ORDER_ID = '11111111-1111-4111-8111-111111111111';
const PRODUCT_ID = '22222222-2222-4222-8222-222222222222';
const PROFILE_ID = '33333333-3333-4333-8333-333333333333';
const PAYMENT_ID = '44444444-4444-4444-8444-444444444444';
const DELIVERY_ID = '55555555-5555-4555-8555-555555555555';
const NOTIFICATION_ID = '66666666-6666-4666-8666-666666666666';

function makeNotification(
  overrides: Partial<NotificationRecord> = {}
): NotificationRecord {
  return {
    id: NOTIFICATION_ID,
    notification_type: 'system',
    title: 'Title text must not affect routing',
    body: 'Body text must not affect routing',
    related_entity_type: null,
    related_entity_id: null,
    metadata: {},
    read_at: null,
    created_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('resolveNotificationDestination', () => {
  describe('new_order uses role', () => {
    const metadata: NotificationMetadata = {
      order_id: ORDER_ID,
      order_reference: 'AC-2026-0001',
    };

    it('routes a customer to customer order details', () => {
      const result = resolveNotificationDestination(
        makeNotification({
          notification_type: 'new_order',
          related_entity_type: 'order',
          related_entity_id: ORDER_ID,
          metadata,
        }),
        'customer'
      );
      expect(result).toEqual({
        type: 'route',
        pathname: '/order/[id]',
        params: { id: ORDER_ID },
      });
    });

    it('routes an artisan to artisan order details', () => {
      const result = resolveNotificationDestination(
        makeNotification({
          notification_type: 'new_order',
          related_entity_type: 'order',
          related_entity_id: ORDER_ID,
          metadata: { ...metadata, artisan_profile_id: PROFILE_ID },
        }),
        'artisan'
      );
      expect(result).toEqual({
        type: 'route',
        pathname: '/artisan/orders/[id]',
        params: { id: ORDER_ID },
      });
    });

    it('does not route an admin', () => {
      const result = resolveNotificationDestination(
        makeNotification({
          notification_type: 'new_order',
          related_entity_type: 'order',
          metadata,
        }),
        'admin'
      );
      expect(result).toEqual({ type: 'none', reason: 'unsupported_role' });
    });
  });

  it('routes customer order status notifications to order details', () => {
    const result = resolveNotificationDestination(
      makeNotification({
        notification_type: 'order_status_changed',
        related_entity_type: 'order',
        related_entity_id: ORDER_ID,
        metadata: { order_id: ORDER_ID, status: 'shipped' },
      }),
      'customer'
    );
    expect(result).toEqual({
      type: 'route',
      pathname: '/order/[id]',
      params: { id: ORDER_ID },
    });
  });

  describe('payment notifications', () => {
    it.each(['payment_succeeded', 'payment_failed'])(
      'routes %s to customer order details',
      (type) => {
        const result = resolveNotificationDestination(
          makeNotification({
            notification_type: type,
            related_entity_type: 'payment',
            related_entity_id: PAYMENT_ID,
            metadata: {
              payment_id: PAYMENT_ID,
              order_id: ORDER_ID,
              tx_ref: 'tx-1',
            },
          }),
          'customer'
        );
        expect(result).toEqual({
          type: 'route',
          pathname: '/order/[id]',
          params: { id: ORDER_ID },
        });
      }
    );

    it('routes refund review to customer order details', () => {
      const result = resolveNotificationDestination(
        makeNotification({
          notification_type: 'system',
          related_entity_type: 'payment',
          related_entity_id: PAYMENT_ID,
          metadata: {
            payment_id: PAYMENT_ID,
            order_id: ORDER_ID,
            event: 'refund_review',
          },
        }),
        'customer'
      );
      expect(result).toEqual({
        type: 'route',
        pathname: '/order/[id]',
        params: { id: ORDER_ID },
      });
    });

    it('does not route a payment notification to an artisan', () => {
      const result = resolveNotificationDestination(
        makeNotification({
          notification_type: 'payment_succeeded',
          related_entity_type: 'payment',
          metadata: { order_id: ORDER_ID },
        }),
        'artisan'
      );
      expect(result).toEqual({ type: 'none', reason: 'unsupported_role' });
    });
  });

  describe('fulfillment notifications', () => {
    it.each([
      'fulfillment_accepted',
      'fulfillment_preparing',
      'fulfillment_ready_for_shipment',
      'fulfillment_rejected',
      'fulfillment_cancelled',
    ])('routes %s to customer order details', (type) => {
      const result = resolveNotificationDestination(
        makeNotification({
          notification_type: type,
          related_entity_type: 'order_item',
          related_entity_id: '77777777-7777-4777-8777-777777777777',
          metadata: { order_id: ORDER_ID, status: 'accepted' },
        }),
        'customer'
      );
      expect(result).toEqual({
        type: 'route',
        pathname: '/order/[id]',
        params: { id: ORDER_ID },
      });
    });

    it('does not route fulfillment notifications to an artisan', () => {
      const result = resolveNotificationDestination(
        makeNotification({
          notification_type: 'fulfillment_accepted',
          related_entity_type: 'order_item',
          metadata: { order_id: ORDER_ID },
        }),
        'artisan'
      );
      expect(result).toEqual({ type: 'none', reason: 'unsupported_role' });
    });
  });

  describe('artisan verification notifications', () => {
    it.each(['artisan_verified', 'artisan_rejected', 'artisan_suspended'])(
      'routes %s to artisan verification',
      (type) => {
        const result = resolveNotificationDestination(
          makeNotification({
            notification_type: type,
            related_entity_type: 'artisan_profile',
            related_entity_id: PROFILE_ID,
            metadata: {
              artisan_profile_id: PROFILE_ID,
              review_id: '88888888-8888-4888-8888-888888888888',
              submission_round: 1,
            },
          }),
          'artisan'
        );
        expect(result).toEqual({ type: 'route', pathname: '/artisan/verification' });
      }
    );

    it('routes reopened verification to artisan verification', () => {
      const result = resolveNotificationDestination(
        makeNotification({
          notification_type: 'system',
          related_entity_type: 'artisan_profile',
          related_entity_id: PROFILE_ID,
          metadata: {
            artisan_profile_id: PROFILE_ID,
            decision: 'reopened_pending',
          },
        }),
        'artisan'
      );
      expect(result).toEqual({ type: 'route', pathname: '/artisan/verification' });
    });

    it('does not route verification notifications to a customer', () => {
      const result = resolveNotificationDestination(
        makeNotification({
          notification_type: 'artisan_verified',
          related_entity_type: 'artisan_profile',
          metadata: { artisan_profile_id: PROFILE_ID },
        }),
        'customer'
      );
      expect(result).toEqual({ type: 'none', reason: 'unsupported_role' });
    });
  });

  describe('artisan product notifications', () => {
    it.each(['product_approved', 'product_rejected'])(
      'routes %s to artisan product details',
      (type) => {
        const result = resolveNotificationDestination(
          makeNotification({
            notification_type: type,
            related_entity_type: 'product',
            related_entity_id: PRODUCT_ID,
            metadata: { product_id: PRODUCT_ID, status: 'published' },
          }),
          'artisan'
        );
        expect(result).toEqual({
          type: 'route',
          pathname: '/artisan/products/[id]',
          params: { id: PRODUCT_ID },
        });
      }
    );

    it('does not route product notifications to a customer', () => {
      const result = resolveNotificationDestination(
        makeNotification({
          notification_type: 'product_approved',
          related_entity_type: 'product',
          metadata: { product_id: PRODUCT_ID },
        }),
        'customer'
      );
      expect(result).toEqual({ type: 'none', reason: 'unsupported_role' });
    });
  });

  describe('delivery notifications', () => {
    it('returns an order-reference lookup instruction for a customer', () => {
      const result = resolveNotificationDestination(
        makeNotification({
          notification_type: 'system',
          related_entity_type: 'delivery',
          related_entity_id: DELIVERY_ID,
          metadata: {
            delivery_id: DELIVERY_ID,
            order_reference: '  AC-2026-0001  ',
            milestone: 'assigned',
          },
        }),
        'customer'
      );
      expect(result).toEqual({
        type: 'delivery_order_lookup',
        orderReference: 'AC-2026-0001',
      });
    });

    it('does not treat delivery_id as an order id', () => {
      const result = resolveNotificationDestination(
        makeNotification({
          notification_type: 'system',
          related_entity_type: 'delivery',
          related_entity_id: DELIVERY_ID,
          metadata: { delivery_id: DELIVERY_ID, milestone: 'assigned' },
        }),
        'customer'
      );
      expect(result).toEqual({
        type: 'none',
        reason: 'missing_order_reference',
      });
    });

    it('returns missing_order_reference for a blank or non-string reference', () => {
      const blank = resolveNotificationDestination(
        makeNotification({
          notification_type: 'system',
          related_entity_type: 'delivery',
          metadata: { order_reference: '   ' },
        }),
        'customer'
      );
      expect(blank).toEqual({
        type: 'none',
        reason: 'missing_order_reference',
      });

      const wrongType = resolveNotificationDestination(
        makeNotification({
          notification_type: 'system',
          related_entity_type: 'delivery',
          metadata: { order_reference: 12345 as unknown as string },
        }),
        'customer'
      );
      expect(wrongType).toEqual({
        type: 'none',
        reason: 'missing_order_reference',
      });
    });

    it('does not route delivery notifications to an artisan', () => {
      const result = resolveNotificationDestination(
        makeNotification({
          notification_type: 'system',
          related_entity_type: 'delivery',
          metadata: { order_reference: 'AC-2026-0001' },
        }),
        'artisan'
      );
      expect(result).toEqual({ type: 'none', reason: 'unsupported_role' });
    });
  });

  describe('unknown notifications', () => {
    it('returns none for an unknown type', () => {
      const result = resolveNotificationDestination(
        makeNotification({
          notification_type: 'future_type',
          related_entity_type: 'order',
          metadata: { order_id: ORDER_ID },
        }),
        'customer'
      );
      expect(result).toEqual({
        type: 'none',
        reason: 'unknown_notification',
      });
    });

    it('returns none for a mismatched related entity type', () => {
      const result = resolveNotificationDestination(
        makeNotification({
          notification_type: 'order_status_changed',
          related_entity_type: 'product',
          metadata: { order_id: ORDER_ID },
        }),
        'customer'
      );
      expect(result).toEqual({
        type: 'none',
        reason: 'unknown_notification',
      });
    });

    it('returns none for a system notification without a known marker', () => {
      const result = resolveNotificationDestination(
        makeNotification({
          notification_type: 'system',
          related_entity_type: 'payment',
          metadata: { order_id: ORDER_ID },
        }),
        'customer'
      );
      expect(result).toEqual({
        type: 'none',
        reason: 'unknown_notification',
      });
    });
  });

  describe('malformed or missing metadata', () => {
    it('returns missing_metadata when order_id is absent', () => {
      const result = resolveNotificationDestination(
        makeNotification({
          notification_type: 'order_status_changed',
          related_entity_type: 'order',
          metadata: {},
        }),
        'customer'
      );
      expect(result).toEqual({ type: 'none', reason: 'missing_metadata' });
    });

    it('returns invalid_uuid for an invalid order_id', () => {
      const result = resolveNotificationDestination(
        makeNotification({
          notification_type: 'order_status_changed',
          related_entity_type: 'order',
          metadata: { order_id: 'not-a-uuid' },
        }),
        'customer'
      );
      expect(result).toEqual({ type: 'none', reason: 'invalid_uuid' });
    });

    it('returns invalid_uuid for a non-string product_id', () => {
      const result = resolveNotificationDestination(
        makeNotification({
          notification_type: 'product_approved',
          related_entity_type: 'product',
          metadata: { product_id: 42 as unknown as string },
        }),
        'artisan'
      );
      expect(result).toEqual({ type: 'none', reason: 'invalid_uuid' });
    });

    it('returns missing_metadata when a verification profile id is absent', () => {
      const result = resolveNotificationDestination(
        makeNotification({
          notification_type: 'artisan_verified',
          related_entity_type: 'artisan_profile',
          metadata: {},
        }),
        'artisan'
      );
      expect(result).toEqual({ type: 'none', reason: 'missing_metadata' });
    });

    it('handles null or non-object metadata without crashing', () => {
      const result = resolveNotificationDestination(
        makeNotification({
          notification_type: 'order_status_changed',
          related_entity_type: 'order',
          metadata: null as unknown as NotificationMetadata,
        }),
        'customer'
      );
      expect(result).toEqual({ type: 'none', reason: 'missing_metadata' });
    });
  });
});
