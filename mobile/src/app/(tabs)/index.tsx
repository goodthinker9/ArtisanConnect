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

import { CatalogArtisanCardItem } from '@/components/home/ArtisanCard';
import { ArtisanSection } from '@/components/home/ArtisanSection';
import {
  CatalogCategoryItem,
  CategoryList,
  resolveCategoryIcon,
} from '@/components/home/CategoryList';
import { HomeHeader } from '@/components/home/HomeHeader';
import { CatalogProductCardItem } from '@/components/home/ProductCard';
import { ProductGrid } from '@/components/home/ProductGrid';
import { PromotionalBanner } from '@/components/home/PromotionalBanner';
import { SearchBar } from '@/components/home/SearchBar';
import { AnimatedEntrance } from '@/components/ui/AnimatedEntrance';
import { CategoryListSkeleton, ProductGridSkeleton } from '@/components/ui/LoadingSkeletons';
import { FontFamilies, MaxContentWidth, Palette, Radius, Spacing } from '@/constants/theme';
import { useCart } from '@/context/CartContext';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';
import { AppearancePreference } from '@/lib/themeStorage';
import { useFavorites } from '@/context/FavoritesContext';
import { useNotifications } from '@/context/NotificationsContext';
import { listPublicCategories } from '@/services/categoriesApi';
import {
  formatCatalogError,
  listPublicProducts,
  toProductCardItem,
} from '@/services/productsApi';
import { Pagination, ProductCategory, PublicProductSummary } from '@/types/product';
import { PublicArtisanSummary } from '@/types/artisan';
import { formatPublicArtisansError, listPublicArtisans } from '@/services/publicArtisansApi';
import { filterApprovedHomeCategories } from '@/utils/homeCategories';

const SEARCH_DEBOUNCE_MS = 350;
const APPEARANCE_FEEDBACK_DURATION_MS = 1800;
const HOME_PRODUCTS_LIMIT = 12;
const HOME_ARTISANS_PAGE_SIZE = 50;
const HOME_ARTISANS_DISPLAY_LIMIT = 50;
const HOME_ARTISANS_IMAGE_TARGET = 4;
const HOME_ARTISANS_MAX_PAGES = 10;
const SCROLL_THRESHOLD_PX = 120;


function hasArtisanImage(artisan: PublicArtisanSummary): boolean {
  return Boolean(
    artisan.profile_image_url?.trim() ||
      artisan.representative_product_image_url?.trim()
  );
}

