import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';

export interface CatalogProductSpecs {
  description: string;
  materials: unknown[];
  craftsmanship: string | null;
  origin: string;
  specifications: unknown[];
}

interface NormalizedSpecRow {
  key: string;
  label: string;
  value: string;
}

function normalizeMaterials(raw: unknown[]): string[] {
  if (!Array.isArray(raw)) return [];
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (trimmed) result.push(trimmed);
    } else if (item && typeof item === 'object' && !Array.isArray(item)) {
      const rec = item as Record<string, unknown>;
      const val =
        typeof rec.name === 'string'
          ? rec.name
          : typeof rec.label === 'string'
            ? rec.label
            : typeof rec.value === 'string'
              ? rec.value
              : '';
      if (val.trim()) result.push(val.trim());
    }
  }
  return result;
}

function normalizeSpecifications(raw: unknown[]): NormalizedSpecRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: NormalizedSpecRow[] = [];

  raw.forEach((item, index) => {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (trimmed) {
        rows.push({ key: `spec-${index}`, label: `Detail ${index + 1}`, value: trimmed });
      }
      return;
    }

    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const rec = item as Record<string, unknown>;
      const labelRaw = rec.label ?? rec.name ?? rec.key;
      const valueRaw = rec.value;
      if (
        typeof labelRaw === 'string' &&
        labelRaw.trim() &&
        valueRaw !== undefined &&
        valueRaw !== null
      ) {
        rows.push({
          key: `spec-${index}-${labelRaw.trim()}`,
          label: labelRaw.trim(),
          value: String(valueRaw).trim(),
        });
        return;
      }

      const entries = Object.entries(rec).filter(
        ([, val]) => val !== undefined && val !== null && String(val).trim() !== ''
      );
      if (entries.length > 0) {
        const [firstKey, firstVal] = entries[0];
        rows.push({
          key: `spec-${index}-${firstKey}`,
          label: firstKey,
          value: String(firstVal).trim(),
        });
      }
    }
  });

  return rows;
}

interface ProductDetailsSpecsProps {
  product: CatalogProductSpecs;
}

export function ProductDetailsSpecs({ product }: ProductDetailsSpecsProps) {
  const colors = useThemeColors();
  const materials = useMemo(
    () => normalizeMaterials(product.materials),
    [product.materials]
  );
  const specifications = useMemo(
    () => normalizeSpecifications(product.specifications),
    [product.specifications]
  );

  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: colors.text }]}>Craft Details & Specifications</Text>

      <View style={[styles.card, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
        <View style={styles.block}>
          <Text style={[styles.blockLabel, { color: colors.secondaryAccent }]}>Description</Text>
          <Text style={[styles.blockText, { color: colors.text }]}>{product.description}</Text>
        </View>

        {materials.length > 0 ? (
          <>
            <View style={[styles.divider, { backgroundColor: colors.border }]} />
            <View style={styles.block}>
              <Text style={[styles.blockLabel, { color: colors.secondaryAccent }]}>Materials</Text>
              {materials.map((material, idx) => (
                <View key={`${idx}-${material}`} style={styles.bulletRow}>
                  <View style={[styles.bulletDot, { backgroundColor: colors.accent }]} />
                  <Text style={[styles.blockText, { color: colors.text }]}>{material}</Text>
                </View>
              ))}
            </View>
          </>
        ) : null}

        {product.craftsmanship ? (
          <>
            <View style={[styles.divider, { backgroundColor: colors.border }]} />
            <View style={styles.block}>
              <Text style={[styles.blockLabel, { color: colors.secondaryAccent }]}>Craftsmanship</Text>
              <Text style={[styles.blockText, { color: colors.text }]}>{product.craftsmanship}</Text>
            </View>
          </>
        ) : null}

        <View style={[styles.divider, { backgroundColor: colors.border }]} />

        <View style={styles.block}>
          <Text style={[styles.blockLabel, { color: colors.secondaryAccent }]}>Origin</Text>
          <Text style={[styles.blockText, { color: colors.text }]}>{product.origin}</Text>
        </View>

        {specifications.length > 0 ? (
          <>
            <View style={[styles.divider, { backgroundColor: colors.border }]} />
            <View style={styles.block}>
              <Text style={[styles.blockLabel, { color: colors.secondaryAccent }]}>Specifications</Text>
              <View style={styles.specList}>
                {specifications.map((spec) => (
                  <View key={spec.key} style={styles.specRow}>
                    <Text style={[styles.specLabel, { color: colors.textSecondary }]}>{spec.label}</Text>
                    <Text style={[styles.specValue, { color: colors.text }]}>{spec.value}</Text>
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
