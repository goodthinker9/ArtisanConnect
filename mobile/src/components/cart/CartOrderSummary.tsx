import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FontFamilies, MaxContentWidth, Palette, Radius, Spacing } from '@/constants/theme';
import { formatEtbPrice } from '@/data/homeData';

interface CartOrderSummaryProps {
  totalQuantity: number;
  subtotalEtb: number;
  onPressCheckout: () => void;
}

export function CartOrderSummary({
  totalQuantity,
  subtotalEtb,
  onPressCheckout,
}: CartOrderSummaryProps) {
  const insets = useSafeAreaInsets();
  const bottomPadding = Math.max(insets.bottom, Platform.OS === 'android' ? 14 : 12);

  return (
    <View style={[styles.wrapper, { paddingBottom: bottomPadding }]}>
      <View style={styles.inner}>
        <Text style={styles.sectionTitle}>Order Summary</Text>

        <View style={styles.row}>
          <Text style={styles.label}>Total Quantity</Text>
          <Text style={styles.value}>
            {totalQuantity} {totalQuantity === 1 ? 'item' : 'items'}
          </Text>
        </View>

        <View style={styles.row}>
          <Text style={styles.label}>Subtotal</Text>
          <Text style={styles.value}>{formatEtbPrice(subtotalEtb)}</Text>
        </View>

        <View style={styles.divider} />

        <View style={styles.row}>
          <Text style={styles.totalLabel}>Total Amount</Text>
          <Text style={styles.totalValue}>{formatEtbPrice(subtotalEtb)}</Text>
        </View>

        <Text style={styles.note}>
          Delivery fees and taxes are not included in this preview.
        </Text>

        <Pressable
          onPress={onPressCheckout}
          style={({ pressed }) => [styles.checkoutButton, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Proceed to Checkout">
          <Text style={styles.checkoutText}>Proceed to Checkout</Text>
          <Ionicons name="arrow-forward" size={18} color={Palette.surface} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    backgroundColor: Palette.surface,
    borderTopWidth: 1,
    borderTopColor: Palette.border,
    paddingTop: Spacing.md,
    paddingHorizontal: Spacing.lg,
    alignItems: 'center',
  },
  inner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: Spacing.sm,
  },
  sectionTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 17,
    color: Palette.charcoal,
    marginBottom: 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  label: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    color: Palette.textSecondary,
  },
  value: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.charcoal,
  },
  divider: {
    height: 1,
    backgroundColor: Palette.border,
    marginVertical: 2,
  },
  totalLabel: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15.5,
    color: Palette.charcoal,
  },
  totalValue: {
    fontFamily: FontFamilies.bodyBold,
    fontSize: 18,
    color: Palette.forestGreen,
  },
  note: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 11.5,
    color: Palette.textMuted,
  },
  checkoutButton: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    backgroundColor: Palette.terracotta,
    borderRadius: Radius.pill,
    minHeight: 50,
    width: '100%',
    paddingHorizontal: Spacing.xl,
  },
  checkoutText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15.5,
    color: Palette.surface,
  },
  pressed: {
    opacity: 0.85,
  },
});
