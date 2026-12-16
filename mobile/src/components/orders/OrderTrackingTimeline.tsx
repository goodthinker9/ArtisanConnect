import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { CardShadow, FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
import { ORDER_TIMELINE_STAGES, OrderStatus } from '@/data/ordersData';

interface OrderTrackingTimelineProps {
  status: OrderStatus;
  cancellationReason?: string;
}

const STAGE_DESCRIPTIONS: Record<Exclude<OrderStatus, 'Cancelled'>, string> = {
  Pending: 'Sample order placed and awaiting artisan confirmation.',
  Confirmed: 'Artisan confirmed craft availability.',
  Processing: 'Handcraft is being prepared and carefully packaged.',
  Shipped: 'Dispatched for regional delivery.',
  Delivered: 'Completed sample delivery to recipient.',
};

export function OrderTrackingTimeline({
  status,
  cancellationReason,
}: OrderTrackingTimelineProps) {
  if (status === 'Cancelled') {
    return (
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Order Status</Text>

        <View style={styles.cancelledCard}>
          <View style={styles.cancelledIconBox}>
            <Ionicons name="close-circle" size={26} color={Palette.error} />
          </View>
          <View style={styles.cancelledCopy}>
            <Text style={styles.cancelledTitle}>Order Cancelled</Text>
            <Text style={styles.cancelledBody}>
              {cancellationReason ??
                'This sample order was cancelled and did not enter delivery.'}
            </Text>
          </View>
        </View>
      </View>
    );
  }

  const currentIndex = ORDER_TIMELINE_STAGES.indexOf(status);

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Delivery Tracking Timeline</Text>

      <View style={styles.card}>
        {ORDER_TIMELINE_STAGES.map((stage, index) => {
          const isCompleted = index < currentIndex || (status === 'Delivered' && index === currentIndex);
          const isCurrent = index === currentIndex;
          const isLast = index === ORDER_TIMELINE_STAGES.length - 1;
          const lineCompleted = index < currentIndex;

          return (
            <View key={stage} style={styles.stepRow}>
              <View style={styles.indicatorCol}>
                <View
                  style={[
                    styles.node,
                    isCompleted && styles.nodeCompleted,
                    isCurrent && !isCompleted && styles.nodeCurrent,
                  ]}>
                  {isCompleted ? (
                    <Ionicons name="checkmark" size={14} color={Palette.surface} />
                  ) : isCurrent ? (
                    <View style={styles.currentInnerDot} />
                  ) : null}
                </View>

                {!isLast ? (
                  <View
                    style={[
                      styles.connector,
                      lineCompleted && styles.connectorCompleted,
                    ]}
                  />
                ) : null}
              </View>

              <View style={[styles.stepBody, !isLast && styles.stepBodySpacing]}>
                <View style={styles.stepHeader}>
                  <Text
                    style={[
                      styles.stageLabel,
                      (isCompleted || isCurrent) && styles.stageLabelActive,
                    ]}>
                    {stage}
                  </Text>
                  {isCurrent ? (
                    <View style={styles.currentPill}>
                      <Text style={styles.currentPillText}>Current</Text>
                    </View>
                  ) : null}
                </View>

                <Text style={styles.stageDescription}>
                  {STAGE_DESCRIPTIONS[stage as Exclude<OrderStatus, 'Cancelled'>]}
                </Text>
              </View>
            </View>
          );
        })}
      </View>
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
    ...CardShadow,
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
    minHeight: 24,
    backgroundColor: Palette.border,
    marginVertical: 3,
  },
  connectorCompleted: {
    backgroundColor: Palette.forestGreen,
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
    gap: Spacing.sm,
  },
  stageLabel: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14.5,
    color: Palette.textMuted,
  },
  stageLabelActive: {
    color: Palette.charcoal,
  },
  currentPill: {
    backgroundColor: Palette.terracottaSoft,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: Radius.pill,
  },
  currentPillText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 10.5,
    color: Palette.terracotta,
  },
  stageDescription: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
    lineHeight: 18,
    color: Palette.textSecondary,
    marginTop: 2,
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
