import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SafeImage } from '@/components/home/SafeImage';
import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';
import { OrderStatusBadge } from '@/components/orders/OrderStatusBadge';
import { OrderTrackingTimeline } from '@/components/orders/OrderTrackingTimeline';
import {
  CardShadow,
  FontFamilies,
  MaxContentWidth,
  Palette,
  Radius,
  Spacing,
} from '@/constants/theme';
import { formatEtbPrice, getVariationDisplayEntries } from '@/data/homeData';
import { getOrderById } from '@/data/ordersData';

export default function OrderDetailsScreen() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const orderId = Array.isArray(id) ? id[0] : id ?? '';
  const order = useMemo(() => getOrderById(orderId), [orderId]);

  const handleGoBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/orders');
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Pressable
          onPress={handleGoBack}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Back to My Orders">
          <Ionicons name="arrow-back" size={21} color={Palette.charcoal} />
        </Pressable>

        <Text style={styles.headerTitle}>Order Details</Text>

        <View style={styles.headerBadge}>
          <Text style={styles.headerBadgeText}>Sample</Text>
        </View>
      </View>
      <TibebAccentStrip />

      {!order ? (
        <View style={styles.notFoundWrapper}>
          <View style={styles.notFoundCard}>
            <Ionicons name="receipt-outline" size={34} color={Palette.terracotta} />
            <Text style={styles.notFoundTitle}>Order Not Found</Text>
            <Text style={styles.notFoundText}>
              We could not find a sample order matching this reference identifier.
            </Text>
            <Pressable
              onPress={() => router.replace('/orders')}
              style={({ pressed }) => [styles.returnButton, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Return to My Orders">
              <Text style={styles.returnButtonText}>Return to My Orders</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}>
          <View style={styles.innerColumn}>
            {/* Order Header Overview */}
            <View style={styles.card}>
              <View style={styles.overviewTopRow}>
                <View style={styles.overviewMeta}>
                  <Text style={styles.reference}>{order.reference}</Text>
                  <Text style={styles.orderDate}>Placed {order.orderDate}</Text>
                </View>
                <OrderStatusBadge status={order.status} />
              </View>

              <View style={styles.divider} />

              <View style={styles.keyValueRow}>
                <Text style={styles.keyLabel}>Payment Status</Text>
                <Text style={styles.keyValue}>{order.paymentStatus}</Text>
              </View>

              <View style={styles.keyValueRow}>
                <Text style={styles.keyLabel}>Total Items</Text>
                <Text style={styles.keyValue}>
                  {order.totalQuantity} {order.totalQuantity === 1 ? 'item' : 'items'}
                </Text>
              </View>
            </View>

            {/* Tracking Timeline / Cancelled Status */}
            <OrderTrackingTimeline
              status={order.status}
              cancellationReason={order.cancellationReason}
            />

            {/* Ordered Items */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Items in Order</Text>

              <View style={styles.card}>
                {order.items.map((item, idx) => {
                  const variations = getVariationDisplayEntries(
                    item.productId,
                    item.selectedVariations
                  );

                  return (
                    <React.Fragment key={`${item.productId}-${idx}`}>
                      {idx > 0 ? <View style={styles.divider} /> : null}

                      <View style={styles.itemRow}>
                        <SafeImage
                          source={item.productImage}
                          alt={item.productName}
                          style={styles.itemImage}
                          fallbackLabel={item.productName}
                        />

                        <View style={styles.itemInfo}>
                          <Text style={styles.itemName}>{item.productName}</Text>
                          <Text style={styles.itemArtisan}>{item.artisanName}</Text>

                          {variations.length > 0 ? (
                            <View style={styles.variationsWrap}>
                              {variations.map((v) => (
                                <View key={v.id} style={styles.variationPill}>
                                  <Text style={styles.variationText}>
                                    {v.label}: {v.value}
                                  </Text>
                                </View>
                              ))}
                            </View>
                          ) : null}

                          <View style={styles.itemPriceRow}>
                            <Text style={styles.unitMeta}>
                              Qty: {item.quantity} × {formatEtbPrice(item.unitPriceEtb)}
                            </Text>
                            <Text style={styles.lineTotal}>
                              {formatEtbPrice(item.unitPriceEtb * item.quantity)}
                            </Text>
                          </View>
                        </View>
                      </View>
                    </React.Fragment>
                  );
                })}

                <View style={styles.divider} />

                <View style={styles.subtotalRow}>
                  <Text style={styles.subtotalLabel}>Order Subtotal</Text>
                  <Text style={styles.subtotalValue}>
                    {formatEtbPrice(order.subtotalEtb)}
                  </Text>
                </View>
              </View>
            </View>

            {/* Delivery Address */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Delivery Address</Text>

              <View style={styles.card}>
                <View style={styles.addressHeader}>
                  <Ionicons
                    name="location-outline"
                    size={18}
                    color={Palette.forestGreen}
                  />
                  <Text style={styles.recipientName}>
                    {order.deliveryAddress.recipientName}
                  </Text>
                </View>
                <Text style={styles.addressLine}>
                  {order.deliveryAddress.streetAddress}
                </Text>
                <Text style={styles.addressLine}>
                  {order.deliveryAddress.city}, {order.deliveryAddress.region}
                </Text>
                <Text style={styles.addressPhone}>
                  {order.deliveryAddress.phoneNumber}
                </Text>
              </View>
            </View>
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Palette.warmIvory,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    gap: Spacing.sm,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    flex: 1,
    fontFamily: FontFamilies.headingBold,
    fontSize: 21,
    color: Palette.charcoal,
    textAlign: 'center',
  },
  headerBadge: {
    backgroundColor: Palette.terracottaSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  headerBadgeText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11,
    color: Palette.terracotta,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    alignItems: 'center',
    padding: Spacing.lg,
    paddingBottom: Spacing.xl,
  },
  innerColumn: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: Spacing.lg,
  },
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
    gap: Spacing.md,
    ...CardShadow,
  },
  overviewTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  overviewMeta: {
    flex: 1,
    gap: 2,
  },
  reference: {
    fontFamily: FontFamilies.bodyBold,
    fontSize: 15.5,
    color: Palette.charcoal,
  },
  orderDate: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
    color: Palette.textSecondary,
  },
  divider: {
    height: 1,
    backgroundColor: Palette.border,
  },
  keyValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  keyLabel: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    color: Palette.textSecondary,
  },
  keyValue: {
    flex: 1,
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13,
    color: Palette.charcoal,
    textAlign: 'right',
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.md,
  },
  itemImage: {
    width: 72,
    height: 72,
    borderRadius: Radius.md,
    backgroundColor: Palette.surfaceMuted,
  },
  itemInfo: {
    flex: 1,
    gap: 3,
  },
  itemName: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    lineHeight: 19,
    color: Palette.charcoal,
  },
  itemArtisan: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    color: Palette.textSecondary,
  },
  variationsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
    marginTop: 2,
  },
  variationPill: {
    backgroundColor: Palette.warmIvory,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  variationText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 11,
    color: Palette.charcoal,
  },
  itemPriceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    marginTop: 4,
  },
  unitMeta: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
    color: Palette.textSecondary,
  },
  lineTotal: {
    fontFamily: FontFamilies.bodyBold,
    fontSize: 14,
    color: Palette.forestGreen,
  },
  subtotalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  subtotalLabel: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15,
    color: Palette.charcoal,
  },
  subtotalValue: {
    fontFamily: FontFamilies.bodyBold,
    fontSize: 17,
    color: Palette.forestGreen,
  },
  addressHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  recipientName: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14.5,
    color: Palette.charcoal,
  },
  addressLine: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    lineHeight: 19,
    color: Palette.textSecondary,
  },
  addressPhone: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    color: Palette.charcoal,
    marginTop: 2,
  },
  notFoundWrapper: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  notFoundCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.sm,
    ...CardShadow,
  },
  notFoundTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 20,
    color: Palette.charcoal,
    marginTop: Spacing.xs,
  },
  notFoundText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    lineHeight: 20,
    color: Palette.textSecondary,
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  returnButton: {
    backgroundColor: Palette.terracotta,
    paddingHorizontal: Spacing.xl,
    paddingVertical: 11,
    borderRadius: Radius.pill,
  },
  returnButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.surface,
  },
  pressed: {
    opacity: 0.85,
  },
});
