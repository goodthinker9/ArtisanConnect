import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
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
import { SafeImage } from '@/components/home/SafeImage';
import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';
import { AnimatedEntrance } from '@/components/ui/AnimatedEntrance';
import { SkeletonBlock } from '@/components/ui/SkeletonBlock';
import {
  CardShadow,
  FontFamilies,
  MaxContentWidth,
  Palette,
  Radius,
  Spacing,
} from '@/constants/theme';
import { useFavorites } from '@/context/FavoritesContext';
import { useThemeColors } from '@/context/ThemeContext';
import {
  ApiError,
  formatCatalogError,
  isValidUuid,
  listPublicProducts,
  toProductCardItem,
} from '@/services/productsApi';
import {
  formatPublicArtisansError,
  getPublicArtisan,
} from '@/services/publicArtisansApi';
import { PublicArtisanDetail } from '@/types/artisan';
import { PublicProductSummary } from '@/types/product';

const PRODUCTS_PAGE_SIZE = 12;

function pickParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

function mergeUniqueProducts(
  existing: PublicProductSummary[],
  incoming: PublicProductSummary[]
): PublicProductSummary[] {
  const seen = new Set(existing.map((p) => p.id));
  const merged = [...existing];
  for (const item of incoming) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

export default function ArtisanStorefrontScreen() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const artisanId = pickParam(params.id).trim();
  const isValidId = isValidUuid(artisanId);

  const colors = useThemeColors();
  const errorColor = (colors as { error?: string }).error ?? Palette.error;
  const { isFavorite, toggleFavorite } = useFavorites();

  const [artisan, setArtisan] = useState<PublicArtisanDetail | null>(null);
  const [products, setProducts] = useState<PublicProductSummary[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const activeArtisanIdRef = useRef(artisanId);
  activeArtisanIdRef.current = artisanId;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const loadStorefront = useCallback(
    async (targetId: string, options?: { isRefresh?: boolean }) => {
      if (!isValidUuid(targetId)) {
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const seq = ++requestSeqRef.current;

      setError(null);
      setNotFound(false);
      setLoadMoreError(null);
      if (options?.isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        const [artisanData, productsData] = await Promise.all([
          getPublicArtisan(targetId, controller.signal),
          listPublicProducts(
            {
              artisan_profile_id: targetId,
              page: 1,
              limit: PRODUCTS_PAGE_SIZE,
              sort: 'newest',
            },
            controller.signal
          ),
        ]);

        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          requestSeqRef.current !== seq ||
          activeArtisanIdRef.current !== targetId
        ) {
          return;
        }

        setArtisan(artisanData);
        setProducts(productsData.products);
        setPage(productsData.pagination.page);
        setTotalPages(productsData.pagination.total_pages);
        setError(null);
        setNotFound(false);
      } catch (err) {
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          requestSeqRef.current !== seq ||
          activeArtisanIdRef.current !== targetId
        ) {
          return;
        }
        if (err instanceof ApiError && err.status === 404) {
          setNotFound(true);
          setArtisan(null);
          setProducts([]);
          setError(formatPublicArtisansError(err));
        } else {
          setError(formatPublicArtisansError(err));
        }
      } finally {
        if (
          mountedRef.current &&
          requestSeqRef.current === seq &&
          activeArtisanIdRef.current === targetId
        ) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    abortRef.current?.abort();
    requestSeqRef.current += 1;

    setArtisan(null);
    setProducts([]);
    setPage(1);
    setTotalPages(0);
    setError(null);
    setNotFound(false);
    setLoadMoreError(null);
    setLoadingMore(false);
    setRefreshing(false);
    setLoading(false);

    if (!isValidId) {
      return;
    }

    void loadStorefront(artisanId);
  }, [artisanId, isValidId, loadStorefront]);

  const handleLoadMore = async () => {
    if (loading || loadingMore || refreshing || page >= totalPages || !isValidId) {
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++requestSeqRef.current;
    const nextPage = page + 1;

    setLoadingMore(true);
    setLoadMoreError(null);

    try {
      const result = await listPublicProducts(
        {
          artisan_profile_id: artisanId,
          page: nextPage,
          limit: PRODUCTS_PAGE_SIZE,
          sort: 'newest',
        },
        controller.signal
      );

      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        requestSeqRef.current !== seq ||
        activeArtisanIdRef.current !== artisanId
      ) {
        return;
      }

      setProducts((prev) => mergeUniqueProducts(prev, result.products));
      setPage(result.pagination.page);
      setTotalPages(result.pagination.total_pages);
    } catch (err) {
      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        requestSeqRef.current !== seq ||
        activeArtisanIdRef.current !== artisanId
      ) {
        return;
      }
      setLoadMoreError(formatCatalogError(err));
    } finally {
      if (
        mountedRef.current &&
        requestSeqRef.current === seq &&
        activeArtisanIdRef.current === artisanId
      ) {
        setLoadingMore(false);
      }
    }
  };

  const productCards = useMemo<CatalogProductCardItem[]>(
    () => products.map(toProductCardItem),
    [products]
  );

  const handleGoBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  };

  const handlePressProduct = (product: CatalogProductCardItem) => {
    router.push({
      pathname: '/product/[id]',
      params: { id: product.id },
    });
  };

  const hasMore = page < totalPages;
  const heroImage =
    artisan?.profile_image_url ?? artisan?.representative_product_image_url ?? '';

  return (
    <SafeAreaView
      testID="artisan-storefront-screen"
      style={[styles.safeArea, { backgroundColor: colors.background }]}
      edges={['top', 'bottom']}>
      <View style={[styles.header, { backgroundColor: colors.background }]}>
        <Pressable
          onPress={handleGoBack}
          style={({ pressed }) => [
            styles.backButton,
            { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            pressed && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={21} color={colors.text} />
        </Pressable>

        <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
          {artisan?.business_name ?? 'Artisan Workshop'}
        </Text>

        <View style={styles.headerSpacer} />
      </View>
      <TibebAccentStrip />

      {!isValidId ? (
        <View style={styles.centerWrapper}>
          <View
            testID="artisan-storefront-invalid"
            style={[
              styles.stateCard,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            ]}>
            <Ionicons name="alert-circle-outline" size={34} color={colors.accent} />
            <Text style={[styles.stateTitle, { color: colors.text }]}>
              Invalid Storefront Link
            </Text>
            <Text style={[styles.stateText, { color: colors.textSecondary }]}>
              The requested artisan workshop identifier is not valid.
            </Text>
            <Pressable
              onPress={() => router.replace('/')}
              style={({ pressed }) => [
                styles.primaryButton,
                { backgroundColor: colors.accent },
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Return to Home">
              <Text style={styles.primaryButtonText}>Back to Home</Text>
            </Pressable>
          </View>
        </View>
      ) : loading && !artisan ? (
        <ScrollView style={styles.flex} contentContainerStyle={styles.scrollContent}>
          <View testID="artisan-storefront-loading" style={styles.innerColumn}>
            <View
              style={[
                styles.profileCard,
                {
                  backgroundColor: colors.backgroundElement,
                  borderColor: colors.border,
                },
              ]}>
              <View style={styles.profileHeaderRow}>
                <SkeletonBlock width={82} height={82} borderRadius={Radius.lg} />
                <View style={[styles.profileMeta, { gap: 8 }]}>
                  <SkeletonBlock width="70%" height={20} />
                  <SkeletonBlock width="45%" height={14} />
                  <SkeletonBlock width="55%" height={12} />
                </View>
              </View>
              <View style={styles.badgeRow}>
                <SkeletonBlock width={110} height={24} borderRadius={Radius.pill} />
                <SkeletonBlock width={118} height={24} borderRadius={Radius.pill} />
                <SkeletonBlock width={72} height={24} borderRadius={Radius.pill} />
              </View>
              <SkeletonBlock width="100%" height={14} />
              <SkeletonBlock width="80%" height={14} />
            </View>
            <View style={{ flexDirection: 'row', gap: Spacing.md, paddingHorizontal: Spacing.lg }}>
              <SkeletonBlock width="48%" height={210} borderRadius={Radius.lg} />
              <SkeletonBlock width="48%" height={210} borderRadius={Radius.lg} />
            </View>
          </View>
        </ScrollView>
      ) : notFound ? (
        <View style={styles.centerWrapper}>
          <View
            testID="artisan-storefront-not-found"
            style={[
              styles.stateCard,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            ]}>
            <Ionicons name="storefront-outline" size={34} color={colors.textSecondary} />
            <Text style={[styles.stateTitle, { color: colors.text }]}>
              Workshop Not Found
            </Text>
            <Text style={[styles.stateText, { color: colors.textSecondary }]}>
              This artisan storefront does not exist or is no longer publicly available.
            </Text>
            <Pressable
              onPress={() => router.replace('/')}
              style={({ pressed }) => [
                styles.primaryButton,
                { backgroundColor: colors.accent },
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Explore Marketplace">
              <Text style={styles.primaryButtonText}>Explore Marketplace</Text>
            </Pressable>
          </View>
        </View>
      ) : error && !artisan ? (
        <View style={styles.centerWrapper}>
          <View
            testID="artisan-storefront-error"
            style={[
              styles.stateCard,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            ]}>
            <Ionicons name="cloud-offline-outline" size={34} color={errorColor} />
            <Text style={[styles.stateTitle, { color: colors.text }]}>
              Could Not Load Workshop
            </Text>
            <Text style={[styles.stateText, { color: colors.textSecondary }]}>{error}</Text>
            <Pressable
              testID="artisan-storefront-retry"
              onPress={() => void loadStorefront(artisanId)}
              style={({ pressed }) => [
                styles.primaryButton,
                { backgroundColor: colors.secondaryAccent },
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Retry loading workshop">
              <Text style={styles.primaryButtonText}>Retry</Text>
            </Pressable>
          </View>
        </View>
      ) : artisan ? (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadStorefront(artisanId, { isRefresh: true })}
              tintColor={colors.accent}
            />
          }
          showsVerticalScrollIndicator={false}>
          <View style={styles.innerColumn}>
            {error ? (
              <View
                style={[
                  styles.inlineBanner,
                  {
                    backgroundColor: colors.backgroundSelected,
                    borderColor: errorColor,
                  },
                ]}>
                <Ionicons name="alert-circle-outline" size={18} color={errorColor} />
                <Text style={[styles.inlineBannerText, { color: errorColor }]}>
                  {error}
                </Text>
              </View>
            ) : null}

            <AnimatedEntrance index={0}>
            <View
              testID="artisan-profile-card"
              style={[
                styles.profileCard,
                {
                  backgroundColor: colors.backgroundElement,
                  borderColor: colors.border,
                },
              ]}>
              <View style={styles.profileHeaderRow}>
                <SafeImage
                  source={heroImage}
                  alt={artisan.business_name}
                  style={[
                    styles.avatar,
                    {
                      backgroundColor: colors.backgroundSelected,
                      borderColor: colors.border,
                    },
                  ]}
                  fallbackLabel={artisan.business_name}
                />

                <View style={styles.profileMeta}>
                  <Text style={[styles.businessName, { color: colors.text }]}>
                    {artisan.business_name}
                  </Text>
                  <Text style={[styles.specialty, { color: colors.accent }]}>
                    {artisan.craft_specialty}
                  </Text>
                  <View style={styles.locationRow}>
                    <Ionicons
                      name="location-outline"
                      size={14}
                      color={colors.textSecondary}
                    />
                    <Text
                      style={[styles.locationText, { color: colors.textSecondary }]}
                      numberOfLines={1}>
                      {artisan.city}, {artisan.region}
                    </Text>
                  </View>
                </View>
              </View>

              <View style={styles.badgeRow}>
                <View
                  style={[
                    styles.pill,
                    { backgroundColor: colors.backgroundSelected },
                  ]}>
                  <Ionicons
                    name="shield-checkmark"
                    size={13}
                    color={colors.secondaryAccent}
                  />
                  <Text style={[styles.pillText, { color: colors.secondaryAccent }]}>
                    Verified Artisan
                  </Text>
                </View>

                <View
                  testID="artisan-availability-badge"
                  style={[
                    styles.pill,
                    { backgroundColor: colors.backgroundSelected },
                  ]}>
                  <Ionicons
                    name={
                      artisan.is_accepting_orders
                        ? 'checkmark-circle-outline'
                        : 'pause-circle-outline'
                    }
                    size={13}
                    color={
                      artisan.is_accepting_orders
                        ? colors.secondaryAccent
                        : colors.accent
                    }
                  />
                  <Text
                    style={[
                      styles.pillText,
                      {
                        color: artisan.is_accepting_orders
                          ? colors.secondaryAccent
                          : colors.accent,
                      },
                    ]}>
                    {artisan.is_accepting_orders
                      ? 'Accepting Orders'
                      : 'Paused Orders'}
                  </Text>
                </View>

                <View
                  style={[
                    styles.pill,
                    { backgroundColor: colors.backgroundSelected },
                  ]}>
                  <Ionicons
                    name="grid-outline"
                    size={13}
                    color={colors.textSecondary}
                  />
                  <Text style={[styles.pillText, { color: colors.textSecondary }]}>
                    {artisan.published_product_count}{' '}
                    {artisan.published_product_count === 1 ? 'Craft' : 'Crafts'}
                  </Text>
                </View>
              </View>

              {artisan.bio ? (
                <Text style={[styles.bio, { color: colors.textSecondary }]}>
                  {artisan.bio}
                </Text>
              ) : null}
            </View>
            </AnimatedEntrance>

            {!artisan.is_accepting_orders ? (
              <View
                testID="artisan-paused-banner"
                style={[
                  styles.inlineBanner,
                  {
                    backgroundColor: colors.backgroundSelected,
                    borderColor: colors.accent,
                  },
                ]}>
                <Ionicons name="pause-circle-outline" size={18} color={colors.accent} />
                <Text style={[styles.inlineBannerText, { color: colors.accent }]}>
                  This workshop is currently paused and not accepting new orders.
                </Text>
              </View>
            ) : null}

            {productCards.length > 0 ? (
              <>
                <ProductGrid
                  title="Workshop Crafts"
                  subtitle={`Handcrafted by ${artisan.business_name}`}
                  products={productCards}
                  isFavorite={isFavorite}
                  onToggleFavorite={toggleFavorite}
                  onPressProduct={handlePressProduct}
                />

                {loadMoreError ? (
                  <Text style={[styles.loadMoreError, { color: errorColor }]}>
                    {loadMoreError}
                  </Text>
                ) : null}

                {hasMore ? (
                  <View style={styles.loadMoreWrap}>
                    <Pressable
                      testID="artisan-storefront-load-more"
                      onPress={() => void handleLoadMore()}
                      disabled={loadingMore}
                      style={({ pressed }) => [
                        styles.loadMoreButton,
                        {
                          borderColor: colors.secondaryAccent,
                          backgroundColor: colors.backgroundElement,
                        },
                        loadingMore && styles.disabled,
                        pressed && !loadingMore && styles.pressed,
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Load more crafts">
                      {loadingMore ? (
                        <ActivityIndicator
                          size="small"
                          color={colors.secondaryAccent}
                        />
                      ) : (
                        <Text
                          style={[
                            styles.loadMoreText,
                            { color: colors.secondaryAccent },
                          ]}>
                          Load More Crafts
                        </Text>
                      )}
                    </Pressable>
                  </View>
                ) : null}
              </>
            ) : (
              <View
                testID="artisan-storefront-empty"
                style={[
                  styles.stateCard,
                  styles.emptyCatalogCard,
                  {
                    backgroundColor: colors.backgroundElement,
                    borderColor: colors.border,
                  },
                ]}>
                <Ionicons
                  name="cube-outline"
                  size={30}
                  color={colors.textSecondary}
                />
                <Text style={[styles.stateTitle, { color: colors.text }]}>
                  No Published Crafts Yet
                </Text>
                <Text style={[styles.stateText, { color: colors.textSecondary }]}>
                  This artisan has not published any available crafts yet. Check back
                  soon.
                </Text>
              </View>
            )}
          </View>
        </ScrollView>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    gap: Spacing.sm,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    flex: 1,
    fontFamily: FontFamilies.headingBold,
    fontSize: 19,
    textAlign: 'center',
  },
  headerSpacer: {
    width: 40,
  },
  centerWrapper: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  scrollContent: {
    alignItems: 'center',
    paddingBottom: Spacing.xl,
  },
  innerColumn: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: Spacing.md,
    paddingTop: Spacing.md,
  },
  profileCard: {
    marginHorizontal: Spacing.lg,
    borderRadius: Radius.xl,
    borderWidth: 1,
    padding: Spacing.lg,
    gap: Spacing.md,
    ...CardShadow,
  },
  profileHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  avatar: {
    width: 82,
    height: 82,
    borderRadius: Radius.lg,
    borderWidth: 1,
  },
  profileMeta: {
    flex: 1,
    gap: 4,
  },
  businessName: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 20,
    lineHeight: 25,
  },
  specialty: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  locationText: {
    flex: 1,
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
  },
  pillText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11.5,
  },
  bio: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    lineHeight: 20,
  },
  inlineBanner: {
    marginHorizontal: Spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: Spacing.md,
  },
  inlineBannerText: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    lineHeight: 18,
  },
  stateCard: {
    width: '100%',
    maxWidth: Math.min(MaxContentWidth, 460),
    borderRadius: Radius.xl,
    borderWidth: 1,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.sm,
    ...CardShadow,
  },
  emptyCatalogCard: {
    alignSelf: 'center',
    width: undefined,
    maxWidth: undefined,
    marginHorizontal: Spacing.lg,
  },
  stateTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 18,
    textAlign: 'center',
  },
  stateText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: 'center',
  },
  primaryButton: {
    marginTop: Spacing.xs,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.xl,
    paddingVertical: 11,
    alignItems: 'center',
  },
  primaryButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.surface,
  },
  loadMoreWrap: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.xs,
  },
  loadMoreButton: {
    minHeight: 44,
    borderRadius: Radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadMoreText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
  },
  loadMoreError: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    textAlign: 'center',
    paddingHorizontal: Spacing.lg,
  },
  pressed: {
    opacity: 0.82,
  },
  disabled: {
    opacity: 0.55,
  },
});
