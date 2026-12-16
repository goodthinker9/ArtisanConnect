import { Ionicons } from '@expo/vector-icons';
import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { SafeImage } from '@/components/home/SafeImage';
import { CardShadow, FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
import { CartItem } from '@/context/CartContext';
import { formatEtbPrice, getProductById } from '@/data/homeData';

interface CartItemCardProps {
  item: CartItem;
  onPressProduct: (productId: string) => void;
  onIncrement: (cartKey: string, currentQty: number) => void;
  onDecrement: (cartKey: string, currentQty: number) => void;
  onRemove: (cartKey: string) => void;
}

export function CartItemCard({
  item,
  onPressProduct,
  onIncrement,
  onDecrement,
  onRemove,
}: CartItemCardProps) {
  const variationEntries = useMemo(() => {
    const product = getProductById(item.productId);
    const groups = product?.variationGroups ?? [];

    return Object.entries(item.selectedVariations).map(([groupId, value]) => {
      const matchedGroup = groups.find((group) => group.id === groupId);
      return {
        id: groupId,
        label: matchedGroup?.name ?? groupId,
        value,
      };
    });
  }, [item.productId, item.selectedVariations]);

  const canDecrement = item.quantity > 1;
  const canIncrement = item.quantity < item.maxStock;

  return (
    <View style={styles.card}>
      <View style={styles.topRow}>
        <Pressable
          onPress={() => onPressProduct(item.productId)}
          style={({ pressed }) => [styles.imagePressable, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`View ${item.productName}`}>
          <SafeImage
            source={item.image}
            alt={item.productName}
            style={styles.image}
            fallbackLabel={item.productName}
          />
        </Pressable>

        <View style={styles.details}>
          <Pressable
            onPress={() => onPressProduct(item.productId)}
            style={({ pressed }) => [pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={`${item.productName}, open product details`}>
            <Text style={styles.productName} numberOfLines={2}>
              {item.productName}
            </Text>
          </Pressable>

          <Text style={styles.artisanName} numberOfLines={1}>
            {item.artisanName}
          </Text>

          {variationEntries.length > 0 ? (
            <View style={styles.variationsRow}>
              {variationEntries.map((entry) => (
                <View key={entry.id} style={styles.variationPill}>
                  <Text style={styles.variationText}>
                    {entry.label}: {entry.value}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}

          <View style={styles.priceRow}>
            <Text style={styles.unitPrice}>{formatEtbPrice(item.priceEtb)} each</Text>
            <Text style={styles.lineTotal}>
              {formatEtbPrice(item.priceEtb * item.quantity)}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.divider} />

      <View style={styles.actionsRow}>
        <View style={styles.qtySection}>
          <View style={styles.stepper}>
            <Pressable
              disabled={!canDecrement}
              onPress={() => onDecrement(item.cartKey, item.quantity)}
              style={({ pressed }) => [
                styles.stepButton,
                !canDecrement && styles.stepButtonDisabled,
                pressed && canDecrement && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityState={{ disabled: !canDecrement }}
              accessibilityLabel={`Decrease quantity of ${item.productName}`}>
              <Ionicons
                name="remove"
                size={16}
                color={canDecrement ? Palette.charcoal : Palette.textMuted}
              />
            </Pressable>

            <View style={styles.qtyBox}>
              <Text style={styles.qtyText} accessibilityLabel={`Quantity ${item.quantity}`}>
                {item.quantity}
              </Text>
            </View>

            <Pressable
              disabled={!canIncrement}
              onPress={() => onIncrement(item.cartKey, item.quantity)}
              style={({ pressed }) => [
                styles.stepButton,
                !canIncrement && styles.stepButtonDisabled,
                pressed && canIncrement && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityState={{ disabled: !canIncrement }}
              accessibilityLabel={`Increase quantity of ${item.productName}`}>
              <Ionicons
                name="add"
                size={16}
                color={canIncrement ? Palette.charcoal : Palette.textMuted}
              />
            </Pressable>
          </View>

          {!canIncrement ? (
            <Text style={styles.stockLimitHint}>Max stock ({item.maxStock})</Text>
          ) : null}
        </View>

        <Pressable
          onPress={() => onRemove(item.cartKey)}
          style={({ pressed }) => [styles.removeButton, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${item.productName} from cart`}>
          <Ionicons name="trash-outline" size={16} color={Palette.error} />
          <Text style={styles.removeText}>Remove</Text>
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
  topRow: {
    flexDirection: 'row',
    gap: Spacing.md,
    alignItems: 'flex-start',
  },
  imagePressable: {
    width: 92,
    height: 92,
    borderRadius: Radius.md,
    overflow: 'hidden',
    backgroundColor: Palette.surfaceMuted,
  },
  image: {
    width: '100%',
    height: '100%',
  },
  details: {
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
    fontSize: 12.5,
    color: Palette.textSecondary,
  },
  variationsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  variationPill: {
    backgroundColor: Palette.warmIvory,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  variationText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 11.5,
    color: Palette.charcoal,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    marginTop: 4,
  },
  unitPrice: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    color: Palette.textSecondary,
  },
  lineTotal: {
    fontFamily: FontFamilies.bodyBold,
    fontSize: 14.5,
    color: Palette.forestGreen,
  },
  divider: {
    height: 1,
    backgroundColor: Palette.border,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    flexWrap: 'wrap',
  },
  qtySection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Palette.warmIvory,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    overflow: 'hidden',
  },
  stepButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepButtonDisabled: {
    opacity: 0.45,
  },
  qtyBox: {
    minWidth: 38,
    height: 36,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: Palette.border,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.xs,
    backgroundColor: Palette.surface,
  },
  qtyText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.charcoal,
  },
  stockLimitHint: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 11.5,
    color: Palette.terracotta,
  },
  removeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radius.pill,
    backgroundColor: '#FBEAEA',
  },
  removeText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12.5,
    color: Palette.error,
  },
  pressed: {
    opacity: 0.78,
  },
});
