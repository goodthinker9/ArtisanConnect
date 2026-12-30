import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CatalogProductCardItem } from '@/components/home/ProductCard';
import { ProductGrid } from '@/components/home/ProductGrid';
import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';
import { FontFamilies, MaxContentWidth, Palette, Radius, Spacing } from '@/constants/theme';
import { useFavorites } from '@/context/FavoritesContext';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';
import {
  ApiError,
  formatCatalogError,
  getPublicProduct,
  isValidUuid,
} from '@/services/productsApi';
import { PublicProductDetail } from '@/types/product';

function toCardFromDetail(product: PublicProductDetail): CatalogProductCardItem {
  const sortedImages = [...product.images].sort(
    (a, b) => a.display_order - b.display_order
  );
  const primary =
    sortedImages.find((img) => img.is_primary) ?? sortedImages[0] ?? null;
  const variant = product.default_variant ?? product.variants[0] ?? null;
  const inStock = product.variants.some(
    (v) => v.is_available && v.stock_quantity > 0
  );

  return {
    id: product.id,
    name: product.name,
    artisanName: product.artisan.business_name,
    priceEtb: variant ? variant.price_etb : product.base_price_etb,
    image: primary?.image_url ?? null,
    imageAlt: primary?.alt_text ?? product.name,
    inStock,
  };
}

