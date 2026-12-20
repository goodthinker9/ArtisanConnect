import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
import { MAX_CART_ITEM_QUANTITY } from '@/types/cart';

interface ProductQuantitySelectorProps {
  quantity: number;
  stockQuantity: number;
  onIncrement: () => void;
  onDecrement: () => void;
  disabled?: boolean;
}

export function ProductQuantitySelector({
  quantity,
  stockQuantity,
  onIncrement,
  onDecrement,
  disabled = false,
}: ProductQuantitySelectorProps) {
  const isOutOfStock = stockQuantity <= 0;
  const maxSelectable = Math.min(stockQuantity, MAX_CART_ITEM_QUANTITY);
  const canDecrement = !disabled && !isOutOfStock && quantity > 1;
  const canIncrement = !disabled && !isOutOfStock && quantity < maxSelectable;

  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>Quantity</Text>
        <Text style={[styles.stockText, isOutOfStock && styles.outOfStockText]}>
          {isOutOfStock
            ? 'Out of stock'
            : stockQuantity > MAX_CART_ITEM_QUANTITY
              ? `${stockQuantity} available (max ${MAX_CART_ITEM_QUANTITY} per item)`
              : `${stockQuantity} available`}
        </Text>
      </View>

      {isOutOfStock ? (
        <View style={styles.outOfStockBanner}>
          <Ionicons name="alert-circle-outline" size={18} color={Palette.terracotta} />
          <Text style={styles.outOfStockMessage}>
            This item is currently out of stock and cannot be added to your cart.
          </Text>
        </View>
      ) : (
        <View style={styles.stepperRow}>
          <View style={styles.stepper}>
            <Pressable
              disabled={!canDecrement}
              onPress={onDecrement}
              style={({ pressed }) => [
                styles.stepButton,
                !canDecrement && styles.stepButtonDisabled,
                pressed && canDecrement && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityState={{ disabled: !canDecrement }}
              accessibilityLabel="Decrease quantity">
              <Ionicons
                name="remove"
                size={18}
                color={canDecrement ? Palette.charcoal : Palette.textMuted}
              />
            </Pressable>

            <View style={styles.qtyBox}>
              <Text style={styles.qtyText} accessibilityLabel={`Selected quantity ${quantity}`}>
                {quantity}
              </Text>
            </View>

            <Pressable
              disabled={!canIncrement}
              onPress={onIncrement}
              style={({ pressed }) => [
                styles.stepButton,
                !canIncrement && styles.stepButtonDisabled,
                pressed && canIncrement && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityState={{ disabled: !canIncrement }}
              accessibilityLabel="Increase quantity">
              <Ionicons
                name="add"
                size={18}
                color={canIncrement ? Palette.charcoal : Palette.textMuted}
              />
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    gap: Spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontFamily: FontFamilies.headingSemiBold,
    fontSize: 16,
    color: Palette.charcoal,
  },
  stockText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    color: Palette.forestGreen,
  },
  outOfStockText: {
    color: Palette.error,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Palette.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    overflow: 'hidden',
  },
  stepButton: {
    width: 44,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepButtonDisabled: {
    opacity: 0.45,
  },
  qtyBox: {
    minWidth: 48,
    height: 42,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: Palette.border,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.sm,
  },
  qtyText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15,
    color: Palette.charcoal,
  },
  outOfStockBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Palette.terracottaSoft,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.md,
  },
  outOfStockMessage: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    lineHeight: 18,
    color: Palette.terracottaDark,
  },
  pressed: {
    opacity: 0.72,
  },
});
