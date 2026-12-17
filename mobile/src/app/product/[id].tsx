import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { ProductArtisanCard } from '@/components/product/ProductArtisanCard';
import { ProductDetailsHeader } from '@/components/product/ProductDetailsHeader';
import { ProductDetailsSpecs } from '@/components/product/ProductDetailsSpecs';
import { ProductImageGallery } from '@/components/product/ProductImageGallery';
import { ProductQuantitySelector } from '@/components/product/ProductQuantitySelector';
import { ProductVariationSelector } from '@/components/product/ProductVariationSelector';
import { FontFamilies, MaxContentWidth, Palette, Radius, Spacing } from '@/constants/theme';
import { SelectedVariations, useCart } from '@/context/CartContext';
import { useFavorites } from '@/context/FavoritesContext';
import {
  ArtisanItem,
  formatEtbPrice,
  getArtisanById,
  getCategoryLabel,
  getProductById,
} from '@/data/homeData';

interface FeedbackState {
  tone: 'success' | 'info' | 'error';
  message: string;
}

export default function ProductDetailsScreen() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const productId = Array.isArray(id) ? id[0] : id ?? '';

  // Remount the screen when the product changes so local selection, quantity,
  // and feedback state start fresh without an effect-driven state reset.
  return <ProductDetailsContent key={productId} productId={productId} />;
}

