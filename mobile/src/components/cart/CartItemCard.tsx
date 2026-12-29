import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { SafeImage } from '@/components/home/SafeImage';
import { CardShadow, FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';
import { formatEtbPrice } from '@/data/homeData';
import { CustomerCartItem, MAX_CART_ITEM_QUANTITY } from '@/types/cart';

interface CartItemCardProps {
  item: CustomerCartItem;
  pending?: boolean;
  disabled?: boolean;
  onPressProduct: (productId: string) => void;
  onIncrement: (itemId: string, currentQty: number) => void;
  onDecrement: (itemId: string, currentQty: number) => void;
  onRemove: (itemId: string) => void;
}

export function CartItemCard({
  item,
  pending = false,
  disabled = false,
  onPressProduct,
  onIncrement,
  onDecrement,
  onRemove,
}: CartItemCardProps) {
  const colors = useThemeColors();
  const productName = item.product_name ?? 'Unavailable item';
  const artisanName = item.artisan_name ?? 'Artisan workshop unavailable';
  const canOpenProduct = Boolean(item.product_id);
  const controlsLocked = pending || disabled;

  const effectiveMax = Math.min(
    item.stock_quantity ?? 0,
    MAX_CART_ITEM_QUANTITY
  );
  const canDecrement = !controlsLocked && item.is_purchasable && item.quantity > 1;
  const canIncrement =
    !controlsLocked && item.is_purchasable && item.quantity < effectiveMax;

  const unitPriceText =
    item.unit_price_etb !== null
      ? `${formatEtbPrice(item.unit_price_etb)} each`
      : 'Price unavailable';
  const lineTotalText =
    item.line_total_etb !== null
      ? formatEtbPrice(item.line_total_etb)
      : 'Unavailable';

  const variantTitle =
    item.variant_title && item.variant_title !== 'Standard' ? item.variant_title : null;

  return (
    <View style={[styles.card, { backgroundColor: colors.backgroundElement, borderColor: colors.border }, !item.is_purchasable && [styles.cardUnavailable, { borderColor: colors.accent }]]}>
      {!item.is_purchasable ? (
        <View style={[styles.unavailableBanner, { backgroundColor: colors.backgroundSelected }]}>
          <Ionicons name="warning-outline" size={16} color={colors.accent} />
          <View style={styles.unavailableCopy}>
            <Text style={[styles.unavailableBadgeText, { color: colors.accent }]}>Unavailable</Text>
            <Text style={[styles.unavailableReason, { color: colors.text }]}>
              {item.unavailable_reason ??
                'This item is currently unavailable for checkout. Remove it to continue.'}
            </Text>
          </View>
        </View>
      ) : null}

      <View style={styles.topRow}>
        {canOpenProduct && item.product_id ? (
          <Pressable
            onPress={() => onPressProduct(item.product_id!)}
            style={({ pressed }) => [styles.imagePressable, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={`View ${productName}`}>
            <SafeImage
              source={item.primary_image_url ?? ''}
              alt={productName}
              style={[styles.image, { backgroundColor: colors.backgroundSelected }]}
              fallbackLabel={productName}
            />
          </Pressable>
        ) : (
          <View style={styles.imagePressable}>
            <SafeImage
              source={item.primary_image_url ?? ''}
              alt={productName}
              style={[styles.image, { backgroundColor: colors.backgroundSelected }]}
              fallbackLabel={productName}
            />
          </View>
        )}

        <View style={styles.details}>
          {canOpenProduct && item.product_id ? (
            <Pressable
              onPress={() => onPressProduct(item.product_id!)}
              style={({ pressed }) => [pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={`${productName}, open product details`}>
              <Text style={[styles.productName, { color: colors.text }]} numberOfLines={2}>
                {productName}
              </Text>
            </Pressable>
          ) : (
            <Text style={[styles.productName, { color: colors.text }]} numberOfLines={2}>
              {productName}
            </Text>
          )}

          <Text style={[styles.artisanName, { color: colors.textSecondary }]} numberOfLines={1}>
            {artisanName}
          </Text>

          {variantTitle ? (
            <Text style={[styles.variantTitle, { color: colors.textSecondary }]} numberOfLines={1}>
              Variant: {variantTitle}
            </Text>
          ) : null}

          {item.selected_options.length > 0 ? (
            <View style={styles.variationsRow}>
              {item.selected_options.map((option) => (
                <View
                  key={`${option.option_name}:${option.value}`}
                  style={[styles.variationPill, { backgroundColor: colors.backgroundSelected, borderColor: colors.border }]}>
                  <Text style={[styles.variationText, { color: colors.text }]}>
                    {option.option_name}: {option.value}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}

          <View style={styles.priceRow}>
            <Text style={[styles.unitPrice, { color: colors.textSecondary }]}>{unitPriceText}</Text>
            <Text
              style={[
                styles.lineTotal,
                !item.is_purchasable && [styles.lineTotalMuted, { color: colors.textSecondary }],
              ]}>
              {lineTotalText}
            </Text>
          </View>
        </View>
      </View>

      <View style={[styles.divider, { backgroundColor: colors.border }]} />

      <View style={styles.actionsRow}>
        <View style={styles.qtySection}>
          <View style={[styles.stepper, { backgroundColor: colors.backgroundElement, borderColor: colors.border }, !item.is_purchasable && styles.stepperMuted]}>
            <Pressable
              disabled={!canDecrement}
              onPress={() => onDecrement(item.id, item.quantity)}
              style={({ pressed }) => [
                styles.stepButton,
                !canDecrement && styles.stepButtonDisabled,
                pressed && canDecrement && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityState={{ disabled: !canDecrement }}
              accessibilityLabel={`Decrease quantity of ${productName}`}>
              <Ionicons
                name="remove"
                size={16}
                color={canDecrement ? colors.text : colors.textSecondary}
              />
            </Pressable>

            <View style={styles.qtyBox}>
              {pending ? (
                <ActivityIndicator size="small" color={colors.accent} />
              ) : (
                <Text style={[styles.qtyText, { color: colors.text }]} accessibilityLabel={`Quantity ${item.quantity}`}>
                  {item.quantity}
                </Text>
              )}
            </View>

            <Pressable
              disabled={!canIncrement}
              onPress={() => onIncrement(item.id, item.quantity)}
              style={({ pressed }) => [
                styles.stepButton,
                !canIncrement && styles.stepButtonDisabled,
                pressed && canIncrement && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityState={{ disabled: !canIncrement }}
              accessibilityLabel={`Increase quantity of ${productName}`}>
              <Ionicons
                name="add"
                size={16}
                color={canIncrement ? colors.text : colors.textSecondary}
              />
            </Pressable>
          </View>

          {item.is_purchasable && item.quantity >= effectiveMax ? (
            <Text style={[styles.stockLimitHint, { color: colors.accent }]}>
              {item.stock_quantity !== null && item.stock_quantity <= MAX_CART_ITEM_QUANTITY
                ? `Max stock (${item.stock_quantity})`
                : `Max ${MAX_CART_ITEM_QUANTITY} per item`}
            </Text>
          ) : null}
        </View>

        <Pressable
          disabled={controlsLocked}
          onPress={() => onRemove(item.id)}
          style={({ pressed }) => [
            styles.removeButton,
            { backgroundColor: colors.backgroundSelected },
            controlsLocked && styles.stepButtonDisabled,
            pressed && !controlsLocked && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityState={{ disabled: controlsLocked }}
          accessibilityLabel={`Remove ${productName} from cart`}>
          <Ionicons name="trash-outline" size={16} color={colors.accent} />
          <Text style={[styles.removeText, { color: colors.accent }]}>Remove</Text>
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
  cardUnavailable: {
    borderColor: '#E5B4B4',
  },
  unavailableBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    backgroundColor: '#FBEAEA',
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.sm,
  },
  unavailableCopy: {
    flex: 1,
    gap: 2,
  },
  unavailableBadgeText: {
    fontFamily: FontFamilies.bodyBold,
    fontSize: 11.5,
    color: Palette.error,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  unavailableReason: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
    lineHeight: 17,
    color: Palette.charcoal,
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
  variantTitle: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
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
  lineTotalMuted: {
    color: Palette.textMuted,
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
    flexWrap: 'wrap',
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
  stepperMuted: {
    opacity: 0.65,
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
