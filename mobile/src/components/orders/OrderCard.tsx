import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { SafeImage } from '@/components/home/SafeImage';
import { CardShadow, FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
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
      ? Palette.forestGreen
      : paymentMeta.tone === 'pending'
        ? Palette.terracottaDark
        : paymentMeta.tone === 'error'
          ? Palette.error
          : Palette.textSecondary;

  return (
    <Pressable
      onPress={() => onPressViewDetails(order.id)}
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
      accessibilityRole="button"
      accessibilityLabel={`Order ${order.order_reference}, ${formatEtbPrice(order.total_etb)}. View order details.`}>
      {/* Section 1 — Order Header */}
      <View style={styles.headerSection}>
        <View style={styles.headerTopRow}>
          <Text style={styles.reference}>{order.order_reference}</Text>
          <View style={styles.badgeWrap}>
            <OrderStatusBadge status={order.order_status} />
          </View>
        </View>

        <View style={styles.dateRow}>
          <Ionicons name="calendar-outline" size={13} color={Palette.textSecondary} />
          <Text style={styles.date}>{formatOrderDate(order.placed_at)}</Text>
        </View>
      </View>

      <View style={styles.divider} />

      {/* Section 2 — Product Information */}
      <View style={styles.productSection}>
        <View style={styles.thumbnailWrap}>
          <SafeImage
            source={order.item_preview.first_image_url ?? ''}
            alt={leadName}
            style={styles.image}
            fallbackLabel={leadName}
          />
        </View>

        <View style={styles.productInfo}>
          <Text style={styles.productName}>{leadName}</Text>
          <Text style={styles.itemSummaryText}>{itemSummaryText}</Text>

          <View style={styles.quantityRow}>
            <View style={styles.quantityPill}>
              <Text style={styles.quantityText}>Qty: {order.total_quantity}</Text>
            </View>
            {extraItemsCount > 0 ? (
              <View style={styles.extraPill}>
                <Text style={styles.extraPillText}>+{extraItemsCount} more</Text>
              </View>
            ) : null}
          </View>
        </View>
      </View>

      <View style={styles.divider} />

      {/* Section 3 — Order Summary */}
      <View style={styles.summarySection}>
        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>Total</Text>
          <Text style={styles.totalPrice}>{formatEtbPrice(order.total_etb)}</Text>
        </View>

        <View style={styles.statusRows}>
          <View style={styles.statusRow}>
            <View style={styles.statusLabelGroup}>
              <Ionicons name="card-outline" size={13} color={Palette.textSecondary} />
              <Text style={styles.statusLabel}>Payment</Text>
            </View>
            <Text style={[styles.statusValue, { color: paymentTextColor }]}>
              {paymentMeta.label}
            </Text>
          </View>

          <View style={styles.statusRow}>
            <View style={styles.statusLabelGroup}>
              <Ionicons name="car-outline" size={13} color={Palette.textSecondary} />
              <Text style={styles.statusLabel}>Delivery</Text>
            </View>
            <Text
              style={[
                styles.statusValue,
                {
                  color: hasAssignedDelivery
                    ? Palette.forestGreen
                    : Palette.textSecondary,
                },
              ]}>
              {deliveryLabel}
            </Text>
          </View>
        </View>
      </View>

      {/* Section 4 — Details Action */}
      <View style={styles.footerRow}>
        <Text style={styles.detailsActionText}>View Order Details</Text>
        <View style={styles.detailsArrowCircle}>
          <Ionicons name="arrow-forward" size={14} color={Palette.forestGreen} />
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
