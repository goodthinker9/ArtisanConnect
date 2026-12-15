import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ArtisanSection } from '@/components/home/ArtisanSection';
import { CategoryList } from '@/components/home/CategoryList';
import { HomeHeader } from '@/components/home/HomeHeader';
import { ProductGrid } from '@/components/home/ProductGrid';
import { PromotionalBanner } from '@/components/home/PromotionalBanner';
import { SearchBar } from '@/components/home/SearchBar';
import { MaxContentWidth, Palette, Spacing } from '@/constants/theme';
import { useFavorites } from '@/context/FavoritesContext';
import {
  ArtisanItem,
  CATEGORIES,
  CategoryId,
  FEATURED_PRODUCTS,
  ProductItem,
  RECENTLY_ADDED_PRODUCTS,
  SAMPLE_ARTISANS,
} from '@/data/homeData';

function matchesFilters(
  product: ProductItem,
  query: string,
  selectedCategoryId: CategoryId | null
): boolean {
  if (selectedCategoryId && product.categoryId !== selectedCategoryId) {
    return false;
  }
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return true;
  }
  return (
    product.name.toLowerCase().includes(normalized) ||
    product.artisanName.toLowerCase().includes(normalized) ||
    product.region.toLowerCase().includes(normalized)
  );
}

export default function HomeScreen() {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<CategoryId | null>(null);
  const { isFavorite, toggleFavorite } = useFavorites();

  const handleSelectCategory = (categoryId: CategoryId) => {
    setSelectedCategoryId((prev) => (prev === categoryId ? null : categoryId));
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedCategoryId(null);
  };

  const filteredFeatured = useMemo(
    () =>
      FEATURED_PRODUCTS.filter((item) =>
        matchesFilters(item, searchQuery, selectedCategoryId)
      ),
    [searchQuery, selectedCategoryId]
  );

  const filteredRecentlyAdded = useMemo(
    () =>
      RECENTLY_ADDED_PRODUCTS.filter((item) =>
        matchesFilters(item, searchQuery, selectedCategoryId)
      ),
    [searchQuery, selectedCategoryId]
  );

  const filteredArtisans = useMemo(() => {
    const normalized = searchQuery.trim().toLowerCase();
    if (!normalized) {
      return SAMPLE_ARTISANS;
    }
    return SAMPLE_ARTISANS.filter(
      (artisan) =>
        artisan.name.toLowerCase().includes(normalized) ||
        artisan.specialty.toLowerCase().includes(normalized) ||
        artisan.location.toLowerCase().includes(normalized)
    );
  }, [searchQuery]);

  const activeCategoryLabel = useMemo(() => {
    if (!selectedCategoryId) return undefined;
    return CATEGORIES.find((c) => c.id === selectedCategoryId)?.label;
  }, [selectedCategoryId]);

  const handlePressProduct = (product: ProductItem) => {
    Alert.alert(
      product.name,
      `${product.artisanName} • ${product.region}\n\nProduct detail and ordering screens are planned for an upcoming phase.`
    );
  };

  const handlePressArtisan = (artisan: ArtisanItem) => {
    Alert.alert(
      artisan.name,
      `${artisan.specialty} (${artisan.location})\n\nArtisan storefront pages are planned for an upcoming phase.`
    );
  };

  const handlePressCart = () => {
    Alert.alert(
      'Shopping Cart (Preview)',
      'Shopping cart and checkout will be implemented in an upcoming phase.'
    );
  };

  const handlePressNotifications = () => {
    Alert.alert(
      'Notifications (Preview)',
      'Order and artisan notifications will be connected in a future phase.'
    );
  };

  const hasActiveFilters = Boolean(selectedCategoryId || searchQuery.trim());

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled">
        <View style={styles.innerColumn}>
          {/* A. Header */}
          <HomeHeader
            cartCount={2}
            onPressCart={handlePressCart}
            onPressNotifications={handlePressNotifications}
          />

          {/* B. Search */}
          <SearchBar value={searchQuery} onChangeText={setSearchQuery} />

          {/* C. Horizontal categories */}
          <CategoryList
            categories={CATEGORIES}
            selectedCategoryId={selectedCategoryId}
            onSelectCategory={handleSelectCategory}
          />

          {/* D. Promotional banner */}
          <PromotionalBanner onPressExplore={() => router.navigate('/explore')} />

          {/* E. Featured products */}
          <ProductGrid
            title="Featured Products"
            subtitle={
              activeCategoryLabel
                ? `Filtered by ${activeCategoryLabel}`
                : 'Authentic Ethiopian handcrafts & textiles'
            }
            products={filteredFeatured}
            isFavorite={isFavorite}
            onToggleFavorite={toggleFavorite}
            onPressProduct={handlePressProduct}
            emptyMessage="No featured sample crafts match your current filter."
            onResetFilters={hasActiveFilters ? handleResetFilters : undefined}
          />

          {/* F. Meet Our Artisans */}
          <ArtisanSection
            artisans={filteredArtisans}
            onPressArtisan={handlePressArtisan}
          />

          {/* G. Recently Added */}
          <ProductGrid
            title="Recently Added"
            subtitle="Freshly curated sample crafts"
            products={filteredRecentlyAdded}
            isFavorite={isFavorite}
            onToggleFavorite={toggleFavorite}
            onPressProduct={handlePressProduct}
            emptyMessage="No recently added sample crafts match your current filter."
            onResetFilters={hasActiveFilters ? handleResetFilters : undefined}
          />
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
});
