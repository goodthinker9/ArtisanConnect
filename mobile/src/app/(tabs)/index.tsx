import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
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
import { FontFamilies, MaxContentWidth, Palette, Radius, Spacing } from '@/constants/theme';
import { useCart } from '@/context/CartContext';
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

const SEARCH_DEBOUNCE_MS = 350;
const HOME_PRODUCTS_LIMIT = 12;
const HOME_ARTISANS_PAGE_SIZE = 50;
const HOME_ARTISANS_DISPLAY_LIMIT = 50;
const HOME_ARTISANS_IMAGE_TARGET = 4;
const HOME_ARTISANS_MAX_PAGES = 10;
const SCROLL_THRESHOLD_PX = 120;

export default function HomeScreen() {
  const { isFavorite, toggleFavorite } = useFavorites();
  const { totalQuantity } = useCart();
  const { unreadCount } = useNotifications();

  const [searchInput, setSearchInput] = useState('');
  const [committedSearch, setCommittedSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);

  const [categories, setCategories] = useState<ProductCategory[]>([]);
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

  const mountedRef = useRef(true);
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
            sort: 'newest',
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
      Boolean(artisan.profile_image_url || artisan.representative_product_image_url);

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
          sort: 'newest',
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

  useEffect(() => {
    void loadArtisans();
  }, [loadArtisans]);

  const categoryItems = useMemo<CatalogCategoryItem[]>(
    () =>
      categories.map((cat) => ({
        id: cat.id,
        label: cat.name,
        icon: resolveCategoryIcon(cat.icon_name),
      })),
    [categories]
  );

  const activeCategoryLabel = useMemo(() => {
    if (!selectedCategoryId) return undefined;
    return categories.find((cat) => cat.id === selectedCategoryId)?.name;
  }, [categories, selectedCategoryId]);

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
    const list: CatalogArtisanCardItem[] = [];
    for (const artisan of artisans) {
      if (seen.has(artisan.id)) continue;
      seen.add(artisan.id);
      list.push({
        id: artisan.id,
        name: artisan.business_name,
        specialty: artisan.craft_specialty,
        location: `${artisan.city}, ${artisan.region}`,
        portrait:
          artisan.profile_image_url ??
          artisan.representative_product_image_url ??
          null,
        portraitAlt: `${artisan.business_name} workshop`,
      });
    }
    return list;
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
    setSearchInput(artisan.name);
    setCommittedSearch(artisan.name);
  };

  const handlePressCart = () => {
    router.push('/cart');
  };

  const handlePressNotifications = () => {
    router.push('/notifications');
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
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
            tintColor={Palette.terracotta}
          />
        }>
        <View style={styles.innerColumn}>
          <HomeHeader
            cartCount={totalQuantity}
            unreadCount={unreadCount}
            onPressCart={handlePressCart}
            onPressNotifications={handlePressNotifications}
          />

          <SearchBar
            value={searchInput}
            onChangeText={setSearchInput}
            onClear={() => setCommittedSearch('')}
          />

          {categoriesError && categories.length === 0 ? (
            <View style={styles.inlineNotice}>
              <Text style={styles.inlineNoticeText}>{categoriesError}</Text>
              <Pressable onPress={() => void loadCategories()}>
                <Text style={styles.inlineRetryText}>Retry Categories</Text>
              </Pressable>
            </View>
          ) : (
            <CategoryList
              categories={categoryItems}
              selectedCategoryId={selectedCategoryId}
              onSelectCategory={handleSelectCategory}
            />
          )}

          <PromotionalBanner onPressExplore={() => router.navigate('/explore')} />

          {loadingProducts && products.length === 0 ? (
            <View style={styles.stateCard}>
              <ActivityIndicator size="large" color={Palette.terracotta} />
              <Text style={styles.stateTitle}>Loading Ethiopian Crafts...</Text>
              <Text style={styles.stateText}>
                Fetching published artisan products from the catalog.
              </Text>
            </View>
          ) : productsError && products.length === 0 ? (
            <View style={styles.stateCard}>
              <Ionicons name="cloud-offline-outline" size={32} color={Palette.terracotta} />
              <Text style={styles.stateTitle}>Could Not Load Catalog</Text>
              <Text style={styles.stateText}>{productsError}</Text>
              <Pressable
                onPress={() => void loadProducts()}
                style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Retry loading products">
                <Text style={styles.retryButtonText}>Retry</Text>
              </Pressable>
            </View>
          ) : (
            <>
              {productsError ? (
                <View style={styles.inlineNotice}>
                  <Text style={styles.inlineNoticeText}>{productsError}</Text>
                  <Pressable onPress={() => void loadProducts()}>
                    <Text style={styles.inlineRetryText}>Retry</Text>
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
                  <ActivityIndicator size="small" color={Palette.terracotta} />
                  <Text style={styles.stateText}>Loading verified artisans...</Text>
                </View>
              ) : artisansError ? (
                <View style={styles.inlineNotice}>
                  <Text style={styles.inlineNoticeText}>{artisansError}</Text>
                  <Pressable onPress={() => void loadArtisans()}>
                    <Text style={styles.inlineRetryText}>Retry</Text>
                  </Pressable>
                </View>
              ) : artisanItems.length === 0 ? (
                <View style={styles.stateCard}>
                  <Text style={styles.stateTitle}>No Verified Artisans Yet</Text>
                  <Text style={styles.stateText}>
                    Verified Ethiopian artisans will appear here.
                  </Text>
                </View>
              ) : (
                <ArtisanSection
                  artisans={artisanItems}
                  onPressArtisan={handlePressArtisan}
                />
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
                  <ActivityIndicator size="small" color={Palette.forestGreen} />
                  <Text style={styles.loadMoreText}>Loading more...</Text>
                </View>
              ) : null}

              {loadMoreError ? (
                <View style={styles.inlineNotice}>
                  <Text style={styles.inlineNoticeText}>{loadMoreError}</Text>
                  <Pressable onPress={() => void handleLoadMore()}>
                    <Text style={styles.inlineRetryText}>Retry</Text>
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