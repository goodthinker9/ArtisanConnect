import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FontFamilies, MaxContentWidth, Palette, Radius, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';
import { formatEtbPrice } from '@/data/homeData';

interface CartOrderSummaryProps {
  totalQuantity: number;
  availableItemCount: number;
  unavailableItemCount: number;
  hasUnavailableItems: boolean;
  subtotalEtb: number;
  busy?: boolean;
  onPressCheckout: () => void;
}

export function CartOrderSummary({
  totalQuantity,
  availableItemCount,
  unavailableItemCount,
  hasUnavailableItems,
  subtotalEtb,
  busy = false,
  onPressCheckout,
}: CartOrderSummaryProps) {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const bottomPadding = Math.max(insets.bottom, Platform.OS === 'android' ? 14 : 12);

  const checkoutDisabled =
    busy || hasUnavailableItems || availableItemCount <= 0;

  return (
    <View style={[styles.wrapper, { backgroundColor: colors.backgroundElement, borderTopColor: colors.border, paddingBottom: bottomPadding }]}>
      <View style={styles.inner}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Cart Summary</Text>

        <View style={styles.row}>
          <Text style={[styles.label, { color: colors.textSecondary }]}>Total Quantity</Text>
          <Text style={[styles.value, { color: colors.text }]}>
            {totalQuantity} {totalQuantity === 1 ? 'item' : 'items'}
          </Text>
        </View>

        {hasUnavailableItems ? (
          <View style={styles.row}>
            <Text style={[styles.warningLabel, { color: colors.accent }]}>Unavailable Items</Text>
            <Text style={[styles.warningValue, { color: colors.accent }]}>{unavailableItemCount}</Text>
          </View>
        ) : null}

        <View style={[styles.divider, { backgroundColor: colors.border }]} />

        <View style={styles.row}>
          <Text style={[styles.totalLabel, { color: colors.text }]}>
            {hasUnavailableItems ? 'Subtotal (Purchasable)' : 'Subtotal'}
          </Text>
          <Text style={[styles.totalValue, { color: colors.secondaryAccent }]}>{formatEtbPrice(subtotalEtb)}</Text>
        </View>

        {hasUnavailableItems ? (
          <View style={[styles.blockNotice, { backgroundColor: colors.backgroundSelected }]}>
            <Ionicons name="alert-circle-outline" size={16} color={colors.accent} />
            <Text style={[styles.blockNoticeText, { color: colors.textSecondary }]}>
              Remove unavailable items before proceeding to checkout. Unavailable items are
              excluded from the subtotal.
            </Text>
          </View>
        ) : (
          <Text style={[styles.note, { color: colors.textSecondary }]}>
            Delivery fees and final order totals are calculated during checkout.
          </Text>
        )}

        <Pressable
          disabled={checkoutDisabled}
          onPress={onPressCheckout}
          style={({ pressed }) => [
            styles.checkoutButton,
            { backgroundColor: colors.accent },
            checkoutDisabled && [styles.checkoutButtonDisabled, { backgroundColor: colors.textSecondary }],
            pressed && !checkoutDisabled && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityState={{ disabled: checkoutDisabled }}
          accessibilityLabel="Proceed to Checkout">
          <Text style={[styles.checkoutText, { color: colors.background }]}>
            {hasUnavailableItems ? 'Remove Unavailable Items First' : 'Proceed to Checkout'}
          </Text>
          <Ionicons name="arrow-forward" size={18} color={colors.background} />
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
  warningLabel: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    color: Palette.error,
  },
  warningValue: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.error,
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
  blockNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.xs,
    backgroundColor: '#FBEAEA',
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
  },
  blockNoticeText: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
    lineHeight: 17,
    color: Palette.error,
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
  checkoutButtonDisabled: {
    backgroundColor: Palette.textMuted,
    opacity: 0.72,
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