function ProductDetailsContent({ productId }: { productId: string }) {
  const product = useMemo(() => getProductById(productId), [productId]);
  const artisan = useMemo(
    () => (product ? getArtisanById(product.artisanId) : undefined),
    [product]
  );

  const insets = useSafeAreaInsets();
  const { isFavorite, toggleFavorite } = useFavorites();
  const { totalQuantity, addToCart } = useCart();

  const [selectedVariations, setSelectedVariations] = useState<SelectedVariations>({});
  const [quantity, setQuantity] = useState(1);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  const handleGoBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  };

  const handlePressCart = () => {
    router.push('/cart');
  };

  if (!product) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <ProductDetailsHeader
          onPressBack={handleGoBack}
          isFavorite={false}
          onToggleFavorite={() => {}}
          cartCount={totalQuantity}
          onPressCart={handlePressCart}
        />

        <View style={styles.notFoundWrapper}>
          <View style={styles.notFoundCard}>
            <Ionicons name="search-outline" size={34} color={Palette.terracotta} />
            <Text style={styles.notFoundTitle}>Craft Not Found</Text>
            <Text style={styles.notFoundText}>
              We could not find a sample craft matching this product identifier.
            </Text>
            <Pressable
              onPress={() => router.replace('/')}
              style={({ pressed }) => [styles.returnButton, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Return to Home screen">
              <Text style={styles.returnButtonText}>Return to Home</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  const isOutOfStock = product.stockQuantity <= 0;
  const variationGroups = product.variationGroups ?? [];
  const missingRequiredGroups = variationGroups.filter(
    (group) => group.required && !selectedVariations[group.id]
  );
  const canAddToCart = !isOutOfStock && missingRequiredGroups.length === 0;
  const favorite = isFavorite(product.id);
  const categoryLabel = getCategoryLabel(product.categoryId);

  const handleSelectVariation = (groupId: string, optionLabel: string) => {
    setSelectedVariations((prev) => ({
      ...prev,
      [groupId]: optionLabel,
    }));
    setFeedback(null);
  };

  const handleIncrement = () => {
    setQuantity((prev) => Math.min(product.stockQuantity, prev + 1));
    setFeedback(null);
  };

  const handleDecrement = () => {
    setQuantity((prev) => Math.max(1, prev - 1));
    setFeedback(null);
  };

  const handlePressArtisanProfile = (selectedArtisan: ArtisanItem) => {
    setFeedback({
      tone: 'info',
      message: `${selectedArtisan.name} — Artisan Profile screen is planned for an upcoming phase.`,
    });
  };

  const handleAddToCart = () => {
    const result = addToCart({
      product,
      selectedVariations,
      quantity,
    });
    setFeedback({
      tone: result.ok ? 'success' : 'error',
      message: result.message,
    });
  };

  const bottomPadding = Math.max(insets.bottom, Platform.OS === 'android' ? 12 : 10);

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      {/* A. Header */}
      <ProductDetailsHeader
        onPressBack={handleGoBack}
        isFavorite={favorite}
        onToggleFavorite={() => toggleFavorite(product.id)}
        cartCount={totalQuantity}
        onPressCart={handlePressCart}
      />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        <View style={styles.innerColumn}>
          {/* B. Product image gallery */}
          <ProductImageGallery images={product.images} productName={product.name} />

          {/* C. Product information */}
          <View style={styles.infoSection}>
            <View style={styles.badgesRow}>
              <View style={styles.categoryPill}>
                <Text style={styles.categoryPillText}>{categoryLabel}</Text>
              </View>

              {product.isHandmade ? (
                <View style={styles.handmadePill}>
                  <Ionicons
                    name="sparkles-outline"
                    size={13}
                    color={Palette.forestGreen}
                  />
                  <Text style={styles.handmadePillText}>Handmade in Ethiopia</Text>
                </View>
              ) : null}
            </View>

            <Text style={styles.productName}>{product.name}</Text>

            <View style={styles.priceRow}>
              <Text style={styles.price}>{formatEtbPrice(product.priceEtb)}</Text>
              <View
                style={[
                  styles.stockBadge,
                  isOutOfStock ? styles.stockBadgeOut : styles.stockBadgeIn,
                ]}>
                <Text
                  style={[
                    styles.stockBadgeText,
                    isOutOfStock ? styles.stockBadgeTextOut : styles.stockBadgeTextIn,
                  ]}>
                  {isOutOfStock ? 'Out of stock' : 'In stock'}
                </Text>
              </View>
            </View>

            <Text style={styles.summaryDescription}>{product.description}</Text>

            <View style={styles.metaStrip}>
              <View style={styles.metaItem}>
                <Ionicons name="person-outline" size={14} color={Palette.textSecondary} />
                <Text style={styles.metaText}>{product.artisanName}</Text>
              </View>
              <View style={styles.metaItem}>
                <Ionicons name="location-outline" size={14} color={Palette.textSecondary} />
                <Text style={styles.metaText}>{product.region}</Text>
              </View>
            </View>
          </View>

          {/* D. Artisan information */}
          {artisan ? (
            <ProductArtisanCard
              artisan={artisan}
              onPressViewProfile={handlePressArtisanProfile}
            />
          ) : null}

          {/* E. Product variations */}
          <ProductVariationSelector
            groups={variationGroups}
            selectedVariations={selectedVariations}
            onSelectOption={handleSelectVariation}
            disabled={isOutOfStock}
          />

          {/* F. Quantity selector */}
          <ProductQuantitySelector
            quantity={quantity}
            stockQuantity={product.stockQuantity}
            onIncrement={handleIncrement}
            onDecrement={handleDecrement}
          />

          {/* G. Product description and details */}
          <ProductDetailsSpecs product={product} />
        </View>
      </ScrollView>

      {/* H. Fixed bottom purchase area */}
      <View style={[styles.bottomBarWrapper, { paddingBottom: bottomPadding }]}>
        <View style={styles.bottomBarInner}>
          {feedback ? (
            <View
              style={[
                styles.feedbackBanner,
                feedback.tone === 'success' && styles.feedbackSuccess,
                feedback.tone === 'error' && styles.feedbackError,
                feedback.tone === 'info' && styles.feedbackInfo,
              ]}>
              <Ionicons
                name={
                  feedback.tone === 'success'
                    ? 'checkmark-circle'
                    : feedback.tone === 'error'
                      ? 'alert-circle'
                      : 'information-circle'
                }
                size={17}
                color={
                  feedback.tone === 'success'
                    ? Palette.forestGreen
                    : feedback.tone === 'error'
                      ? Palette.error
                      : Palette.terracottaDark
                }
              />
              <Text style={styles.feedbackText}>{feedback.message}</Text>
            </View>
          ) : !isOutOfStock && missingRequiredGroups.length > 0 ? (
            <Text style={styles.helperHint}>
              Select required options:{' '}
              {missingRequiredGroups.map((group) => group.name).join(', ')}
            </Text>
          ) : null}

          <Pressable
            disabled={!canAddToCart}
            onPress={handleAddToCart}
            style={({ pressed }) => [
              styles.addToCartButton,
              !canAddToCart && styles.addToCartButtonDisabled,
              pressed && canAddToCart && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canAddToCart }}
            accessibilityLabel={
              isOutOfStock
                ? 'Out of stock'
                : canAddToCart
                  ? `Add ${product.name} to cart`
                  : `Add to cart disabled, select ${missingRequiredGroups
                      .map((g) => g.name)
                      .join(' and ')}`
            }>
            <Ionicons
              name={isOutOfStock ? 'close-circle-outline' : 'bag-add-outline'}
              size={20}
              color={Palette.surface}
            />
            <Text style={styles.addToCartText}>
              {isOutOfStock ? 'Out of Stock' : 'Add to Cart'}
            </Text>
          </Pressable>
        </View>
      </View>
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
  },
  innerColumn: {
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  infoSection: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    gap: Spacing.sm,
  },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  categoryPill: {
    backgroundColor: Palette.terracottaSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  categoryPillText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11.5,
    color: Palette.terracotta,
  },
  handmadePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Palette.forestGreenSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  handmadePillText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11.5,
    color: Palette.forestGreen,
  },
  productName: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 24,
    lineHeight: 30,
    color: Palette.charcoal,
    marginTop: 2,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  price: {
    fontFamily: FontFamilies.bodyBold,
    fontSize: 20,
    color: Palette.forestGreen,
  },
  stockBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  stockBadgeIn: {
    backgroundColor: Palette.forestGreenSoft,
  },
  stockBadgeOut: {
    backgroundColor: Palette.terracottaSoft,
  },
  stockBadgeText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11.5,
  },
  stockBadgeTextIn: {
    color: Palette.forestGreen,
  },
  stockBadgeTextOut: {
    color: Palette.error,
  },
  summaryDescription: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    lineHeight: 21,
    color: Palette.textSecondary,
    marginTop: 2,
  },
  metaStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.md,
    paddingTop: 4,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  metaText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    color: Palette.charcoal,
  },
  bottomBarWrapper: {
    backgroundColor: Palette.surface,
    borderTopWidth: 1,
    borderTopColor: Palette.border,
    paddingTop: Spacing.md,
    paddingHorizontal: Spacing.lg,
    alignItems: 'center',
  },
  bottomBarInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: Spacing.sm,
  },
  helperHint: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
    color: Palette.terracotta,
    textAlign: 'center',
  },
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    borderRadius: Radius.md,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: 9,
  },
  feedbackSuccess: {
    backgroundColor: Palette.forestGreenSoft,
    borderColor: Palette.forestGreen,
  },
  feedbackError: {
    backgroundColor: '#FBEAEA',
    borderColor: Palette.error,
  },
  feedbackInfo: {
    backgroundColor: Palette.terracottaSoft,
    borderColor: Palette.terracotta,
  },
  feedbackText: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    lineHeight: 17,
    color: Palette.charcoal,
  },
  addToCartButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    backgroundColor: Palette.terracotta,
    borderRadius: Radius.pill,
    minHeight: 50,
    paddingHorizontal: Spacing.xl,
  },
  addToCartButtonDisabled: {
    backgroundColor: Palette.textMuted,
    opacity: 0.75,
  },
  addToCartText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15.5,
    color: Palette.surface,
  },
  notFoundWrapper: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  notFoundCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.sm,
  },
  notFoundTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 20,
    color: Palette.charcoal,
    marginTop: Spacing.xs,
  },
  notFoundText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    lineHeight: 20,
    color: Palette.textSecondary,
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  returnButton: {
    backgroundColor: Palette.terracotta,
    paddingHorizontal: Spacing.xl,
    paddingVertical: 11,
    borderRadius: Radius.pill,
  },
  returnButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.surface,
  },
  pressed: {
    opacity: 0.85,
  },
});
