import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import { listPublicCategories } from '@/services/categoriesApi';
import {
  formatCatalogError,
  listPublicProducts,
  toProductCardItem,
} from '@/services/productsApi';
import { ProductCategory, PublicProductSummary } from '@/types/product';

const SEARCH_DEBOUNCE_MS = 350;
const HOME_PRODUCTS_LIMIT = 12;

export default function HomeScreen() {
  const { isFavorite, toggleFavorite } = useFavorites();
  const { totalQuantity } = useCart();

  const [searchInput, setSearchInput] = useState('');
  const [committedSearch, setCommittedSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);

  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [categoriesError, setCategoriesError] = useState<string | null>(null);

  const [products, setProducts] = useState<PublicProductSummary[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [productsError, setProductsError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const categoriesSeqRef = useRef(0);
  const productsSeqRef = useRef(0);
  const categoriesAbortRef = useRef<AbortController | null>(null);
  const productsAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      categoriesAbortRef.current?.abort();
      productsAbortRef.current?.abort();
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
      const controller = new AbortController();
      productsAbortRef.current = controller;
      const seq = ++productsSeqRef.current;

      if (options?.isRefresh) {
        setRefreshing(true);
      } else {
        setLoadingProducts(true);
      }
      setProductsError(null);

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

        if (!mountedRef.current || seq !== productsSeqRef.current) {
          return;
        }
        setProducts(result.products);
      } catch (err) {
        if (
          controller.signal.aborted ||
          !mountedRef.current ||
          seq !== productsSeqRef.current
        ) {
          return;
        }
        setProductsError(formatCatalogError(err));
      } finally {
        if (mountedRef.current && seq === productsSeqRef.current) {
          setLoadingProducts(false);
          setRefreshing(false);
        }
      }
    },
    [committedSearch, selectedCategoryId]
  );

  useEffect(() => {
    void loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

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
    for (const product of products) {
      const a = product.artisan;
      if (seen.has(a.id)) continue;
      seen.add(a.id);
      list.push({
        id: a.id,
        name: a.business_name,
        specialty: product.category.name,
        location: `${a.city}, ${a.region}`,
        portrait: a.profile_image_url,
        portraitAlt: `${a.business_name} workshop`,
      });
    }
    return list;
  }, [products]);

  const handleSelectCategory = (categoryId: string) => {
    setSelectedCategoryId((prev) => (prev === categoryId ? null : categoryId));
  };

  const handleResetFilters = () => {
    setSearchInput('');
    setCommittedSearch('');
    setSelectedCategoryId(null);
  };

  const handleRefresh = () => {
    void loadCategories();
    void loadProducts({ isRefresh: true });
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
    Alert.alert(
      'Notifications (Preview)',
      'Order and artisan notifications will be connected in a future phase.'
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={Palette.terracotta}
          />
        }>
        <View style={styles.innerColumn}>
          <HomeHeader
            cartCount={totalQuantity}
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

              <ArtisanSection
                artisans={artisanItems}
                onPressArtisan={handlePressArtisan}
              />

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
});
