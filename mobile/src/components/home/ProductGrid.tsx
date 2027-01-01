import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';

import { CatalogProductCardItem, ProductCard } from './ProductCard';

interface ProductGridProps {
  title: string;
  subtitle?: string;
  badgeLabel?: string;
  products: CatalogProductCardItem[];
  isFavorite: (productId: string) => boolean;
  onToggleFavorite: (productId: string) => void;
  onPressProduct: (product: CatalogProductCardItem) => void;
  emptyMessage?: string;
  onResetFilters?: () => void;
}

export function ProductGrid({
  title,
  subtitle,
  badgeLabel,
  products,
  isFavorite,
  onToggleFavorite,
  onPressProduct,
  emptyMessage,
  onResetFilters,
}: ProductGridProps) {
  const colors = useThemeColors();
  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <View style={styles.titleBlock}>
          <Text style={[styles.heading, { color: colors.text }]}>{title}</Text>
          {subtitle ? <Text style={[styles.subtitle, { color: colors.textSecondary }]}>{subtitle}</Text> : null}
        </View>

        {badgeLabel ? (
          <View
            testID="product-grid-badge"
            style={[
              styles.badgePill,
              {
                backgroundColor: colors.successSoft,
              },
            ]}>
            <Text
              testID="product-grid-badge-text"
              style={[
                styles.badgePillText,
                { color: colors.secondaryAccent },
              ]}>
              {badgeLabel}
            </Text>
          </View>
        ) : null}
      </View>

      {products.length === 0 ? (
        <View style={[styles.emptyCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
            {emptyMessage ?? 'No matching products found.'}
          </Text>
          {onResetFilters ? (
            <Pressable
              onPress={onResetFilters}
              style={({ pressed }) => [
                styles.resetButton,
                { backgroundColor: colors.accent },
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Clear active filters">
              <Text style={[styles.resetButtonText, { color: colors.background }]}>
                Show all products
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : (
        <View style={styles.grid}>
          {products.map((product, index) => (
            <ProductCard
              key={product.id}
              product={product}
              index={index}
              isFavorite={isFavorite(product.id)}
              onToggleFavorite={onToggleFavorite}
              onPressProduct={onPressProduct}
            />
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.md,
    gap: Spacing.sm,
  },
  titleBlock: {
    flex: 1,
  },
  heading: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 20,
    lineHeight: 26,
    color: Palette.charcoal,
  },
  subtitle: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    color: Palette.textSecondary,
    marginTop: 2,
  },
  badgePill: {
    backgroundColor: Palette.forestGreenSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  badgePillText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11,
    color: Palette.forestGreen,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: Spacing.md,
  },
  emptyCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.md,
  },
  emptyText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    color: Palette.textSecondary,
    textAlign: 'center',
  },
  resetButton: {
    backgroundColor: Palette.terracotta,
    paddingHorizontal: Spacing.lg,
    paddingVertical: 9,
    borderRadius: Radius.pill,
  },
  resetButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13,
    color: Palette.surface,
  },
  pressed: {
    opacity: 0.85,
  },
});
