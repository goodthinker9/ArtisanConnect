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

import {
  CatalogCategoryItem,
  CategoryList,
  resolveCategoryIcon,
} from '@/components/home/CategoryList';
import { CatalogProductCardItem } from '@/components/home/ProductCard';
import { ProductGrid } from '@/components/home/ProductGrid';
import { SearchBar } from '@/components/home/SearchBar';
import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';
import { FontFamilies, MaxContentWidth, Palette, Radius, Spacing } from '@/constants/theme';
import { useFavorites } from '@/context/FavoritesContext';
import { useThemeColors } from '@/context/ThemeContext';
import { listPublicCategories } from '@/services/categoriesApi';
import {
  formatCatalogError,
  listPublicProducts,
  toProductCardItem,
} from '@/services/productsApi';
import {
  Pagination,
  ProductCategory,
  PublicProductSort,
  PublicProductSummary,
} from '@/types/product';

const PAGE_SIZE = 12;
const SEARCH_DEBOUNCE_MS = 350;

const SORT_OPTIONS: Array<{ value: PublicProductSort; label: string }> = [
  { value: 'newest', label: 'Newest' },
  { value: 'price_asc', label: 'Price: Low–High' },
  { value: 'price_desc', label: 'Price: High–Low' },
];

export default function ExploreScreen() {
  const { isFavorite, toggleFavorite } = useFavorites();
  const colors = useThemeColors();

  const [searchInput, setSearchInput] = useState('');
  const [committedSearch, setCommittedSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [sort, setSort] = useState<PublicProductSort>('newest');

  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [products, setProducts] = useState<PublicProductSummary[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const listEpochRef = useRef(0);
  const requestSeqRef = useRef(0);
  const loadMoreSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const categoriesAbortRef = useRef<AbortController | null>(null);
  const loadMoreAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      categoriesAbortRef.current?.abort();
      loadMoreAbortRef.current?.abort();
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

    try {
      const result = await listPublicCategories(1, 50, controller.signal);
      if (!mountedRef.current || controller.signal.aborted) {
        return;
      }
      setCategories(result.categories);
    } catch {
      // Categories filter remains optional if categories fail transiently.
    }
  }, []);

  const loadFirstPage = useCallback(
    async (options?: { isRefresh?: boolean }) => {
      abortRef.current?.abort();
      loadMoreAbortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const epoch = ++listEpochRef.current;
      const seq = ++requestSeqRef.current;

      setLoadingMore(false);
      setLoadMoreError(null);
      setError(null);
      if (options?.isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        const result = await listPublicProducts(
          {
            page: 1,
            limit: PAGE_SIZE,
            category_id: selectedCategoryId ?? undefined,
            search: committedSearch || undefined,
            sort,
          },
          controller.signal
        );

        if (
          !mountedRef.current ||
          seq !== requestSeqRef.current ||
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
          seq !== requestSeqRef.current ||
          epoch !== listEpochRef.current
        ) {
          return;
        }
        setError(formatCatalogError(err));
      } finally {
        if (
          mountedRef.current &&
          seq === requestSeqRef.current &&
          epoch === listEpochRef.current
        ) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [committedSearch, selectedCategoryId, sort]
  );

  useEffect(() => {
    void loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    void loadFirstPage();
  }, [loadFirstPage]);

  const handleLoadMore = async () => {
    if (
      loading ||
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

    const epoch = listEpochRef.current;
    const seq = ++loadMoreSeqRef.current;
    const nextPage = pagination.page + 1;

    setLoadingMore(true);
    setLoadMoreError(null);

    try {
      const result = await listPublicProducts(
        {
          page: nextPage,
          limit: PAGE_SIZE,
          category_id: selectedCategoryId ?? undefined,
          search: committedSearch || undefined,
          sort,
        },
        controller.signal
      );

      if (
        !mountedRef.current ||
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
      }
    }
  };

  const categoryItems = useMemo<CatalogCategoryItem[]>(
    () =>
      categories.map((cat) => ({
        id: cat.id,
        label: cat.name,
        icon: resolveCategoryIcon(cat.icon_name),
      })),
    [categories]
  );

  const cardItems = useMemo<CatalogProductCardItem[]>(
    () => products.map(toProductCardItem),
    [products]
  );

  const activeCategoryName = useMemo(() => {
    if (!selectedCategoryId) return undefined;
    return categories.find((c) => c.id === selectedCategoryId)?.name;
  }, [categories, selectedCategoryId]);

  const hasActiveFilters = Boolean(
    selectedCategoryId || committedSearch || sort !== 'newest'
  );
  const canLoadMore = Boolean(pagination && pagination.page < pagination.total_pages);

  const handleResetFilters = () => {
    setSearchInput('');
    setCommittedSearch('');
    setSelectedCategoryId(null);
    setSort('newest');
  };

  const handlePressProduct = (product: CatalogProductCardItem) => {
    router.push({
      pathname: '/product/[id]',
      params: { id: product.id },
    });
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top']}>
      <View style={styles.header}>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Explore Crafts</Text>
        {pagination ? (
          <View style={[styles.countBadge, { backgroundColor: colors.backgroundSelected }]}>
            <Text style={[styles.countBadgeText, { color: colors.secondaryAccent }]}>
              {pagination.total} {pagination.total === 1 ? 'item' : 'items'}
            </Text>
          </View>
        ) : null}
      </View>
      <TibebAccentStrip />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              void loadCategories();
              void loadFirstPage({ isRefresh: true });
            }}
            tintColor={colors.accent}
          />
        }>
        <View style={styles.innerColumn}>
          <SearchBar
            value={searchInput}
            onChangeText={setSearchInput}
            onClear={() => setCommittedSearch('')}
          />

          <CategoryList
            categories={categoryItems}
            selectedCategoryId={selectedCategoryId}
            onSelectCategory={(id) =>
              setSelectedCategoryId((prev) => (prev === id ? null : id))
            }
          />

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.sortRow}>
            {SORT_OPTIONS.map((option) => {
              const selected = sort === option.value;
              return (
                <Pressable
                  key={option.value}
                  onPress={() => setSort(option.value)}
                  style={({ pressed }) => [
                    styles.sortChip,
                    { backgroundColor: colors.backgroundElement, borderColor: colors.border },
                    selected && styles.sortChipSelected,
                    selected && { backgroundColor: colors.secondaryAccent, borderColor: colors.secondaryAccent },
                    pressed && styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}>
                  <Text
                    style={[
                      styles.sortChipText,
                      { color: colors.text },
                      selected && styles.sortChipTextSelected,
                      selected && { color: colors.background },
                    ]}>
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {loading && products.length === 0 ? (
            <View style={[styles.stateCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
              <ActivityIndicator size="large" color={colors.accent} />
              <Text style={[styles.stateTitle, { color: colors.text }]}>Searching Catalog...</Text>
              <Text style={[styles.stateText, { color: colors.textSecondary }]}>
                Loading verified Ethiopian crafts from the backend.
              </Text>
            </View>
          ) : error && products.length === 0 ? (
            <View style={[styles.stateCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
              <Ionicons name="cloud-offline-outline" size={32} color={colors.accent} />
              <Text style={[styles.stateTitle, { color: colors.text }]}>Could Not Load Crafts</Text>
              <Text style={[styles.stateText, { color: colors.textSecondary }]}>{error}</Text>
              <Pressable
                onPress={() => void loadFirstPage()}
                style={({ pressed }) => [styles.primaryButton, { backgroundColor: colors.accent }, pressed && styles.pressed]}>
                <Text style={[styles.primaryButtonText, { color: colors.background }]}>Retry</Text>
              </Pressable>
            </View>
          ) : (
            <>
              {error ? (
                <View style={[styles.noticeBanner, { backgroundColor: colors.backgroundSelected, borderColor: colors.accent }]}>
                  <Text style={[styles.noticeText, { color: colors.textSecondary }]}>{error}</Text>
                  <Pressable onPress={() => void loadFirstPage()}>
                    <Text style={[styles.noticeAction, { color: colors.accent }]}>Retry</Text>
                  </Pressable>
                </View>
              ) : null}

              <ProductGrid
                title={activeCategoryName ?? 'All Published Crafts'}
                subtitle={
                  committedSearch
                    ? `Filtered by "${committedSearch}"`
                    : 'Verified artisan listings'
                }
                products={cardItems}
                isFavorite={isFavorite}
                onToggleFavorite={toggleFavorite}
                onPressProduct={handlePressProduct}
                emptyMessage="No published products matched your search or filters."
                onResetFilters={hasActiveFilters ? handleResetFilters : undefined}
              />

              {loadMoreError ? (
                <View style={[styles.noticeBanner, { backgroundColor: colors.backgroundSelected, borderColor: colors.accent }]}>
                  <Text style={[styles.noticeText, { color: colors.textSecondary }]}>{loadMoreError}</Text>
                  <Pressable onPress={() => void handleLoadMore()}>
                    <Text style={[styles.noticeAction, { color: colors.accent }]}>Retry</Text>
                  </Pressable>
                </View>
              ) : null}

              {canLoadMore ? (
                <View style={styles.loadMoreWrap}>
                  <Pressable
                    disabled={loadingMore}
                    onPress={() => void handleLoadMore()}
                    style={({ pressed }) => [
                      styles.loadMoreButton,
                      { backgroundColor: colors.backgroundElement, borderColor: colors.secondaryAccent },
                      loadingMore && styles.disabledButton,
                      pressed && !loadingMore && styles.pressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Load more products">
                    {loadingMore ? (
                      <ActivityIndicator size="small" color={colors.secondaryAccent} />
                    ) : null}
                    <Text style={[styles.loadMoreText, { color: colors.secondaryAccent }]}>
                      {loadingMore ? 'Loading more...' : 'Load More Crafts'}
                    </Text>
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
  countBadge: {
    backgroundColor: Palette.forestGreenSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  countBadgeText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11.5,
    color: Palette.forestGreen,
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
  sortRow: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.sm,
    gap: Spacing.sm,
  },
  sortChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.surface,
  },
  sortChipSelected: {
    backgroundColor: Palette.forestGreen,
    borderColor: Palette.forestGreen,
  },
  sortChipText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    color: Palette.charcoal,
  },
  sortChipTextSelected: {
    fontFamily: FontFamilies.bodySemiBold,
    color: Palette.surface,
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
  primaryButton: {
    marginTop: Spacing.xs,
    backgroundColor: Palette.terracotta,
    paddingHorizontal: Spacing.xl,
    paddingVertical: 10,
    borderRadius: Radius.pill,
  },
  primaryButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.surface,
  },
  noticeBanner: {
    marginHorizontal: Spacing.lg,
    marginVertical: Spacing.sm,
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
  loadMoreWrap: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    alignItems: 'center',
  },
  loadMoreButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.forestGreen,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.xl,
    paddingVertical: 11,
  },
  loadMoreText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.forestGreen,
  },
  disabledButton: {
    opacity: 0.6,
  },
  pressed: {
    opacity: 0.85,
  },
});
