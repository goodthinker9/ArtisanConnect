import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { CardShadow, FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
import { formatEtbPrice } from '@/data/homeData';
import {
  CustomerDeliveryTrackingEvent,
  CustomerOrderDelivery,
} from '@/types/order';
import {
  formatDeliveryStatusLabel,
  formatOrderDate,
} from '@/utils/orderFormatting';

interface OrderTrackingTimelineProps {
  orderStatus: string;
  delivery: CustomerOrderDelivery | null;
  trackingEvents: CustomerDeliveryTrackingEvent[];
  cancellationReason?: string | null;
}

export function OrderTrackingTimeline({
  orderStatus,
  delivery,
  trackingEvents,
  cancellationReason,
}: OrderTrackingTimelineProps) {
  const isCancelled = orderStatus.trim().toLowerCase() === 'cancelled';

  const orderedEvents = [...trackingEvents].sort((a, b) => {
    const tA = new Date(a.occurred_at).getTime();
    const tB = new Date(b.occurred_at).getTime();
    if (Number.isFinite(tA) && Number.isFinite(tB) && tA !== tB) {
      return tA - tB;
    }
    return 0;
  });

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Delivery & Tracking</Text>

      {isCancelled ? (
        <View style={styles.cancelledCard}>
          <View style={styles.cancelledIconBox}>
            <Ionicons name="close-circle" size={26} color={Palette.error} />
          </View>
          <View style={styles.cancelledCopy}>
            <Text style={styles.cancelledTitle}>Order Cancelled</Text>
            <Text style={styles.cancelledBody}>
              {cancellationReason && cancellationReason.trim()
                ? cancellationReason
                : 'This order was cancelled.'}
            </Text>
          </View>
        </View>
      ) : null}

      {delivery ? (
        <View style={styles.card}>
          <View style={styles.deliveryRow}>
            <Text style={styles.deliveryLabel}>Delivery Status</Text>
            <Text style={styles.deliveryStatusValue}>
              {formatDeliveryStatusLabel(delivery.delivery_status)}
            </Text>
          </View>

          <View style={styles.deliveryRow}>
            <Text style={styles.deliveryLabel}>Delivery Partner</Text>
            <Text style={styles.deliveryValue}>
              {delivery.delivery_partner || 'Pending assignment'}
            </Text>
          </View>

          {delivery.tracking_number ? (
            <View style={styles.deliveryRow}>
              <Text style={styles.deliveryLabel}>Tracking Number</Text>
              <Text style={styles.deliveryValueMono}>{delivery.tracking_number}</Text>
            </View>
          ) : null}

          {delivery.estimated_fee_etb !== null ? (
            <View style={styles.deliveryRow}>
              <Text style={styles.deliveryLabel}>Estimated Delivery Fee</Text>
              <Text style={styles.deliveryValue}>
                {formatEtbPrice(delivery.estimated_fee_etb)}
              </Text>
            </View>
          ) : null}

          {delivery.dispatched_at ? (
            <View style={styles.deliveryRow}>
              <Text style={styles.deliveryLabel}>Dispatched</Text>
              <Text style={styles.deliveryValue}>
                {formatOrderDate(delivery.dispatched_at, true)}
              </Text>
            </View>
          ) : null}

          {delivery.delivered_at ? (
            <View style={styles.deliveryRow}>
              <Text style={styles.deliveryLabel}>Delivered</Text>
              <Text style={styles.deliveryValue}>
                {formatOrderDate(delivery.delivered_at, true)}
              </Text>
            </View>
          ) : null}
        </View>
      ) : (
        <View style={styles.emptyCard}>
          <Ionicons name="cube-outline" size={24} color={Palette.forestGreen} />
          <Text style={styles.emptyTitle}>Delivery Not Assigned Yet</Text>
          <Text style={styles.emptyBody}>
            Delivery partner and tracking details will appear here once assigned and
            dispatched.
          </Text>
        </View>
      )}

      {orderedEvents.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.eventsHeading}>Tracking History</Text>

          {orderedEvents.map((event, index) => {
            const isLast = index === orderedEvents.length - 1;
            const isDelivered =
              event.event_status.trim().toLowerCase() === 'delivered';

            return (
              <View key={event.id} style={styles.stepRow}>
                <View style={styles.indicatorCol}>
                  <View
                    style={[
                      styles.node,
                      isDelivered
                        ? styles.nodeCompleted
                        : isLast
                          ? styles.nodeCurrent
                          : styles.nodeCompleted,
                    ]}>
                    {isLast && !isDelivered ? (
                      <View style={styles.currentInnerDot} />
                    ) : (
                      <Ionicons name="checkmark" size={13} color={Palette.surface} />
                    )}
                  </View>
                  {!isLast ? <View style={styles.connector} /> : null}
                </View>

                <View style={[styles.stepBody, !isLast && styles.stepBodySpacing]}>
                  <View style={styles.stepHeader}>
                    <Text style={styles.stageLabel}>
                      {formatDeliveryStatusLabel(event.event_status)}
                    </Text>
                    <Text style={styles.eventDate}>
                      {formatOrderDate(event.occurred_at, true)}
                    </Text>
                  </View>

                  <Text style={styles.stageDescription}>{event.description}</Text>

                  {event.location ? (
                    <Text style={styles.eventLocation}>Location: {event.location}</Text>
                  ) : null}
                </View>
              </View>
            );
          })}
        </View>
      ) : (
        <View style={styles.emptyCard}>
          <Ionicons name="navigate-outline" size={22} color={Palette.textSecondary} />
          <Text style={styles.emptyTitle}>No Tracking Events Yet</Text>
          <Text style={styles.emptyBody}>
            Live shipment tracking updates will appear here as your order progresses.
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.sm,
  },
  sectionTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 18,
    color: Palette.charcoal,
  },
  card: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.lg,
    gap: Spacing.sm,
    ...CardShadow,
  },
  deliveryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  deliveryLabel: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    color: Palette.textSecondary,
  },
  deliveryStatusValue: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.forestGreen,
    textAlign: 'right',
    flex: 1,
  },
  deliveryValue: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.charcoal,
    textAlign: 'right',
    flex: 1,
  },
  deliveryValueMono: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    color: Palette.charcoal,
    textAlign: 'right',
    flex: 1,
  },
  eventsHeading: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.charcoal,
    marginBottom: Spacing.xs,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: Spacing.md,
  },
  indicatorCol: {
    width: 24,
    alignItems: 'center',
  },
  node: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: Palette.border,
    backgroundColor: Palette.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nodeCompleted: {
    borderColor: Palette.forestGreen,
    backgroundColor: Palette.forestGreen,
  },
  nodeCurrent: {
    borderColor: Palette.terracotta,
    backgroundColor: Palette.terracottaSoft,
  },
  currentInnerDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Palette.terracotta,
  },
  connector: {
    width: 2,
    flex: 1,
    minHeight: 22,
    backgroundColor: Palette.forestGreenSoft,
    marginVertical: 3,
  },
  stepBody: {
    flex: 1,
  },
  stepBodySpacing: {
    paddingBottom: Spacing.md,
  },
  stepHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    flexWrap: 'wrap',
  },
  stageLabel: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.charcoal,
  },
  eventDate: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 11.5,
    color: Palette.textMuted,
  },
  stageDescription: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
    lineHeight: 18,
    color: Palette.textSecondary,
    marginTop: 2,
  },
  eventLocation: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 11.5,
    color: Palette.forestGreen,
    marginTop: 2,
  },
  emptyCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.lg,
    alignItems: 'center',
    gap: Spacing.xs,
    ...CardShadow,
  },
  emptyTitle: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14.5,
    color: Palette.charcoal,
    textAlign: 'center',
  },
  emptyBody: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
    lineHeight: 18,
    color: Palette.textSecondary,
    textAlign: 'center',
  },
  cancelledCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    backgroundColor: '#FBEAEA',
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.error,
    padding: Spacing.lg,
  },
  cancelledIconBox: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Palette.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelledCopy: {
    flex: 1,
    gap: 3,
  },
  cancelledTitle: {
    fontFamily: FontFamilies.bodyBold,
    fontSize: 15,
    color: Palette.error,
  },
  cancelledBody: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 19,
    color: Palette.charcoal,
  },
});