export default function HomeScreen() {
  const { isFavorite, toggleFavorite } = useFavorites();
  const { totalQuantity } = useCart();
  const { unreadCount } = useNotifications();
  const { preference, setPreference } = useThemeContext();
  const colors = useThemeColors();

  const [searchInput, setSearchInput] = useState('');
  const [committedSearch, setCommittedSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);

  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [loadingCategories, setLoadingCategories] = useState(true);
  const [categoriesError, setCategoriesError] = useState<string | null>(null);

  const [products, setProducts] = useState<PublicProductSummary[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);

  const [artisans, setArtisans] = useState<PublicArtisanSummary[]>([]);
  const [loadingArtisans, setLoadingArtisans] = useState(true);
  const [artisansError, setArtisansError] = useState<string | null>(null);
  const [appearanceFeedback, setAppearanceFeedback] = useState<AppearancePreference | null>(null);

  const mountedRef = useRef(true);
  const isCyclingAppearanceRef = useRef(false);
  const appearanceFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firstFocusSkippedRef = useRef(false);
  const hasLoadedProductsRef = useRef(false);
  const categoriesSeqRef = useRef(0);
  const productsSeqRef = useRef(0);
  const loadMoreSeqRef = useRef(0);
  const listEpochRef = useRef(0);
  const categoriesAbortRef = useRef<AbortController | null>(null);
  const productsAbortRef = useRef<AbortController | null>(null);
  const loadMoreAbortRef = useRef<AbortController | null>(null);
  const artisansAbortRef = useRef<AbortController | null>(null);
  const artisansSeqRef = useRef(0);
  const refreshingRef = useRef(false);
  const loadingMoreRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      categoriesAbortRef.current?.abort();
      productsAbortRef.current?.abort();
      loadMoreAbortRef.current?.abort();
      artisansAbortRef.current?.abort();
      if (appearanceFeedbackTimerRef.current) {
        clearTimeout(appearanceFeedbackTimerRef.current);
        appearanceFeedbackTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const trimmed = searchInput.trim().slice(0, 100);
    if (trimmed === committedSearch) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setCommittedSearch(trimmed);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [committedSearch, searchInput]);

  const loadCategories = useCallback(async () => {
    categoriesAbortRef.current?.abort();
    const controller = new AbortController();
    categoriesAbortRef.current = controller;
    const seq = ++categoriesSeqRef.current;

    setCategoriesError(null);
    setLoadingCategories(true);

    try {
      const result = await listPublicCategories(1, 50, controller.signal);
      if (!mountedRef.current || seq !== categoriesSeqRef.current) {
        return;
      }
      setCategories(result.categories);
    } catch (err) {
      if (
        controller.signal.aborted ||
        !mountedRef.current ||
        seq !== categoriesSeqRef.current
      ) {
        return;
      }
      setCategoriesError(formatCatalogError(err));
    } finally {
      if (mountedRef.current && seq === categoriesSeqRef.current) {
        setLoadingCategories(false);
      }
    }
  }, []);

  const loadProducts = useCallback(
    async (options?: { isRefresh?: boolean }) => {
      productsAbortRef.current?.abort();
      loadMoreAbortRef.current?.abort();
      const controller = new AbortController();
      productsAbortRef.current = controller;

      const epoch = ++listEpochRef.current;
      const seq = ++productsSeqRef.current;

      setLoadingMore(false);
      loadingMoreRef.current = false;
      setLoadMoreError(null);
      setProductsError(null);
      if (options?.isRefresh) {
        setRefreshing(true);
        refreshingRef.current = true;
      } else {
        setLoadingProducts(true);
        setRefreshing(false);
        refreshingRef.current = false;
      }

      try {
        const result = await listPublicProducts(
          {
            page: 1,
            limit: HOME_PRODUCTS_LIMIT,
            category_id: selectedCategoryId ?? undefined,
            search: committedSearch || undefined,
            sort: 'newest_images_first',
          },
          controller.signal
        );

        if (
          !mountedRef.current ||
          seq !== productsSeqRef.current ||
          epoch !== listEpochRef.current
        ) {
          return;
        }

        setProducts(result.products);
        hasLoadedProductsRef.current = true;
        setPagination(result.pagination);
      } catch (err) {
        if (
          controller.signal.aborted ||
          !mountedRef.current ||
          seq !== productsSeqRef.current ||
          epoch !== listEpochRef.current
        ) {
          return;
        }
        setProductsError(formatCatalogError(err));
      } finally {
        if (
          mountedRef.current &&
          seq === productsSeqRef.current &&
          epoch === listEpochRef.current
        ) {
          setLoadingProducts(false);
          setRefreshing(false);
          refreshingRef.current = false;
          loadingMoreRef.current = false;
        }
      }
    },
    [committedSearch, selectedCategoryId]
  );

  const loadProductsRef = useRef(loadProducts);
  useEffect(() => {
    loadProductsRef.current = loadProducts;
  }, [loadProducts]);

  const loadArtisans = useCallback(async (options?: { isRefresh?: boolean }) => {
    artisansAbortRef.current?.abort();
    const controller = new AbortController();
    artisansAbortRef.current = controller;
    const seq = ++artisansSeqRef.current;

    if (!options?.isRefresh) {
      setLoadingArtisans(true);
    }
    setArtisansError(null);

    const collected: PublicArtisanSummary[] = [];
    const seenArtisanIds = new Set<string>();
    let imageBearingCount = 0;

    const hasImage = (artisan: PublicArtisanSummary): boolean =>
      hasArtisanImage(artisan);

    const buildDisplayList = (): PublicArtisanSummary[] => {
      const withImages = collected.filter(hasImage);
      const withoutImages = collected.filter((artisan) => !hasImage(artisan));
      return [...withImages, ...withoutImages].slice(
        0,
        HOME_ARTISANS_DISPLAY_LIMIT
      );
    };

    try {
      let page = 1;
      let totalPages = 1;

      while (
        page <= totalPages &&
        imageBearingCount < HOME_ARTISANS_IMAGE_TARGET &&
        page <= HOME_ARTISANS_MAX_PAGES
      ) {
        const result = await listPublicArtisans(
          page,
          HOME_ARTISANS_PAGE_SIZE,
          controller.signal
        );

        if (!mountedRef.current || seq !== artisansSeqRef.current) {
          return;
        }

        totalPages = result.pagination.total_pages;

        for (const artisan of result.artisans) {
          if (seenArtisanIds.has(artisan.id)) {
            continue;
          }
          seenArtisanIds.add(artisan.id);
          collected.push(artisan);
          if (hasImage(artisan)) {
            imageBearingCount += 1;
          }
        }

        page += 1;
      }

      if (!mountedRef.current || seq !== artisansSeqRef.current) {
        return;
      }

      setArtisans(buildDisplayList());
    } catch (err) {
      if (
        controller.signal.aborted ||
        !mountedRef.current ||
        seq !== artisansSeqRef.current
      ) {
        return;
      }
      setArtisansError(formatPublicArtisansError(err));
      if (collected.length > 0) {
        setArtisans(buildDisplayList());
      }
    } finally {
      if (mountedRef.current && seq === artisansSeqRef.current) {
        setLoadingArtisans(false);
      }
    }
  }, []);

  const handleLoadMore = useCallback(async () => {
    if (
      refreshingRef.current ||
      loadingMoreRef.current ||
      loadingProducts ||
      refreshing ||
      loadingMore ||
      !pagination ||
      pagination.page >= pagination.total_pages
    ) {
      return;
    }

    loadMoreAbortRef.current?.abort();
    const controller = new AbortController();
    loadMoreAbortRef.current = controller;

    loadingMoreRef.current = true;
    const epoch = listEpochRef.current;
    const seq = ++loadMoreSeqRef.current;
    const nextPage = pagination.page + 1;

    setLoadingMore(true);
    setLoadMoreError(null);

    try {
      const result = await listPublicProducts(
        {
          page: nextPage,
          limit: HOME_PRODUCTS_LIMIT,
          category_id: selectedCategoryId ?? undefined,
          search: committedSearch || undefined,
          sort: 'newest_images_first',
        },
        controller.signal
      );

      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        epoch !== listEpochRef.current ||
        seq !== loadMoreSeqRef.current
      ) {
        return;
      }

      setProducts((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        const additions = result.products.filter((p) => !seen.has(p.id));
        return [...prev, ...additions];
      });
      setPagination(result.pagination);
    } catch (err) {
      if (
        controller.signal.aborted ||
        !mountedRef.current ||
        epoch !== listEpochRef.current ||
        seq !== loadMoreSeqRef.current
      ) {
        return;
      }
      setLoadMoreError(formatCatalogError(err));
    } finally {
      if (
        mountedRef.current &&
        epoch === listEpochRef.current &&
        seq === loadMoreSeqRef.current
      ) {
        setLoadingMore(false);
        loadingMoreRef.current = false;
      }
    }
  }, [committedSearch, loadingMore, loadingProducts, pagination, refreshing, selectedCategoryId]);

  const handleScroll = useCallback(
    (event: any) => {
      if (refreshingRef.current || loadingMoreRef.current) {
        return;
      }
      const ne = event?.nativeEvent;
      if (!ne) return;
      const { contentOffset, contentSize, layoutMeasurement } = ne;
      if (!contentOffset || !contentSize || !layoutMeasurement) return;
      const distanceFromEnd =
        contentSize.height - (contentOffset.y + layoutMeasurement.height);
      if (distanceFromEnd <= SCROLL_THRESHOLD_PX) {
        void handleLoadMore();
      }
    },
    [handleLoadMore]
  );

  const canLoadMore = Boolean(pagination && pagination.page < pagination.total_pages);

  useEffect(() => {
    void loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  useFocusEffect(
    useCallback(() => {
      if (!firstFocusSkippedRef.current) {
        firstFocusSkippedRef.current = true;
        return;
      }
      if (!hasLoadedProductsRef.current) {
        return;
      }
      void loadProductsRef.current();
    }, [])
  );

  useEffect(() => {
    void loadArtisans();
  }, [loadArtisans]);

  const approvedCategories = useMemo(
    () => filterApprovedHomeCategories(categories),
    [categories]
  );

  const categoryItems = useMemo<CatalogCategoryItem[]>(
    () =>
      approvedCategories.map((cat) => ({
        id: cat.id,
        label: cat.name,
        icon: resolveCategoryIcon(cat.icon_name),
      })),
    [approvedCategories]
  );

  const activeCategoryLabel = useMemo(() => {
    if (!selectedCategoryId) return undefined;
    return approvedCategories.find((cat) => cat.id === selectedCategoryId)?.name;
  }, [approvedCategories, selectedCategoryId]);

  const cardItems = useMemo<CatalogProductCardItem[]>(
    () => products.map(toProductCardItem),
    [products]
  );

  const hasActiveFilters = Boolean(selectedCategoryId || committedSearch);

  const featuredItems = useMemo(() => {
    if (hasActiveFilters || cardItems.length <= 4) {
      return cardItems;
    }
    return cardItems.slice(0, 4);
  }, [cardItems, hasActiveFilters]);

  const recentlyAddedItems = useMemo(() => {
    if (hasActiveFilters || cardItems.length <= 4) {
      return [];
    }
    return cardItems.slice(4);
  }, [cardItems, hasActiveFilters]);

  const artisanItems = useMemo<CatalogArtisanCardItem[]>(() => {
    const seen = new Set<string>();
    const withImages: CatalogArtisanCardItem[] = [];
    const withoutImages: CatalogArtisanCardItem[] = [];
    for (const artisan of artisans) {
      if (seen.has(artisan.id)) continue;
      seen.add(artisan.id);
      const item: CatalogArtisanCardItem = {
        id: artisan.id,
        name: artisan.business_name,
        specialty: artisan.craft_specialty,
        location: `${artisan.city}, ${artisan.region}`,
        portrait:
          artisan.profile_image_url?.trim()
            ? artisan.profile_image_url
            : artisan.representative_product_image_url?.trim()
              ? artisan.representative_product_image_url
              : null,
        portraitAlt: `${artisan.business_name} workshop`,
      };
      if (hasArtisanImage(artisan)) {
        withImages.push(item);
      } else {
        withoutImages.push(item);
      }
    }
    return [...withImages, ...withoutImages];
  }, [artisans]);

  const handleSelectCategory = (categoryId: string) => {
    setSelectedCategoryId((prev) => (prev === categoryId ? null : categoryId));
  };

  const handleResetFilters = () => {
    setSearchInput('');
    setCommittedSearch('');
    setSelectedCategoryId(null);
  };

  const handleRefresh = () => {
    refreshingRef.current = true;
    loadingMoreRef.current = false;
    loadMoreAbortRef.current?.abort();
    void loadCategories();
    void loadProducts({ isRefresh: true });
    void loadArtisans({ isRefresh: true });
  };

  const handlePressProduct = (product: CatalogProductCardItem) => {
    router.push({
      pathname: '/product/[id]',
      params: { id: product.id },
    });
  };

  const handlePressArtisan = (artisan: CatalogArtisanCardItem) => {
    router.push({
      pathname: '/artisan-shop/[id]',
      params: { id: artisan.id },
    });
  };

  const handlePressCart = () => {
    router.push('/cart');
  };

  const handlePressNotifications = () => {
    router.push('/notifications');
  };

  const handleCycleAppearance = async () => {
    if (isCyclingAppearanceRef.current) {
      return;
    }
    isCyclingAppearanceRef.current = true;
    const nextPreference: AppearancePreference =
      preference === 'light' ? 'dark' : preference === 'dark' ? 'system' : 'light';
    try {
      await setPreference(nextPreference);
      if (!mountedRef.current) {
        return;
      }
      setAppearanceFeedback(nextPreference);
      if (appearanceFeedbackTimerRef.current) {
        clearTimeout(appearanceFeedbackTimerRef.current);
      }
      appearanceFeedbackTimerRef.current = setTimeout(() => {
        if (mountedRef.current) {
          setAppearanceFeedback(null);
        }
        appearanceFeedbackTimerRef.current = null;
      }, APPEARANCE_FEEDBACK_DURATION_MS);
    } catch {
      // Ignore storage errors to avoid crashing the Home screen.
    } finally {
      isCyclingAppearanceRef.current = false;
    }
  };

  return (
    <SafeAreaView
      testID="home-screen"
      style={[styles.safeArea, { backgroundColor: colors.background }]}
      edges={['top']}>
      {process.env.NODE_ENV !== 'production' ? (
        <Pressable
          testID="home-refresh-trigger"
          onPress={handleRefresh}
          style={{ width: 0, height: 0, opacity: 0 }}
        />
      ) : null}
      <ScrollView
        testID="home-scroll"
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        onScroll={handleScroll}
        refreshControl={
          <RefreshControl
            testID="home-refresh"
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={colors.accent}
          />
        }>
        <View style={styles.innerColumn}>
          <HomeHeader
            cartCount={totalQuantity}
            unreadCount={unreadCount}
            onPressCart={handlePressCart}
            onPressNotifications={handlePressNotifications}
            appearancePreference={preference}
            onCycleAppearance={() => void handleCycleAppearance()}
          />

          {appearanceFeedback ? (
            <View
              testID="appearance-feedback-banner"
              accessibilityRole="text"
              accessibilityLiveRegion="polite"
              style={[
                styles.appearanceFeedbackBanner,
                {
                  backgroundColor: colors.backgroundElement,
                  borderColor: colors.border,
                },
              ]}>
              <Ionicons
                name={
                  appearanceFeedback === 'light'
                    ? 'sunny-outline'
                    : appearanceFeedback === 'dark'
                      ? 'moon-outline'
                      : 'desktop-outline'
                }
                size={15}
                color={colors.accent}
              />
              <Text style={[styles.appearanceFeedbackText, { color: colors.text }]}>
                Appearance: {appearanceFeedback.charAt(0).toUpperCase() + appearanceFeedback.slice(1)}
              </Text>
            </View>
          ) : null}

          <SearchBar
            value={searchInput}
            onChangeText={setSearchInput}
            onClear={() => setCommittedSearch('')}
          />

          {categoriesError && categories.length === 0 ? (
            <View style={[styles.inlineNotice, { backgroundColor: colors.backgroundSelected, borderColor: colors.border }]}>
              <Text style={[styles.inlineNoticeText, { color: colors.textSecondary }]}>{categoriesError}</Text>
              <Pressable onPress={() => void loadCategories()}>
                <Text style={[styles.inlineRetryText, { color: colors.accent }]}>Retry Categories</Text>
              </Pressable>
            </View>
          ) : loadingCategories && categories.length === 0 ? (
            <CategoryListSkeleton testID="home-categories-skeleton" />
          ) : (
            <CategoryList
              categories={categoryItems}
              selectedCategoryId={selectedCategoryId}
              onSelectCategory={handleSelectCategory}
            />
          )}

          <AnimatedEntrance index={0} distance={8}>
            <PromotionalBanner onPressExplore={() => router.navigate('/explore')} />
          </AnimatedEntrance>

          {loadingProducts && products.length === 0 ? (
            <ProductGridSkeleton
              title="Loading Ethiopian Crafts..."
              count={4}
              testID="home-products-skeleton"
            />
          ) : productsError && products.length === 0 ? (
            <View style={[styles.stateCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
              <Ionicons name="cloud-offline-outline" size={32} color={colors.accent} />
              <Text style={[styles.stateTitle, { color: colors.text }]}>Could Not Load Catalog</Text>
              <Text style={[styles.stateText, { color: colors.textSecondary }]}>{productsError}</Text>
              <Pressable
                onPress={() => void loadProducts()}
                style={({ pressed }) => [
                  styles.retryButton,
                  { backgroundColor: colors.accent },
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Retry loading products">
                <Text style={[styles.retryButtonText, { color: colors.background }]}>Retry</Text>
              </Pressable>
            </View>
          ) : (
            <>
              {productsError ? (
                <View style={[styles.inlineNotice, { backgroundColor: colors.backgroundSelected, borderColor: colors.border }]}>
                  <Text style={[styles.inlineNoticeText, { color: colors.textSecondary }]}>{productsError}</Text>
                  <Pressable onPress={() => void loadProducts()}>
                    <Text style={[styles.inlineRetryText, { color: colors.accent }]}>Retry</Text>
                  </Pressable>
                </View>
              ) : null}

              <ProductGrid
                title={hasActiveFilters ? 'Matching Crafts' : 'Featured Products'}
                subtitle={
                  activeCategoryLabel
                    ? `Filtered by ${activeCategoryLabel}`
                    : committedSearch
                      ? `Results for "${committedSearch}"`
                      : 'Authentic Ethiopian handcrafts & textiles'
                }
                products={featuredItems}
                isFavorite={isFavorite}
                onToggleFavorite={toggleFavorite}
                onPressProduct={handlePressProduct}
                emptyMessage={
                  hasActiveFilters
                    ? 'No published crafts match your current search or category.'
                    : 'No published artisan products are available yet.'
                }
                onResetFilters={hasActiveFilters ? handleResetFilters : undefined}
              />

              {loadingArtisans ? (
                <View style={styles.stateCard}>
                  <ActivityIndicator size="small" color={colors.accent} />
                  <Text style={[styles.stateText, { color: colors.textSecondary }]}>Loading verified artisans...</Text>
                </View>
              ) : artisansError ? (
                <View style={[styles.inlineNotice, { backgroundColor: colors.backgroundSelected, borderColor: colors.border }]}>
                  <Text style={[styles.inlineNoticeText, { color: colors.textSecondary }]}>{artisansError}</Text>
                  <Pressable onPress={() => void loadArtisans()}>
                    <Text style={[styles.inlineRetryText, { color: colors.accent }]}>Retry</Text>
                  </Pressable>
                </View>
              ) : artisanItems.length === 0 ? (
                <View style={[styles.stateCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
                  <Text style={[styles.stateTitle, { color: colors.text }]}>No Verified Artisans Yet</Text>
                  <Text style={[styles.stateText, { color: colors.textSecondary }]}>
                    Verified Ethiopian artisans will appear here.
                  </Text>
                </View>
              ) : (
                <AnimatedEntrance index={1} distance={8}>
                  <ArtisanSection
                    artisans={artisanItems}
                    onPressArtisan={handlePressArtisan}
                  />
                </AnimatedEntrance>
              )}

              {recentlyAddedItems.length > 0 ? (
                <ProductGrid
                  title="Recently Added"
                  subtitle="Newly published Ethiopian crafts"
                  products={recentlyAddedItems}
                  isFavorite={isFavorite}
                  onToggleFavorite={toggleFavorite}
                  onPressProduct={handlePressProduct}
                />
              ) : null}

              {loadingMore ? (
                <View style={styles.loadMoreWrap} testID="home-loading-more">
                  <ActivityIndicator size="small" color={colors.secondaryAccent} />
                  <Text style={[styles.loadMoreText, { color: colors.secondaryAccent }]}>Loading more...</Text>
                </View>
              ) : null}

              {loadMoreError ? (
                <View style={[styles.inlineNotice, { backgroundColor: colors.backgroundSelected, borderColor: colors.border }]}>
                  <Text style={[styles.inlineNoticeText, { color: colors.textSecondary }]}>{loadMoreError}</Text>
                  <Pressable onPress={() => void handleLoadMore()}>
                    <Text style={[styles.inlineRetryText, { color: colors.accent }]}>Retry</Text>
                  </Pressable>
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
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    alignItems: 'center',
    paddingBottom: Spacing.xl,
  },
  innerColumn: {
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  inlineNotice: {
    marginHorizontal: Spacing.lg,
    marginVertical: Spacing.xs,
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
  inlineNoticeText: {
    flex: 1,
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
    color: Palette.terracottaDark,
  },
  inlineRetryText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12.5,
    color: Palette.terracotta,
  },
  stateCard: {
    margin: Spacing.lg,
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.sm,
  },
  stateTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 18,
    color: Palette.charcoal,
    textAlign: 'center',
  },
  stateText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    lineHeight: 20,
    color: Palette.textSecondary,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: Spacing.xs,
    backgroundColor: Palette.terracotta,
    paddingHorizontal: Spacing.xl,
    paddingVertical: 10,
    borderRadius: Radius.pill,
  },
  retryButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.surface,
  },
  pressed: {
    opacity: 0.85,
  },
  appearanceFeedbackBanner: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    marginTop: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  appearanceFeedbackText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
    lineHeight: 16,
  },
  appearanceOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.lg,
  },
  appearanceModal: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  appearanceModalTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 18,
    color: Palette.charcoal,
  },
  appearanceFeedback: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
    color: Palette.textSecondary,
  },
  appearanceModalRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    justifyContent: 'space-between',
  },
  appearanceModalOption: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.lg,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.xs,
    backgroundColor: Palette.surface,
  },
  appearanceModalOptionSelected: {
    borderColor: Palette.terracotta,
    backgroundColor: Palette.terracottaSoft,
  },
  appearanceModalOptionLabel: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 11,
    color: Palette.charcoal,
  },
  appearanceModalOptionLabelSelected: {
    color: Palette.terracottaDark,
  },
  appearanceModalClose: {
    alignSelf: 'flex-end',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
  },
  appearanceModalCloseText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.terracotta,
  },
  loadMoreWrap: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  loadMoreText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.forestGreen,
  },
});