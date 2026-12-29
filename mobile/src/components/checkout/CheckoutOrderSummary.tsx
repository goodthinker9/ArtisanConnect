import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { SafeImage } from '@/components/home/SafeImage';
import { CardShadow, FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';
import { formatEtbPrice } from '@/data/homeData';
import { CustomerCartItem } from '@/types/cart';

interface CheckoutOrderSummaryProps {
  items: CustomerCartItem[];
  totalQuantity: number;
  subtotalEtb: number;
}

export function CheckoutOrderSummary({
  items,
  totalQuantity,
  subtotalEtb,
}: CheckoutOrderSummaryProps) {
  const colors = useThemeColors();
  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Order Summary</Text>
        <Text style={[styles.itemCount, { color: colors.secondaryAccent }]}>
          {totalQuantity} {totalQuantity === 1 ? 'item' : 'items'}
        </Text>
      </View>

      <View style={[styles.card, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
        {items.map((item, idx) => {
          const productName = item.product_name ?? 'Unavailable item';
          const artisanName = item.artisan_name ?? 'Artisan workshop unavailable';
          const variantTitle =
            item.variant_title && item.variant_title !== 'Standard'
              ? item.variant_title
              : null;
          const unitPriceText =
            item.unit_price_etb !== null
              ? formatEtbPrice(item.unit_price_etb)
              : 'Price unavailable';
          const lineTotalText =
            item.line_total_etb !== null
              ? formatEtbPrice(item.line_total_etb)
              : 'Unavailable';

          return (
            <React.Fragment key={item.id}>
              {idx > 0 ? <View style={styles.divider} /> : null}

              <View style={styles.itemRow}>
                <SafeImage
                  source={item.primary_image_url ?? ''}
                  alt={productName}
                  style={[styles.image, { backgroundColor: colors.backgroundSelected }]}
                  fallbackLabel={productName}
                />

                <View style={styles.itemInfo}>
                  <Text style={[styles.productName, { color: colors.text }]} numberOfLines={2}>
                    {productName}
                  </Text>
                  <Text style={[styles.artisanName, { color: colors.textSecondary }]} numberOfLines={1}>
                    {artisanName}
                  </Text>

                  {variantTitle ? (
                    <Text style={[styles.variantTitle, { color: colors.textSecondary }]} numberOfLines={1}>
                      Variant: {variantTitle}
                    </Text>
                  ) : null}

                  {item.selected_options.length > 0 ? (
                    <View style={styles.variationsWrap}>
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

                  <View style={styles.priceQtyRow}>
                    <Text style={[styles.unitMeta, { color: colors.textSecondary }]}>
                      Qty: {item.quantity} × {unitPriceText}
                    </Text>
                    <Text style={[styles.lineTotal, { color: colors.secondaryAccent }]}>{lineTotalText}</Text>
                  </View>
                </View>
              </View>
            </React.Fragment>
          );
        })}

        <View style={[styles.divider, { backgroundColor: colors.border }]} />

        <View style={styles.subtotalRow}>
          <Text style={[styles.subtotalLabel, { color: colors.text }]}>Subtotal</Text>
          <Text style={[styles.subtotalValue, { color: colors.secondaryAccent }]}>{formatEtbPrice(subtotalEtb)}</Text>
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
  variantTitle: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 11.5,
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
