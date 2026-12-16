import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';
import { OrderCard } from '@/components/orders/OrderCard';
import { OrderFilterTabs } from '@/components/orders/OrderFilterTabs';
import { FontFamilies, MaxContentWidth, Palette, Radius, Spacing } from '@/constants/theme';
import {
  filterOrders,
  OrderFilterKey,
  SAMPLE_ORDERS,
} from '@/data/ordersData';

export default function OrdersScreen() {
  const [selectedFilter, setSelectedFilter] = useState<OrderFilterKey>('all');

  const counts = useMemo<Record<OrderFilterKey, number>>(
    () => ({
      all: SAMPLE_ORDERS.length,
      active: filterOrders(SAMPLE_ORDERS, 'active').length,
      completed: filterOrders(SAMPLE_ORDERS, 'completed').length,
      cancelled: filterOrders(SAMPLE_ORDERS, 'cancelled').length,
    }),
    []
  );

  const visibleOrders = useMemo(
    () => filterOrders(SAMPLE_ORDERS, selectedFilter),
    [selectedFilter]
  );

  const handlePressViewDetails = (orderId: string) => {
    router.push({
      pathname: '/order/[id]',
      params: { id: orderId },
    });
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>My Orders</Text>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>Sample Orders</Text>
        </View>
      </View>
      <TibebAccentStrip />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        <View style={styles.innerColumn}>
          <OrderFilterTabs
            selectedFilter={selectedFilter}
            counts={counts}
            onSelectFilter={setSelectedFilter}
          />

          <View style={styles.listContainer}>
            {visibleOrders.length === 0 ? (
              <View style={styles.emptyCard}>
                <Ionicons name="receipt-outline" size={30} color={Palette.terracotta} />
                <Text style={styles.emptyTitle}>No orders in this filter</Text>
                <Text style={styles.emptyBody}>
                  Select another order status filter above to view sample orders.
                </Text>
              </View>
            ) : (
              visibleOrders.map((order) => (
                <OrderCard
                  key={order.id}
                  order={order}
                  onPressViewDetails={handlePressViewDetails}
                />
              ))
            )}
          </View>
        </View>
      </ScrollView>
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
  },
  headerTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 22,
    color: Palette.charcoal,
  },
  badge: {
    backgroundColor: Palette.forestGreenSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  badgeText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11,
    color: Palette.forestGreen,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    alignItems: 'center',
    paddingBottom: Spacing.xl,
  },
  innerColumn: {
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  listContainer: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
    gap: Spacing.md,
  },
  emptyCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.sm,
  },
  emptyTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 17,
    color: Palette.charcoal,
  },
  emptyBody: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    color: Palette.textSecondary,
    textAlign: 'center',
  },
});
