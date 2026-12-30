import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ProductArtisanCard,
  ProductArtisanCardData,
} from '@/components/product/ProductArtisanCard';
import { ProductDetailsHeader } from '@/components/product/ProductDetailsHeader';
import { ProductDetailsSpecs } from '@/components/product/ProductDetailsSpecs';
import {
  CatalogGalleryImage,
  ProductImageGallery,
} from '@/components/product/ProductImageGallery';
import { ProductQuantitySelector } from '@/components/product/ProductQuantitySelector';
import { ProductVariationSelector } from '@/components/product/ProductVariationSelector';
import { FontFamilies, MaxContentWidth, Palette, Radius, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import {
  CartProductVariationGroup,
  SelectedVariations,
  useCart,
} from '@/context/CartContext';
import { useFavorites } from '@/context/FavoritesContext';
import { formatEtbPrice } from '@/data/homeData';
import {
  ApiError,
  formatCatalogError,
  getPublicProduct,
  isValidUuid,
} from '@/services/productsApi';
import { MAX_CART_ITEM_QUANTITY } from '@/types/cart';
import { PublicProductDetail, PublicProductDetailVariant } from '@/types/product';

interface FeedbackState {
  tone: 'success' | 'info' | 'error';
  message: string;
}

function resolveInitialOptionSelections(
  product: PublicProductDetail
): SelectedVariations {
  const initial: SelectedVariations = {};
  const defaultVariant = product.default_variant ?? product.variants[0] ?? null;
  if (!defaultVariant || product.options.length === 0) {
    return initial;
  }

  const defaultValueSet = new Set(defaultVariant.option_value_ids);
  for (const option of product.options) {
    const matched = option.values.find((val) => defaultValueSet.has(val.id));
    if (matched) {
      initial[option.id] = matched.id;
    }
  }
  return initial;
}

function findMatchingVariant(
  product: PublicProductDetail,
  selectedOptionIds: SelectedVariations
): PublicProductDetailVariant | null {
  if (product.variants.length === 0) {
    return null;
  }

  if (product.options.length === 0) {
    return product.default_variant ?? product.variants[0] ?? null;
  }

  const selectedIds = product.options
    .map((opt) => selectedOptionIds[opt.id])
    .filter((id): id is string => Boolean(id));

  const missingRequired = product.options.some(
    (opt) => opt.is_required && !selectedOptionIds[opt.id]
  );
  if (missingRequired) {
    return null;
  }

  const selectedSet = new Set(selectedIds);
  const match = product.variants.find((variant) => {
    if (variant.option_value_ids.length !== selectedSet.size) {
      return false;
    }
    return variant.option_value_ids.every((id) => selectedSet.has(id));
  });

  return match ?? null;
}

export default function ProductDetailsScreen() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const productId = (Array.isArray(id) ? id[0] : id ?? '').trim();

  return <ProductDetailsContent key={productId} productId={productId} />;
}

