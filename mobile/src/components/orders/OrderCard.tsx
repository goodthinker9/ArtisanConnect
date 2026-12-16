import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { SafeImage } from '@/components/home/SafeImage';
import { CardShadow, FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
import { formatEtbPrice } from '@/data/homeData';
import { SampleOrder } from '@/data/ordersData';

import { OrderStatusBadge } from './OrderStatusBadge';

interface OrderCardProps {
  order: SampleOrder;
  onPressViewDetails: (orderId: string) => void;
}

export function OrderCard({ order, onPressViewDetails }: OrderCardProps) {
  const leadItem = order.items[0];
  const extraItemsCount = Math.max(0, order.items.length - 1);

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.refBlock}>
          <Text style={styles.reference}>{order.reference}</Text>
          <Text style={styles.date}>{order.orderDate}</Text>
        </View>
        <OrderStatusBadge status={order.status} />
      </View>

      <View style={styles.divider} />

      {leadItem ? (
        <View style={styles.productRow}>
          <SafeImage
            source={leadItem.productImage}
            alt={leadItem.productName}
            style={styles.image}
            fallbackLabel={leadItem.productName}
          />

          <View style={styles.productInfo}>
            <Text style={styles.productName} numberOfLines={2}>
              {leadItem.productName}
            </Text>

            {extraItemsCount > 0 ? (
              <Text style={styles.extraItems}>
                + {extraItemsCount} more craft{extraItemsCount === 1 ? '' : 's'} in this order
              </Text>
            ) : (
              <Text style={styles.artisanName} numberOfLines={1}>
                {leadItem.artisanName}
              </Text>
            )}

            <View style={styles.metaRow}>
              <Text style={styles.quantityText}>
                Qty: {order.totalQuantity} {order.totalQuantity === 1 ? 'item' : 'items'}
              </Text>
              <Text style={styles.totalPrice}>{formatEtbPrice(order.subtotalEtb)}</Text>
            </View>
          </View>
        </View>
      ) : null}

      <View style={styles.footerRow}>
        <Text style={styles.sampleLabel}>Sample Order</Text>

        <Pressable
          onPress={() => onPressViewDetails(order.id)}
          style={({ pressed }) => [styles.detailsButton, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`View Details for ${order.reference}`}>
          <Text style={styles.detailsButtonText}>View Details</Text>
          <Ionicons name="arrow-forward" size={14} color={Palette.surface} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.md,
    gap: Spacing.md,
    ...CardShadow,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  refBlock: {
    gap: 2,
    flex: 1,
  },
  reference: {
    fontFamily: FontFamilies.bodyBold,
    fontSize: 13.5,
    color: Palette.charcoal,
  },
  date: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    color: Palette.textSecondary,
  },
  divider: {
    height: 1,
    backgroundColor: Palette.border,
  },
  productRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  image: {
    width: 72,
    height: 72,
    borderRadius: Radius.md,
    backgroundColor: Palette.surfaceMuted,
  },
  productInfo: {
    flex: 1,
    gap: 4,
  },
  productName: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14.5,
    lineHeight: 19,
    color: Palette.charcoal,
  },
  artisanName: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    color: Palette.textSecondary,
  },
  extraItems: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
    color: Palette.terracotta,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  quantityText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    color: Palette.textSecondary,
  },
  totalPrice: {
    fontFamily: FontFamilies.bodyBold,
    fontSize: 15,
    color: Palette.forestGreen,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sampleLabel: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 11.5,
    color: Palette.textMuted,
  },
  detailsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Palette.forestGreen,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radius.pill,
  },
  detailsButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12.5,
    color: Palette.surface,
  },
  pressed: {
    opacity: 0.82,
  },
});
