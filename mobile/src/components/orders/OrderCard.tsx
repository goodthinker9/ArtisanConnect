import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { SafeImage } from '@/components/home/SafeImage';
import { CardShadow, FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';
import { formatEtbPrice } from '@/data/homeData';
import { CustomerOrderSummary } from '@/types/order';
import {
  formatDeliveryStatusLabel,
  formatOrderDate,
  getPaymentStatusMeta,
} from '@/utils/orderFormatting';

import { OrderStatusBadge } from './OrderStatusBadge';

interface OrderCardProps {
  order: CustomerOrderSummary;
  onPressViewDetails: (orderId: string) => void;
}

export function OrderCard({ order, onPressViewDetails }: OrderCardProps) {
  const colors = useThemeColors();
  const leadName = order.item_preview.first_product_name ?? 'Handcrafted Order';
  const itemCount = order.item_preview.item_count;
  const extraItemsCount = Math.max(0, itemCount - 1);
  const paymentMeta = getPaymentStatusMeta(order.payment_status);
  const deliveryLabel = formatDeliveryStatusLabel(order.delivery_status);
  const hasAssignedDelivery = Boolean(order.delivery_status?.trim());

  const itemSummaryText =
    itemCount <= 1
      ? '1 item in this order'
      : `${itemCount} items in this order (+${extraItemsCount} additional)`;

  const paymentTextColor =
    paymentMeta.tone === 'paid'
      ? colors.secondaryAccent
      : paymentMeta.tone === 'pending'
        ? colors.accent
        : paymentMeta.tone === 'error'
          ? colors.accent
          : colors.textSecondary;

  return (
    <Pressable
      onPress={() => onPressViewDetails(order.id)}
      style={({ pressed }) => [styles.card, { backgroundColor: colors.backgroundElement, borderColor: colors.border, borderTopColor: colors.accent }, pressed && styles.cardPressed]}
      accessibilityRole="button"
      accessibilityLabel={`Order ${order.order_reference}, ${formatEtbPrice(order.total_etb)}. View order details.`}>
      {/* Section 1 — Order Header */}
      <View style={styles.headerSection}>
        <View style={styles.headerTopRow}>
          <Text style={[styles.reference, { color: colors.text }]}>{order.order_reference}</Text>
          <View style={styles.badgeWrap}>
            <OrderStatusBadge status={order.order_status} />
          </View>
        </View>

        <View style={styles.dateRow}>
          <Ionicons name="calendar-outline" size={13} color={colors.textSecondary} />
          <Text style={[styles.date, { color: colors.textSecondary }]}>{formatOrderDate(order.placed_at)}</Text>
        </View>
      </View>

      <View style={[styles.divider, { backgroundColor: colors.border }]} />

      {/* Section 2 — Product Information */}
      <View style={styles.productSection}>
        <View style={[styles.thumbnailWrap, { backgroundColor: colors.backgroundSelected }]}>
          <SafeImage
            source={order.item_preview.first_image_url ?? ''}
            alt={leadName}
            style={[styles.image, { backgroundColor: colors.backgroundSelected, borderColor: colors.border }]}
            fallbackLabel={leadName}
          />
        </View>

        <View style={styles.productInfo}>
          <Text style={[styles.productName, { color: colors.text }]}>{leadName}</Text>
          <Text style={[styles.itemSummaryText, { color: colors.textSecondary }]}>{itemSummaryText}</Text>

          <View style={styles.quantityRow}>
            <View style={[styles.quantityPill, { backgroundColor: colors.backgroundSelected, borderColor: colors.border }]}>
              <Text style={[styles.quantityText, { color: colors.text }]}>{order.total_quantity}</Text>
            </View>
            {extraItemsCount > 0 ? (
              <View style={[styles.extraPill, { backgroundColor: colors.backgroundSelected }]}>
                <Text style={[styles.extraPillText, { color: colors.accent }]}>+{extraItemsCount} more</Text>
              </View>
            ) : null}
          </View>
        </View>
      </View>

      <View style={[styles.divider, { backgroundColor: colors.border }]} />

      {/* Section 3 — Order Summary */}
      <View style={[styles.summarySection, { backgroundColor: colors.backgroundSelected }]}>
        <View style={styles.totalRow}>
          <Text style={[styles.totalLabel, { color: colors.text }]}>Total</Text>
          <Text style={[styles.totalPrice, { color: colors.secondaryAccent }]}>{formatEtbPrice(order.total_etb)}</Text>
        </View>

        <View style={styles.statusRows}>
          <View style={styles.statusRow}>
            <View style={styles.statusLabelGroup}>
              <Ionicons name="card-outline" size={13} color={colors.textSecondary} />
              <Text style={[styles.statusLabel, { color: colors.textSecondary }]}>Payment</Text>
            </View>
            <Text style={[styles.statusValue, { color: paymentTextColor }]}>
              {paymentMeta.label}
            </Text>
          </View>

          <View style={styles.statusRow}>
            <View style={styles.statusLabelGroup}>
              <Ionicons name="car-outline" size={13} color={colors.textSecondary} />
              <Text style={[styles.statusLabel, { color: colors.textSecondary }]}>Delivery</Text>
            </View>
            <Text
              style={[
                styles.statusValue,
                {
                  color: hasAssignedDelivery
                    ? colors.secondaryAccent
                    : colors.textSecondary,
                },
              ]}>
              {deliveryLabel}
            </Text>
          </View>
        </View>
      </View>

      {/* Section 4 — Details Action */}
      <View style={[styles.footerRow, { borderTopColor: colors.border }]}>
        <Text style={[styles.detailsActionText, { color: colors.secondaryAccent }]}>View Order Details</Text>
        <View style={[styles.detailsArrowCircle, { backgroundColor: colors.backgroundSelected }]}>
          <Ionicons name="arrow-forward" size={14} color={colors.secondaryAccent} />
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    alignSelf: 'stretch',
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    borderTopWidth: 3,
    borderTopColor: Palette.gold,
    padding: Spacing.md,
    gap: Spacing.sm,
    ...CardShadow,
  },
  cardPressed: {
    opacity: 0.92,
    borderColor: Palette.forestGreen,
  },
  headerSection: {
    width: '100%',
    gap: 4,
  },
  headerTopRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  reference: {
    flex: 1,
    flexShrink: 1,
    minWidth: 0,
    fontFamily: FontFamilies.bodyBold,
    fontSize: 14.5,
    color: Palette.charcoal,
    letterSpacing: 0.2,
  },
  badgeWrap: {
    flexShrink: 0,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  date: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    color: Palette.textSecondary,
  },
  divider: {
    width: '100%',
    height: 1,
    backgroundColor: Palette.border,
  },
  productSection: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.md,
    paddingVertical: 2,
  },
  thumbnailWrap: {
    width: 72,
    height: 72,
    flexShrink: 0,
    flexGrow: 0,
  },
  image: {
    width: 72,
    height: 72,
    borderRadius: Radius.md,
    backgroundColor: Palette.warmIvory,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  productInfo: {
    flex: 1,
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 0,
    gap: 4,
  },
  productName: {
    width: '100%',
    flexShrink: 1,
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14.5,
    lineHeight: 20,
    color: Palette.charcoal,
  },
  itemSummaryText: {
    width: '100%',
    flexShrink: 1,
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
    lineHeight: 17,
    color: Palette.textSecondary,
  },
  quantityRow: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  quantityPill: {
    backgroundColor: Palette.warmIvory,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.border,
    paddingHorizontal: 9,
    paddingVertical: 2,
  },
  quantityText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11.5,
    color: Palette.charcoal,
  },
  extraPill: {
    backgroundColor: Palette.terracottaSoft,
    borderRadius: Radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  extraPillText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11,
    color: Palette.terracottaDark,
  },
  summarySection: {
    width: '100%',
    backgroundColor: Palette.warmIvory,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.sm,
    gap: 6,
  },
  totalRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  totalLabel: {
    flex: 1,
    minWidth: 0,
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.charcoal,
  },
  totalPrice: {
    flexShrink: 0,
    fontFamily: FontFamilies.bodyBold,
    fontSize: 16.5,
    color: Palette.forestGreen,
  },
  statusRows: {
    width: '100%',
    gap: 4,
  },
  statusRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  statusLabelGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 0,
  },
  statusLabel: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    color: Palette.textSecondary,
  },
  statusValue: {
    flex: 1,
    flexShrink: 1,
    minWidth: 0,
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12,
    textAlign: 'right',
  },
  footerRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: Palette.border,
    paddingTop: Spacing.sm,
  },
  detailsActionText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13,
    color: Palette.forestGreen,
  },
  detailsArrowCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: Palette.forestGreenSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