function ProductDetailsContent({ productId }: { productId: string }) {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const { isAuthenticated, user } = useAuth();
  const { isFavorite, toggleFavorite } = useFavorites();
  const { totalQuantity, addToCart, getVariantQuantityInCart } = useCart();

  const [product, setProduct] = useState<PublicProductDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedVariations, setSelectedVariations] = useState<SelectedVariations>({});
  const [quantity, setQuantity] = useState(1);
  const [addingToCart, setAddingToCart] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  const mountedRef = useRef(true);
  const addingRef = useRef(false);
  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const loadProduct = useCallback(
    async (options?: { isRefresh?: boolean }) => {
      if (!isValidUuid(productId)) {
        if (mountedRef.current) {
          setProduct(null);
          setNotFound(true);
          setError('Invalid product identifier.');
          setLoading(false);
          setRefreshing(false);
        }
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const seq = ++requestSeqRef.current;

      if (options?.isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      setNotFound(false);

      try {
        const fetched = await getPublicProduct(productId, controller.signal);
        if (!mountedRef.current || seq !== requestSeqRef.current) {
          return;
        }
        setProduct(fetched);
        setSelectedVariations(resolveInitialOptionSelections(fetched));
        setQuantity(1);
      } catch (err) {
        if (
          controller.signal.aborted ||
          !mountedRef.current ||
          seq !== requestSeqRef.current
        ) {
          return;
        }
        setProduct(null);
        if (err instanceof ApiError && err.status === 404) {
          setNotFound(true);
          setError('This product is no longer published or does not exist.');
        } else {
          setError(formatCatalogError(err));
        }
      } finally {
        if (mountedRef.current && seq === requestSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [productId]
  );

  useEffect(() => {
    void loadProduct();
  }, [loadProduct]);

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

  const sortedImages = useMemo<CatalogGalleryImage[]>(() => {
    if (!product) return [];
    return [...product.images]
      .sort((a, b) => a.display_order - b.display_order)
      .map((img) => ({
        id: img.id,
        source: img.image_url,
        alt: img.alt_text || product.name,
      }));
  }, [product]);

  const sortedOptions = useMemo(() => {
    if (!product) return [];
    return [...product.options]
      .sort((a, b) => a.display_order - b.display_order)
      .map((opt) => ({
        ...opt,
        values: [...opt.values].sort((a, b) => a.display_order - b.display_order),
      }));
  }, [product]);

  const variationGroups = useMemo<CartProductVariationGroup[]>(() => {
    if (!product) return [];
    return sortedOptions.map((opt) => ({
      id: opt.id,
      name: opt.name,
      required: opt.is_required,
      options: opt.values.map((val) => {
        const hasAvailableVariant = product.variants.some(
          (variant) =>
            variant.is_available &&
            variant.stock_quantity > 0 &&
            variant.option_value_ids.includes(val.id)
        );
        return {
          id: val.id,
          label: val.value,
          available: hasAvailableVariant,
        };
      }),
    }));
  }, [product, sortedOptions]);

  const selectedVariant = useMemo(() => {
    if (!product) return null;
    return findMatchingVariant(product, selectedVariations);
  }, [product, selectedVariations]);

  useEffect(() => {
    if (!selectedVariant) {
      setQuantity(1);
      return;
    }
    setQuantity((prev) => {
      const cap = Math.min(selectedVariant.stock_quantity, MAX_CART_ITEM_QUANTITY);
      if (cap <= 0) return 1;
      return Math.min(Math.max(1, prev), cap);
    });
  }, [selectedVariant]);

  if (loading && !product) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
        <ProductDetailsHeader
          onPressBack={handleGoBack}
          isFavorite={false}
          onToggleFavorite={() => {}}
          cartCount={totalQuantity}
          onPressCart={handlePressCart}
        />

        <View style={styles.notFoundWrapper}>
          <View style={[styles.notFoundCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
            <ActivityIndicator size="large" color={colors.accent} />
            <Text style={[styles.notFoundTitle, { color: colors.text }]}>Loading Craft Details</Text>
            <Text style={[styles.notFoundText, { color: colors.textSecondary }]}>
              Fetching product details, images, and available variants...
            </Text>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  if (notFound || (error && !product) || !product) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
        <ProductDetailsHeader
          onPressBack={handleGoBack}
          isFavorite={false}
          onToggleFavorite={() => {}}
          cartCount={totalQuantity}
          onPressCart={handlePressCart}
        />

        <View style={styles.notFoundWrapper}>
          <View style={[styles.notFoundCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
            <Ionicons
              name={notFound ? 'search-outline' : 'cloud-offline-outline'}
              size={34}
              color={colors.accent}
            />
            <Text style={[styles.notFoundTitle, { color: colors.text }]}>
              {notFound ? 'Craft Not Found' : 'Could Not Load Product'}
            </Text>
            <Text style={[styles.notFoundText, { color: colors.textSecondary }]}>
              {error ?? 'We could not find a published craft matching this identifier.'}
            </Text>
            <View style={styles.errorActions}>
              {!notFound && isValidUuid(productId) ? (
                <Pressable
                  onPress={() => void loadProduct()}
                  style={({ pressed }) => [styles.returnButton, { backgroundColor: colors.accent }, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel="Retry loading product">
                  <Text style={[styles.returnButtonText, { color: colors.background }]}>Retry</Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => router.replace('/')}
                style={({ pressed }) => [
                  notFound ? [styles.returnButton, { backgroundColor: colors.accent }] : [styles.secondaryButton, { backgroundColor: colors.backgroundElement, borderColor: colors.border }],
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Return to Home screen">
                <Text
                  style={
                    notFound ? [styles.returnButtonText, { color: colors.background }] : [styles.secondaryButtonText, { color: colors.text }]
                  }>
                  Return to Home
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  const missingRequiredGroups = sortedOptions.filter(
    (opt) => opt.is_required && !selectedVariations[opt.id]
  );
  const effectiveStock = selectedVariant ? selectedVariant.stock_quantity : 0;
  const maxAddQuantity = Math.min(effectiveStock, MAX_CART_ITEM_QUANTITY);
  const isVariantAvailable = Boolean(
    selectedVariant && selectedVariant.is_available && selectedVariant.stock_quantity > 0
  );
  const isOutOfStock = selectedVariant !== null && effectiveStock <= 0;
  const isVariantDisabled =
    selectedVariant !== null && !selectedVariant.is_available;
  const isArtisanAcceptingOrders = product.artisan.is_accepting_orders;
  const isGuest = !isAuthenticated || !user;
  const isCustomer = isAuthenticated && user?.role === 'customer';
  const isNonCustomerRole = isAuthenticated && user !== null && user.role !== 'customer';
  const variantReadyForPurchase =
    missingRequiredGroups.length === 0 &&
    selectedVariant !== null &&
    isVariantAvailable &&
    isArtisanAcceptingOrders;
  const canPressPrimaryAction =
    !addingToCart && variantReadyForPurchase && (isCustomer || isGuest);
  const inCartQuantity = selectedVariant
    ? getVariantQuantityInCart(selectedVariant.id)
    : 0;

  const displayedPrice = selectedVariant
    ? selectedVariant.price_etb
    : product.base_price_etb;
  const favorite = isFavorite(product.id);

  const artisanCardData: ProductArtisanCardData = {
    id: product.artisan.id,
    businessName: product.artisan.business_name,
    craftSpecialty: product.artisan.craft_specialty,
    location: `${product.artisan.city}, ${product.artisan.region}`,
    bio: product.artisan.bio,
    portrait: product.artisan.profile_image_url,
    isAcceptingOrders: product.artisan.is_accepting_orders,
  };

  const handleSelectVariation = (optionId: string, optionValueId: string) => {
    setSelectedVariations((prev) => ({
      ...prev,
      [optionId]: optionValueId,
    }));
    setFeedback(null);
  };

  const handleIncrement = () => {
    setQuantity((prev) => Math.min(Math.max(1, maxAddQuantity), prev + 1));
    setFeedback(null);
  };

  const handleDecrement = () => {
    setQuantity((prev) => Math.max(1, prev - 1));
    setFeedback(null);
  };

  const handlePressArtisanInfo = (selectedArtisan: ProductArtisanCardData) => {
    setFeedback({
      tone: 'info',
      message: selectedArtisan.bio
        ? `${selectedArtisan.businessName}: ${selectedArtisan.bio}`
        : `${selectedArtisan.businessName} — ${selectedArtisan.craftSpecialty} (${selectedArtisan.location}).`,
    });
  };

  const handleAddToCart = async () => {
    if (addingRef.current || addingToCart) return;

    if (isGuest) {
      router.push('/login');
      return;
    }

    if (isNonCustomerRole) {
      setFeedback({
        tone: 'info',
        message: 'Shopping cart actions require a customer account.',
      });
      return;
    }

    if (!isArtisanAcceptingOrders) {
      setFeedback({
        tone: 'error',
        message: 'This artisan is not currently accepting orders.',
      });
      return;
    }

    if (!selectedVariant) {
      setFeedback({
        tone: 'error',
        message: 'Please select an available variant combination.',
      });
      return;
    }

    addingRef.current = true;
    setAddingToCart(true);
    setFeedback(null);

    try {
      const result = await addToCart({
        product_variant_id: selectedVariant.id,
        quantity,
      });

      if (!mountedRef.current) return;
      setFeedback({
        tone: result.ok ? 'success' : 'error',
        message: result.message,
      });
    } finally {
      addingRef.current = false;
      if (mountedRef.current) {
        setAddingToCart(false);
      }
    }
  };

  const bottomPadding = Math.max(insets.bottom, Platform.OS === 'android' ? 12 : 10);

  let ctaLabel = 'Add to Cart';
  if (missingRequiredGroups.length > 0) {
    ctaLabel = 'Select Required Options';
  } else if (!selectedVariant || isVariantDisabled) {
    ctaLabel = 'Variant Unavailable';
  } else if (isOutOfStock) {
    ctaLabel = 'Out of Stock';
  } else if (!isArtisanAcceptingOrders) {
    ctaLabel = 'Workshop Paused';
  } else if (isGuest) {
    ctaLabel = 'Sign In to Add to Cart';
  } else if (isNonCustomerRole) {
    ctaLabel = 'Customer Account Required';
  } else if (addingToCart) {
    ctaLabel = 'Adding to Cart...';
  }

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top']}>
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
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void loadProduct({ isRefresh: true })}
            tintColor={colors.accent}
          />
        }>
        <View style={styles.innerColumn}>
          <ProductImageGallery images={sortedImages} productName={product.name} />

          <View style={styles.infoSection}>
            <View style={styles.badgesRow}>
              <View style={[styles.categoryPill, { backgroundColor: colors.backgroundSelected }]}>
                <Text style={[styles.categoryPillText, { color: colors.accent }]}>{product.category.name}</Text>
              </View>

              {product.is_handmade ? (
                <View style={[styles.handmadePill, { backgroundColor: colors.backgroundSelected }]}>
                  <Ionicons
                    name="sparkles-outline"
                    size={13}
                    color={colors.secondaryAccent}
                  />
                  <Text style={[styles.handmadePillText, { color: colors.secondaryAccent }]}>Handmade in Ethiopia</Text>
                </View>
              ) : null}
            </View>

            <Text style={[styles.productName, { color: colors.text }]}>{product.name}</Text>

            <View style={styles.priceRow}>
              <Text style={[styles.price, { color: colors.secondaryAccent }]}>{formatEtbPrice(displayedPrice)}</Text>
              <View
                style={[
                  styles.stockBadge,
                  isVariantAvailable ? [styles.stockBadgeIn, { backgroundColor: colors.backgroundSelected }] : [styles.stockBadgeOut, { backgroundColor: colors.backgroundSelected }],
                ]}>
                <Text
                  style={[
                    styles.stockBadgeText,
                    isVariantAvailable
                      ? [styles.stockBadgeTextIn, { color: colors.secondaryAccent }]
                      : [styles.stockBadgeTextOut, { color: colors.accent }],
                  ]}>
                  {!selectedVariant
                    ? missingRequiredGroups.length > 0
                      ? 'Select options'
                      : 'Unavailable'
                    : isVariantDisabled
                      ? 'Unavailable'
                      : isOutOfStock
                        ? 'Out of stock'
                        : `${effectiveStock} in stock`}
                </Text>
              </View>
            </View>

            {selectedVariant && selectedVariant.title !== 'Standard' ? (
              <Text style={[styles.variantSubtitle, { color: colors.textSecondary }]}>
                Selected variant: {selectedVariant.title}
              </Text>
            ) : null}

            <Text style={[styles.summaryDescription, { color: colors.textSecondary }]}>{product.description}</Text>

            <View style={styles.metaStrip}>
              <View style={styles.metaItem}>
                <Ionicons name="person-outline" size={14} color={colors.textSecondary} />
                <Text style={[styles.metaText, { color: colors.textSecondary }]}>{product.artisan.business_name}</Text>
              </View>
              <View style={styles.metaItem}>
                <Ionicons name="location-outline" size={14} color={colors.textSecondary} />
                <Text style={[styles.metaText, { color: colors.textSecondary }]}>{product.origin_region}</Text>
              </View>
            </View>

            {!product.artisan.is_accepting_orders ? (
              <View style={[styles.pausedBanner, { backgroundColor: colors.backgroundSelected }]}>
                <Ionicons
                  name="pause-circle-outline"
                  size={16}
                  color={colors.accent}
                />
                <Text style={[styles.pausedBannerText, { color: colors.textSecondary }]}>
                  This workshop currently has new orders paused.
                </Text>
              </View>
            ) : null}
          </View>

          <ProductArtisanCard
            artisan={artisanCardData}
            onPressViewProfile={handlePressArtisanInfo}
          />

          <ProductVariationSelector
            groups={variationGroups}
            selectedVariations={selectedVariations}
            onSelectOption={handleSelectVariation}
            disabled={product.variants.length === 0}
          />

          <ProductQuantitySelector
            quantity={quantity}
            stockQuantity={isVariantAvailable ? effectiveStock : 0}
            onIncrement={handleIncrement}
            onDecrement={handleDecrement}
            disabled={addingToCart}
          />

          <ProductDetailsSpecs
            product={{
              description: product.description,
              materials: product.materials,
              craftsmanship: product.craftsmanship,
              origin: product.origin_region,
              specifications: product.specifications,
            }}
          />
        </View>
      </ScrollView>

      <View style={[styles.bottomBarWrapper, { backgroundColor: colors.backgroundElement, borderTopColor: colors.border, paddingBottom: bottomPadding }]}>
        <View style={styles.bottomBarInner}>
          {feedback ? (
            <View
              style={[
                styles.feedbackBanner,
                { backgroundColor: colors.backgroundSelected, borderColor: colors.border },
                feedback.tone === 'success' && [styles.feedbackSuccess, { backgroundColor: colors.backgroundSelected, borderColor: colors.secondaryAccent }],
                feedback.tone === 'error' && [styles.feedbackError, { backgroundColor: colors.backgroundSelected, borderColor: colors.accent }],
                feedback.tone === 'info' && [styles.feedbackInfo, { backgroundColor: colors.backgroundSelected, borderColor: colors.accent }],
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
                    ? colors.secondaryAccent
                    : feedback.tone === 'error'
                      ? colors.accent
                      : colors.textSecondary
                }
              />
              <Text style={[styles.feedbackText, { color: colors.text }]}>{feedback.message}</Text>
            </View>
          ) : missingRequiredGroups.length > 0 ? (
            <Text style={[styles.helperHint, { color: colors.accent }]}>
              Select required options:{' '}
              {missingRequiredGroups.map((group) => group.name).join(', ')}
            </Text>
          ) : isNonCustomerRole ? (
            <Text style={[styles.helperHint, { color: colors.accent }]}>
              Shopping cart actions require a customer account.
            </Text>
          ) : isGuest && variantReadyForPurchase ? (
            <Text style={[styles.helperHint, { color: colors.accent }]}>
              Sign in with a customer account to save items in your cart.
            </Text>
          ) : inCartQuantity > 0 ? (
            <Text style={[styles.helperHint, { color: colors.accent }]}>
              Already in cart: {inCartQuantity}
            </Text>
          ) : null}

          <Pressable
            disabled={!canPressPrimaryAction}
            onPress={() => void handleAddToCart()}
            style={({ pressed }) => [
              styles.addToCartButton,
              { backgroundColor: colors.accent },
              !canPressPrimaryAction && [styles.addToCartButtonDisabled, { backgroundColor: colors.textSecondary }],
              pressed && canPressPrimaryAction && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canPressPrimaryAction, busy: addingToCart }}
            accessibilityLabel={ctaLabel}>
            {addingToCart ? (
              <ActivityIndicator size="small" color={colors.background} />
            ) : (
              <Ionicons
                name={
                  isGuest && variantReadyForPurchase
                    ? 'log-in-outline'
                    : canPressPrimaryAction
                      ? 'bag-add-outline'
                      : 'close-circle-outline'
                }
                size={20}
                color={colors.background}
              />
            )}
            <Text style={[styles.addToCartText, { color: colors.background }]}>{ctaLabel}</Text>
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
    gap: 4,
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
    lineHeight: 31,
    color: Palette.charcoal,
    marginTop: 2,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  price: {
    fontFamily: FontFamilies.bodyBold,
    fontSize: 22,
    color: Palette.forestGreen,
  },
  variantSubtitle: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    color: Palette.textSecondary,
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
    fontSize: 12,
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
    gap: 4,
  },
  metaText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    color: Palette.textSecondary,
  },
  pausedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    backgroundColor: Palette.terracottaSoft,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    marginTop: 4,
  },
  pausedBannerText: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    color: Palette.terracottaDark,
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
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  feedbackSuccess: {
    backgroundColor: Palette.forestGreenSoft,
    borderColor: Palette.forestGreen,
  },
  feedbackError: {
    backgroundColor: Palette.terracottaSoft,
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
    color: Palette.charcoal,
  },
  addToCartButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    backgroundColor: Palette.terracotta,
    borderRadius: Radius.pill,
    minHeight: 52,
    width: '100%',
    paddingHorizontal: Spacing.xl,
  },
  addToCartButtonDisabled: {
    backgroundColor: Palette.textMuted,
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
    padding: Spacing.xl,
  },
  notFoundCard: {
    width: '100%',
    maxWidth: 400,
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
    textAlign: 'center',
  },
  notFoundText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    lineHeight: 20,
    color: Palette.textSecondary,
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  errorActions: {
    flexDirection: 'row',
    gap: Spacing.sm,
    flexWrap: 'wrap',
    justifyContent: 'center',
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
  secondaryButton: {
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
    paddingHorizontal: Spacing.xl,
    paddingVertical: 11,
    borderRadius: Radius.pill,
  },
  secondaryButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.charcoal,
  },
  pressed: {
    opacity: 0.85,
  },
});
