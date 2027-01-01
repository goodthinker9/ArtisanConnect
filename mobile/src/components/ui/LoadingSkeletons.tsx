import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { SkeletonBlock } from '@/components/ui/SkeletonBlock';
import { FontFamilies, Radius, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';

interface ProductGridSkeletonProps {
  title?: string;
  count?: number;
  testID?: string;
}

export function ProductGridSkeleton({
  title,
  count = 4,
  testID = 'product-grid-skeleton',
}: ProductGridSkeletonProps) {
  const colors = useThemeColors();
  const items = Array.from({ length: count }, (_, idx) => idx);

  return (
    <View
      testID={testID}
      style={styles.gridSection}
      accessibilityRole="progressbar"
      accessibilityLabel={title ?? 'Loading products'}>
      {title ? (
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>{title}</Text>
          <SkeletonBlock width={140} height={12} borderRadius={Radius.sm} />
        </View>
      ) : (
        <View style={styles.sectionHeader}>
          <SkeletonBlock width={160} height={22} borderRadius={Radius.sm} />
          <SkeletonBlock width={200} height={12} borderRadius={Radius.sm} />
        </View>
      )}

      <View style={styles.grid}>
        {items.map((item) => (
          <View
            key={item}
            style={[
              styles.card,
              {
                backgroundColor: colors.backgroundElement,
                borderColor: colors.border,
              },
            ]}>
            <View style={[styles.imageBox, { backgroundColor: colors.backgroundSelected }]}>
              <SkeletonBlock width="100%" height={160} borderRadius={0} style={styles.fill} />
            </View>
            <View style={styles.cardBody}>
              <SkeletonBlock width="90%" height={14} borderRadius={Radius.sm} />
              <SkeletonBlock width="65%" height={14} borderRadius={Radius.sm} />
              <SkeletonBlock width="50%" height={11} borderRadius={Radius.sm} />
              <SkeletonBlock width="42%" height={15} borderRadius={Radius.sm} style={styles.priceGap} />
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

export function CategoryListSkeleton({
  count = 5,
  testID = 'category-list-skeleton',
}: {
  count?: number;
  testID?: string;
}) {
  const colors = useThemeColors();
  const items = Array.from({ length: count }, (_, idx) => idx);

  return (
    <View testID={testID} style={styles.categorySection} accessibilityElementsHidden>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        scrollEnabled={false}
        contentContainerStyle={styles.categoryScroll}>
        {items.map((item) => (
          <View
            key={item}
            style={[
              styles.categoryChip,
              {
                backgroundColor: colors.backgroundElement,
                borderColor: colors.border,
              },
            ]}>
            <SkeletonBlock width={30} height={30} borderRadius={15} />
            <SkeletonBlock width={72 + (item % 2) * 22} height={12} borderRadius={Radius.sm} />
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

export function ProductDetailSkeleton({
  testID = 'product-detail-skeleton',
}: {
  testID?: string;
}) {
  const colors = useThemeColors();

  return (
    <ScrollView
      testID={testID}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.detailContent}
      accessibilityRole="progressbar"
      accessibilityLabel="Loading Craft Details">
      <View style={[styles.detailHero, { backgroundColor: colors.backgroundSelected }]}>
        <SkeletonBlock width="100%" height={360} borderRadius={0} style={styles.fill} />
      </View>

      <View style={styles.detailBody}>
        <Text style={[styles.detailLoadingLabel, { color: colors.textSecondary }]}>
          Loading Craft Details
        </Text>
        <SkeletonBlock width="82%" height={26} borderRadius={Radius.sm} />
        <SkeletonBlock width="38%" height={22} borderRadius={Radius.sm} />

        <View
          style={[
            styles.detailCard,
            {
              backgroundColor: colors.backgroundElement,
              borderColor: colors.border,
            },
          ]}>
          <SkeletonBlock width={46} height={46} borderRadius={23} />
          <View style={styles.detailCardText}>
            <SkeletonBlock width="60%" height={14} borderRadius={Radius.sm} />
            <SkeletonBlock width="42%" height={12} borderRadius={Radius.sm} />
          </View>
        </View>

        <View style={styles.variantRow}>
          <SkeletonBlock width={78} height={36} borderRadius={Radius.pill} />
          <SkeletonBlock width={94} height={36} borderRadius={Radius.pill} />
          <SkeletonBlock width={68} height={36} borderRadius={Radius.pill} />
        </View>

        <View style={styles.descriptionLines}>
          <SkeletonBlock width="100%" height={13} borderRadius={Radius.sm} />
          <SkeletonBlock width="94%" height={13} borderRadius={Radius.sm} />
          <SkeletonBlock width="76%" height={13} borderRadius={Radius.sm} />
        </View>
      </View>
    </ScrollView>
  );
}

export function ArtisanDashboardSkeleton({
  count = 3,
  testID = 'artisan-products-skeleton',
}: {
  count?: number;
  testID?: string;
}) {
  const colors = useThemeColors();
  const items = Array.from({ length: count }, (_, idx) => idx);

  return (
    <View
      testID={testID}
      style={styles.listSection}
      accessibilityRole="progressbar"
      accessibilityLabel="Loading your shop products">
      <Text style={[styles.listStatusText, { color: colors.textSecondary }]}>
        Loading your shop products...
      </Text>
      {items.map((item) => (
        <View
          key={item}
          style={[
            styles.rowCard,
            {
              backgroundColor: colors.backgroundElement,
              borderColor: colors.border,
            },
          ]}>
          <SkeletonBlock width={72} height={72} borderRadius={Radius.md} />
          <View style={styles.rowCardBody}>
            <SkeletonBlock width="78%" height={15} borderRadius={Radius.sm} />
            <SkeletonBlock width="48%" height={12} borderRadius={Radius.sm} />
            <View style={styles.rowMeta}>
              <SkeletonBlock width={64} height={20} borderRadius={Radius.pill} />
              <SkeletonBlock width={72} height={14} borderRadius={Radius.sm} />
            </View>
          </View>
        </View>
      ))}
    </View>
  );
}

export function ArtisanOrdersSkeleton({
  count = 3,
  testID = 'artisan-orders-skeleton',
}: {
  count?: number;
  testID?: string;
}) {
  const colors = useThemeColors();
  const items = Array.from({ length: count }, (_, idx) => idx);

  return (
    <View
      testID={testID}
      style={styles.listSection}
      accessibilityRole="progressbar"
      accessibilityLabel="Loading your orders">
      <Text style={[styles.listStatusText, { color: colors.textSecondary }]}>
        Loading your orders...
      </Text>
      {items.map((item) => (
        <View
          key={item}
          style={[
            styles.orderCard,
            {
              backgroundColor: colors.backgroundElement,
              borderColor: colors.border,
            },
          ]}>
          <View style={styles.orderHeader}>
            <SkeletonBlock width={112} height={15} borderRadius={Radius.sm} />
            <SkeletonBlock width={76} height={22} borderRadius={Radius.pill} />
          </View>
          <SkeletonBlock width="66%" height={12} borderRadius={Radius.sm} />
          <View style={styles.orderFooter}>
            <SkeletonBlock width={90} height={14} borderRadius={Radius.sm} />
            <SkeletonBlock width={64} height={12} borderRadius={Radius.sm} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  gridSection: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  sectionHeader: {
    gap: 6,
    marginBottom: Spacing.md,
  },
  sectionTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 20,
    lineHeight: 26,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: Spacing.md,
  },
  card: {
    width: '48.2%',
    borderRadius: Radius.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  imageBox: {
    width: '100%',
    aspectRatio: 1,
    overflow: 'hidden',
  },
  fill: {
    width: '100%',
    height: '100%',
  },
  cardBody: {
    padding: Spacing.md,
    gap: 6,
  },
  priceGap: {
    marginTop: 2,
  },
  categorySection: {
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.sm,
  },
  categoryScroll: {
    paddingHorizontal: Spacing.lg,
    gap: 10,
    alignItems: 'center',
  },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 42,
    borderRadius: Radius.pill,
    borderWidth: 1,
    paddingVertical: 5,
    paddingLeft: 6,
    paddingRight: 14,
    gap: 8,
  },
  detailContent: {
    paddingBottom: Spacing.xxl,
  },
  detailHero: {
    width: '100%',
    aspectRatio: 1,
    maxHeight: 380,
    overflow: 'hidden',
  },
  detailBody: {
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  detailLoadingLabel: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
  },
  detailCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.md,
    borderRadius: Radius.lg,
    borderWidth: 1,
  },
  detailCardText: {
    flex: 1,
    gap: 6,
  },
  variantRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    flexWrap: 'wrap',
  },
  descriptionLines: {
    gap: 8,
    marginTop: Spacing.xs,
  },
  listSection: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
    gap: Spacing.md,
  },
  listStatusText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    textAlign: 'center',
  },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.md,
    borderRadius: Radius.lg,
    borderWidth: 1,
  },
  rowCardBody: {
    flex: 1,
    gap: 8,
  },
  rowMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  orderCard: {
    padding: Spacing.md,
    borderRadius: Radius.lg,
    borderWidth: 1,
    gap: Spacing.sm,
  },
  orderHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  orderFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    marginTop: 2,
  },
});
