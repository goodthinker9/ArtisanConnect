import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { SafeImage } from '@/components/home/SafeImage';
import { CardShadow, FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
import { CartItem } from '@/context/CartContext';
import { formatEtbPrice, getVariationDisplayEntries } from '@/data/homeData';

interface CheckoutOrderSummaryProps {
  items: CartItem[];
  totalQuantity: number;
  subtotalEtb: number;
}

export function CheckoutOrderSummary({
  items,
  totalQuantity,
  subtotalEtb,
}: CheckoutOrderSummaryProps) {
  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <Text style={styles.sectionTitle}>Order Summary</Text>
        <Text style={styles.itemCount}>
          {totalQuantity} {totalQuantity === 1 ? 'item' : 'items'}
        </Text>
      </View>

      <View style={styles.card}>
        {items.map((item, idx) => {
          const variations = getVariationDisplayEntries(
            item.productId,
            item.selectedVariations
          );

          return (
            <React.Fragment key={item.cartKey}>
              {idx > 0 ? <View style={styles.divider} /> : null}

              <View style={styles.itemRow}>
                <SafeImage
                  source={item.image}
                  alt={item.productName}
                  style={styles.image}
                  fallbackLabel={item.productName}
                />

                <View style={styles.itemInfo}>
                  <Text style={styles.productName} numberOfLines={2}>
                    {item.productName}
                  </Text>
                  <Text style={styles.artisanName} numberOfLines={1}>
                    {item.artisanName}
                  </Text>

                  {variations.length > 0 ? (
                    <View style={styles.variationsWrap}>
                      {variations.map((entry) => (
                        <View key={entry.id} style={styles.variationPill}>
                          <Text style={styles.variationText}>
                            {entry.label}: {entry.value}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ) : null}

                  <View style={styles.priceQtyRow}>
                    <Text style={styles.unitMeta}>
                      Qty: {item.quantity} × {formatEtbPrice(item.priceEtb)}
                    </Text>
                    <Text style={styles.lineTotal}>
                      {formatEtbPrice(item.priceEtb * item.quantity)}
                    </Text>
                  </View>
                </View>
              </View>
            </React.Fragment>
          );
        })}

        <View style={styles.divider} />

        <View style={styles.subtotalRow}>
          <Text style={styles.subtotalLabel}>Subtotal</Text>
          <Text style={styles.subtotalValue}>{formatEtbPrice(subtotalEtb)}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 18,
    color: Palette.charcoal,
  },
  itemCount: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12.5,
    color: Palette.forestGreen,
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
  itemRow: {
    flexDirection: 'row',
    gap: Spacing.md,
    alignItems: 'flex-start',
  },
  image: {
    width: 68,
    height: 68,
    borderRadius: Radius.md,
    backgroundColor: Palette.surfaceMuted,
  },
  itemInfo: {
    flex: 1,
    gap: 3,
  },
  productName: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    lineHeight: 19,
    color: Palette.charcoal,
  },
  artisanName: {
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
  priceQtyRow: {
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
    fontSize: 13.5,
    color: Palette.forestGreen,
  },
  divider: {
    height: 1,
    backgroundColor: Palette.border,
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
});
