import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
import { ProductItem } from '@/data/homeData';

interface ProductDetailsSpecsProps {
  product: ProductItem;
}

export function ProductDetailsSpecs({ product }: ProductDetailsSpecsProps) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Craft Details & Specifications</Text>

      <View style={styles.card}>
        <View style={styles.block}>
          <Text style={styles.blockLabel}>Description</Text>
          <Text style={styles.blockText}>{product.description}</Text>
        </View>

        <View style={styles.divider} />

        <View style={styles.block}>
          <Text style={styles.blockLabel}>Materials</Text>
          {product.materials.map((material) => (
            <View key={material} style={styles.bulletRow}>
              <View style={styles.bulletDot} />
              <Text style={styles.blockText}>{material}</Text>
            </View>
          ))}
        </View>

        <View style={styles.divider} />

        <View style={styles.block}>
          <Text style={styles.blockLabel}>Craftsmanship</Text>
          <Text style={styles.blockText}>{product.craftsmanship}</Text>
        </View>

        <View style={styles.divider} />

        <View style={styles.block}>
          <Text style={styles.blockLabel}>Origin</Text>
          <Text style={styles.blockText}>{product.origin}</Text>
        </View>

        {product.specifications.length > 0 ? (
          <>
            <View style={styles.divider} />
            <View style={styles.block}>
              <Text style={styles.blockLabel}>Specifications</Text>
              <View style={styles.specList}>
                {product.specifications.map((spec) => (
                  <View key={spec.label} style={styles.specRow}>
                    <Text style={styles.specLabel}>{spec.label}</Text>
                    <Text style={styles.specValue}>{spec.value}</Text>
                  </View>
                ))}
              </View>
            </View>
          </>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.xl,
  },
  sectionTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 18,
    color: Palette.charcoal,
    marginBottom: Spacing.md,
  },
  card: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  block: {
    gap: 6,
  },
  blockLabel: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13,
    color: Palette.forestGreen,
    textTransform: 'uppercase',
    letterSpacing: 0.7,
  },
  blockText: {
    flex: 1,
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    lineHeight: 21,
    color: Palette.charcoal,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  bulletDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Palette.terracotta,
  },
  divider: {
    height: 1,
    backgroundColor: Palette.border,
  },
  specList: {
    gap: Spacing.sm,
  },
  specRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  specLabel: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    color: Palette.textSecondary,
    width: '38%',
  },
  specValue: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    color: Palette.charcoal,
    textAlign: 'right',
  },
});