export default function WishlistScreen() {
  const { favoriteIds, isFavorite, toggleFavorite } = useFavorites();
  const colors = useThemeColors();
  const { resolvedTheme } = useThemeContext();
  const isDark = resolvedTheme === 'dark';

  const [products, setProducts] = useState<PublicProductDetail[]>([]);
  const [unavailableIds, setUnavailableIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const loadFavorites = useCallback(
    async (options?: { isRefresh?: boolean }) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const seq = ++requestSeqRef.current;

      if (favoriteIds.length === 0) {
        if (mountedRef.current) {
          setProducts([]);
          setUnavailableIds([]);
          setError(null);
          setLoading(false);
          setRefreshing(false);
        }
        return;
      }

      if (options?.isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      const validIds = favoriteIds.filter((id) => isValidUuid(id));
      const invalidIds = favoriteIds.filter((id) => !isValidUuid(id));

      try {
        const results = await Promise.allSettled(
          validIds.map((id) => getPublicProduct(id, controller.signal))
        );

        if (
          controller.signal.aborted ||
          !mountedRef.current ||
          seq !== requestSeqRef.current
        ) {
          return;
        }

        const loaded: PublicProductDetail[] = [];
        const missing: string[] = [...invalidIds];
        let firstFailure: string | null = null;

        results.forEach((res, idx) => {
          if (res.status === 'fulfilled') {
            loaded.push(res.value);
          } else {
            const reason = res.reason;
            if (reason instanceof ApiError && reason.status === 404) {
              missing.push(validIds[idx]);
            } else if (!firstFailure) {
              firstFailure = formatCatalogError(reason);
            }
          }
        });

        setProducts(loaded);
        setUnavailableIds(missing);
        setError(firstFailure);
      } finally {
        if (mountedRef.current && seq === requestSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [favoriteIds]
  );

  useFocusEffect(
    useCallback(() => {
      void loadFavorites();
      return () => {
        abortRef.current?.abort();
      };
    }, [loadFavorites])
  );

  const cardItems = useMemo<CatalogProductCardItem[]>(
    () => products.map(toCardFromDetail),
    [products]
  );

  const handlePressProduct = (product: CatalogProductCardItem) => {
    router.push({
      pathname: '/product/[id]',
      params: { id: product.id },
    });
  };

  return (
    <SafeAreaView
      testID="wishlist-screen"
      style={[styles.safeArea, isDark && { backgroundColor: colors.background }]}
      edges={['top']}>
      <View style={styles.header}>
        <Text style={[styles.headerTitle, isDark && { color: colors.text }]}>Wishlist</Text>
        <View
          testID="wishlist-count-badge"
          style={[styles.badge, isDark && { backgroundColor: colors.backgroundSelected }]}>
          <Text style={[styles.badgeText, isDark && { color: colors.secondaryAccent }]}>
            {favoriteIds.length} {favoriteIds.length === 1 ? 'Saved' : 'Saved'}
          </Text>
        </View>
      </View>
      <TibebAccentStrip />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void loadFavorites({ isRefresh: true })}
            tintColor={isDark ? colors.accent : Palette.terracotta}
          />
        }>
        <View style={styles.innerColumn}>
          {favoriteIds.length === 0 ? (
            <View
              testID="wishlist-empty-card"
              style={[
                styles.emptyCard,
                isDark && { backgroundColor: colors.backgroundElement, borderColor: colors.border },
              ]}>
              <Ionicons name="heart-outline" size={32} color={isDark ? colors.accent : Palette.terracotta} />
              <Text style={[styles.emptyTitle, isDark && { color: colors.text }]}>No saved crafts yet</Text>
              <Text style={[styles.emptyBody, isDark && { color: colors.textSecondary }]}>
                Tap the heart icon on any craft on Home or Explore to save it to your
                wishlist.
              </Text>
              <Pressable
                testID="wishlist-browse-cta"
                onPress={() => router.navigate('/')}
                style={({ pressed }) => [
                  styles.ctaButton,
                  isDark && { backgroundColor: colors.accent },
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Browse Home screen">
                <Text style={[styles.ctaText, { color: Palette.surface }]}>Browse Home</Text>
              </Pressable>
            </View>
          ) : loading && products.length === 0 && unavailableIds.length === 0 ? (
            <View
              testID="wishlist-loading-card"
              style={[
                styles.emptyCard,
                isDark && { backgroundColor: colors.backgroundElement, borderColor: colors.border },
              ]}>
              <ActivityIndicator size="large" color={isDark ? colors.accent : Palette.terracotta} />
              <Text style={[styles.emptyTitle, isDark && { color: colors.text }]}>Loading Saved Crafts...</Text>
              <Text style={[styles.emptyBody, isDark && { color: colors.textSecondary }]}>
                Checking live product availability for your wishlist items.
              </Text>
            </View>
          ) : (
            <>
              {error ? (
                <View
                  testID="wishlist-notice-banner"
                  style={[
                    styles.noticeBanner,
                    isDark && { backgroundColor: colors.backgroundSelected, borderColor: colors.accent },
                  ]}>
                  <Text style={[styles.noticeText, isDark && { color: colors.text }]}>{error}</Text>
                  <Pressable onPress={() => void loadFavorites()}>
                    <Text style={[styles.noticeAction, isDark && { color: colors.accent }]}>Retry</Text>
                  </Pressable>
                </View>
              ) : null}

              {cardItems.length > 0 ? (
                <ProductGrid
                  title="Saved Crafts"
                  subtitle="Live product details from the catalog"
                  products={cardItems}
                  isFavorite={isFavorite}
                  onToggleFavorite={toggleFavorite}
                  onPressProduct={handlePressProduct}
                />
              ) : null}

              {unavailableIds.length > 0 ? (
                <View
                  testID="wishlist-unavailable-card"
                  style={[
                    styles.unavailableCard,
                    isDark && { backgroundColor: colors.backgroundElement, borderColor: colors.border },
                  ]}>
                  <Text style={[styles.unavailableTitle, isDark && { color: colors.text }]}>
                    Unavailable Saved Items ({unavailableIds.length})
                  </Text>
                  <Text style={[styles.unavailableBody, isDark && { color: colors.textSecondary }]}>
                    {unavailableIds.length === 1
                      ? 'One saved craft is no longer published or available in the marketplace.'
                      : `${unavailableIds.length} saved crafts are no longer published or available in the marketplace.`}
                  </Text>
                  <View style={styles.unavailableList}>
                    {unavailableIds.map((id) => (
                      <View
                        key={id}
                        testID={`wishlist-unavailable-row-${id}`}
                        style={[
                          styles.unavailableRow,
                          isDark && { backgroundColor: colors.backgroundSelected },
                        ]}>
                        <Text
                          style={[styles.unavailableId, isDark && { color: colors.textSecondary }]}
                          numberOfLines={1}>
                          Product unavailable
                        </Text>
                        <Pressable
                          testID={`wishlist-remove-${id}`}
                          onPress={() => toggleFavorite(id)}
                          style={({ pressed }) => [
                            styles.removeButton,
                            isDark && { backgroundColor: colors.backgroundElement },
                            pressed && styles.pressed,
                          ]}>
                          <Text style={[styles.removeButtonText, isDark && { color: colors.accent }]}>Remove</Text>
                        </Pressable>
                      </View>
                    ))}
                  </View>
                </View>
              ) : null}
            </>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Palette.warmIvory,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
  },
  headerTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 22,
    color: Palette.charcoal,
  },
  badge: {
    backgroundColor: Palette.forestGreenSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  badgeText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11,
    color: Palette.forestGreen,
  },
  scrollContent: {
    alignItems: 'center',
    paddingBottom: Spacing.xl,
  },
  innerColumn: {
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  emptyCard: {
    margin: Spacing.lg,
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.sm,
  },
  emptyTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 18,
    color: Palette.charcoal,
    marginTop: Spacing.xs,
  },
  emptyBody: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    lineHeight: 20,
    color: Palette.textSecondary,
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  ctaButton: {
    backgroundColor: Palette.terracotta,
    paddingHorizontal: Spacing.lg,
    paddingVertical: 10,
    borderRadius: Radius.pill,
  },
  ctaText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.surface,
  },
  noticeBanner: {
    marginHorizontal: Spacing.lg,
    marginTop: Spacing.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    backgroundColor: Palette.terracottaSoft,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.terracotta,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  noticeText: {
    flex: 1,
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
    color: Palette.terracottaDark,
  },
  noticeAction: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12.5,
    color: Palette.terracotta,
  },
  unavailableCard: {
    margin: Spacing.lg,
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.lg,
    gap: Spacing.sm,
  },
  unavailableTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 16,
    color: Palette.charcoal,
  },
  unavailableBody: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 19,
    color: Palette.textSecondary,
  },
  unavailableList: {
    gap: Spacing.xs,
    marginTop: Spacing.xs,
  },
  unavailableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Palette.warmIvory,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    gap: Spacing.sm,
  },
  unavailableId: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    color: Palette.textSecondary,
  },
  removeButton: {
    backgroundColor: Palette.terracottaSoft,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.pill,
  },
  removeButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12,
    color: Palette.terracotta,
  },
  pressed: {
    opacity: 0.85,
  },
});
