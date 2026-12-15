import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
import { ProductItem } from '@/data/homeData';

import { ProductCard } from './ProductCard';

interface ProductGridProps {
  title: string;
  subtitle?: string;
  products: ProductItem[];
  isFavorite: (productId: string) => boolean;
  onToggleFavorite: (productId: string) => void;
  onPressProduct: (product: ProductItem) => void;
  emptyMessage?: string;
  onResetFilters?: () => void;
}

export function ProductGrid({
  title,
  subtitle,
  products,
  isFavorite,
  onToggleFavorite,
  onPressProduct,
  emptyMessage,
  onResetFilters,
}: ProductGridProps) {
  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <View style={styles.titleBlock}>
          <Text style={styles.heading}>{title}</Text>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        </View>

        <View style={styles.samplePill}>
          <Text style={styles.samplePillText}>Sample Data</Text>
        </View>
      </View>

      {products.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyText}>
            {emptyMessage ?? 'No matching sample crafts found.'}
          </Text>
          {onResetFilters ? (
            <Pressable
              onPress={onResetFilters}
              style={({ pressed }) => [styles.resetButton, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Clear active filters">
              <Text style={styles.resetButtonText}>Show all crafts</Text>
            </Pressable>
          ) : null}
        </View>
      ) : (
        <View style={styles.grid}>
          {products.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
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
  samplePill: {
    backgroundColor: Palette.forestGreenSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  samplePillText: {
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
    padding: Spacing.lg,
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
    backgroundColor: Palette.terracottaSoft,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.pill,
  },
  resetButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13,
    color: Palette.terracotta,
  },
  pressed: {
    opacity: 0.8,
  },
});
