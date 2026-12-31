import { Ionicons } from '@expo/vector-icons';
import { Href, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ProductImagesManager } from '@/components/artisan/ProductImagesManager';
import { ProductStatusBadge } from '@/components/artisan/ProductStatusBadge';
import { AuthButton } from '@/components/auth/AuthButton';
import { AuthTextField } from '@/components/auth/AuthTextField';
import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';
import {
  CardShadow,
  FontFamilies,
  MaxContentWidth,
  Palette,
  Radius,
  Spacing,
} from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';
import { useThemeColors } from '@/context/ThemeContext';
import { formatEtbPrice } from '@/data/homeData';
import { ApiError, ApiNetworkError } from '@/lib/api';
import {
  archiveArtisanProduct,
  getArtisanProduct,
  isEligibleArtisanShopUser,
  MAX_PRODUCT_STOCK_QUANTITY,
  submitArtisanProduct,
  updateArtisanProductStock,
} from '@/services/artisanProductsApi';
import { ArtisanProduct, ArtisanProductImage, ProductStatus } from '@/types/product';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WHOLE_NUMBER_REGEX = /^\d+$/;

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  try {
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return date.toDateString();
  }
}

function formatDetailError(error: unknown, fallback: string): string {
  if (error instanceof ApiNetworkError) {
    return 'Could not reach the ArtisanConnect server. Check your connection and try again.';
  }
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return 'Your session has expired. Sign in again and retry.';
    }
    if (error.status === 403) {
      return (
        error.message ||
        'An active approved artisan account is required to manage this product.'
      );
    }
    if (error.status === 404) {
      return 'This product was not found in your shop.';
    }
    return error.message || fallback;
  }
  return fallback;
}

function statusGuidance(status: ProductStatus): string | null {
  switch (status) {
    case 'pending':
      return 'Your product is currently under moderation review and is read-only until an administrator reviews it.';
    case 'archived':
      return 'This product is archived and is no longer active in selling or moderation flows.';
    case 'published':
      return 'This product is published. Archiving it will remove it from active selling flows.';
    default:
      return null;
  }
}

export default function ArtisanProductDetailScreen() {
  const { id, created } = useLocalSearchParams<{
    id?: string | string[];
    created?: string | string[];
  }>();
  const rawProductId = Array.isArray(id) ? id[0] : id;
  const productId = typeof rawProductId === 'string' ? rawProductId.trim() : '';
  const isValidProductId = UUID_REGEX.test(productId);
  const createdFlag = (Array.isArray(created) ? created[0] : created) === '1';

  const { isAuthenticated, user, artisanProfile, accessToken } = useAuth();
  const isShopEligible = isEligibleArtisanShopUser(user, artisanProfile);

  const colors = useThemeColors();
  const themeColors = colors as typeof colors & { error?: string };
  const errorColor = themeColors.error ?? Palette.error;

  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const mutationEpochRef = useRef(0);
  const loadingRef = useRef(false);
  const refreshingRef = useRef(false);
  const actingRef = useRef(false);
  const imageBusyRef = useRef(false);
  const savingStockRef = useRef(false);

  const [product, setProduct] = useState<ArtisanProduct | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadNotFound, setLoadNotFound] = useState(false);

  const [imageBusy, setImageBusy] = useState(false);
  const [acting, setActing] = useState<'submit' | 'archive' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [stockInput, setStockInput] = useState('');
  const [stockError, setStockError] = useState<string | null>(null);
  const [stockSuccess, setStockSuccess] = useState<string | null>(null);
  const [savingStock, setSavingStock] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      router.replace('/login');
    }
  }, [isAuthenticated]);

  const loadProduct = useCallback(
    async (mode: 'initial' | 'refresh') => {
      if (!isAuthenticated || !isShopEligible) {
        if (mountedRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
        return;
      }

      if (!isValidProductId) {
        if (mountedRef.current) {
          setProduct(null);
          setLoadNotFound(true);
          setLoadError('Invalid product identifier.');
          setLoading(false);
          setRefreshing(false);
        }
        return;
      }

      if (!accessToken) {
        if (mountedRef.current) {
          setLoading(false);
          setRefreshing(false);
          setLoadError('Your session is not available. Sign in again and retry.');
        }
        return;
      }

      if (mode === 'refresh') {
        if (refreshingRef.current || loadingRef.current || actingRef.current || savingStockRef.current) return;
        refreshingRef.current = true;
        setRefreshing(true);
      } else {
        if (loadingRef.current || actingRef.current || savingStockRef.current) return;
        loadingRef.current = true;
        setLoading(true);
      }

      const seq = ++loadSeqRef.current;
      const mutationEpoch = mutationEpochRef.current;

      setLoadError(null);
      setLoadNotFound(false);
      if (mode === 'initial') {
        setActionError(null);
        setStockError(null);
      }

      try {
        const loaded = await getArtisanProduct(accessToken, productId);
        if (
          !mountedRef.current ||
          seq !== loadSeqRef.current ||
          mutationEpoch !== mutationEpochRef.current ||
          actingRef.current ||
          savingStockRef.current
        ) {
          return;
        }
        setProduct(loaded);
        setStockInput(String(loaded.default_variant?.stock_quantity ?? 0));
        setStockError(null);
      } catch (error) {
        if (
          !mountedRef.current ||
          seq !== loadSeqRef.current ||
          mutationEpoch !== mutationEpochRef.current ||
          actingRef.current
        ) {
          return;
        }
        if (error instanceof ApiError && error.status === 404) {
          setLoadNotFound(true);
          setProduct(null);
        }
        setLoadError(formatDetailError(error, 'Could not load product details. Retry.'));
      } finally {
        if (mode === 'refresh') {
          refreshingRef.current = false;
        } else {
          loadingRef.current = false;
        }
        if (mountedRef.current && seq === loadSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [accessToken, isAuthenticated, isShopEligible, isValidProductId, productId]
  );

  useFocusEffect(
    useCallback(() => {
      if (!isAuthenticated || !isShopEligible) {
        return undefined;
      }
      setActionSuccess(null);
      setStockSuccess(null);
      void loadProduct('initial');
      return undefined;
    }, [isAuthenticated, isShopEligible, loadProduct])
  );

  const handleGoBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/artisan/products' as Href);
    }
  };

  const handleApplyServerImages = useCallback((nextImages: ArtisanProductImage[]) => {
    setProduct((prev) => (prev ? { ...prev, images: nextImages } : prev));
    setActionError(null);
  }, []);

  const handleImageBusyChange = useCallback((busy: boolean) => {
    imageBusyRef.current = busy;
    setImageBusy(busy);
  }, []);

  const refreshProductAfterImageChange = useCallback(async () => {
    if (!accessToken || !isValidProductId || actingRef.current) return;
    const seq = ++loadSeqRef.current;
    const mutationEpoch = mutationEpochRef.current;
    try {
      const refreshed = await getArtisanProduct(accessToken, productId);
      if (
        !mountedRef.current ||
        seq !== loadSeqRef.current ||
        mutationEpoch !== mutationEpochRef.current ||
        actingRef.current
      ) {
        return;
      }
      setProduct(refreshed);
      setLoadError(null);
    } catch {
      // Keep the server-confirmed images already applied by the image mutation.
    }
  }, [accessToken, isValidProductId, productId]);

  const handleSaveStock = async () => {
    if (
      savingStockRef.current ||
      savingStock ||
      actingRef.current ||
      acting !== null ||
      loadingRef.current ||
      refreshingRef.current ||
      imageBusyRef.current ||
      !product ||
      !product.default_variant
    ) {
      return;
    }

    if (!['draft', 'rejected', 'published'].includes(product.status)) {
      return;
    }

    Keyboard.dismiss();
    const trimmed = stockInput.trim();
    const parsed = Number(trimmed);
    if (!trimmed) {
      setStockError('Enter a stock quantity from 0 to 1,000,000.');
      setStockSuccess(null);
      return;
    }
    if (!WHOLE_NUMBER_REGEX.test(trimmed) || !Number.isSafeInteger(parsed) || parsed < 0) {
      setStockError('Stock quantity must be a whole number (0 or greater).');
      setStockSuccess(null);
      return;
    }
    if (parsed > MAX_PRODUCT_STOCK_QUANTITY) {
      setStockError('Stock quantity cannot exceed 1,000,000.');
      setStockSuccess(null);
      return;
    }
    if (parsed === product.default_variant.stock_quantity) {
      setStockError('Stock quantity is already set to this value.');
      setStockSuccess(null);
      return;
    }
    if (!accessToken) {
      setStockError('Your session is not available. Sign in again and retry.');
      setStockSuccess(null);
      return;
    }

    mutationEpochRef.current += 1;
    savingStockRef.current = true;
    setSavingStock(true);
    setStockError(null);
    setStockSuccess(null);

    try {
      const updated = await updateArtisanProductStock(accessToken, product.id, {
        stock_quantity: parsed,
      });
      if (!mountedRef.current) return;

      mutationEpochRef.current += 1;
      setProduct(updated.product);
      setStockInput(String(updated.product.default_variant?.stock_quantity ?? parsed));
      setLoadError(null);
      setStockSuccess('Stock quantity saved.');
    } catch (error) {
      if (!mountedRef.current) return;
      setStockError(
        formatDetailError(error, 'Could not update stock quantity. Try again.')
      );
    } finally {
      savingStockRef.current = false;
      if (mountedRef.current) {
        setSavingStock(false);
      }
    }
  };

  const handleSubmitForReview = async () => {
    if (
      actingRef.current ||
      acting !== null ||
      loadingRef.current ||
      refreshingRef.current ||
      imageBusyRef.current ||
      savingStockRef.current ||
      !product
    ) {
      return;
    }

    if (product.status !== 'draft' && product.status !== 'rejected') {
      return;
    }

    if ((product.images?.length ?? 0) === 0) {
      setActionError(
        'Upload at least one product photo before submitting this product for admin review.'
      );
      return;
    }

    if ((product.default_variant?.stock_quantity ?? 0) < 1) {
      setActionError(
        'Add at least 1 unit of stock before submitting this product for admin review.'
      );
      return;
    }

    if (!accessToken) {
      setActionError('Your session is not available. Sign in again and retry.');
      return;
    }

    const wasRejected = product.status === 'rejected';
    mutationEpochRef.current += 1;
    actingRef.current = true;
    setActing('submit');
    setActionError(null);
    setActionSuccess(null);

    try {
      const updated = await submitArtisanProduct(accessToken, product.id);
      if (!mountedRef.current) return;

      mutationEpochRef.current += 1;
      setProduct(updated);
      setLoadError(null);
      setActionSuccess(
        wasRejected
          ? 'Product resubmitted for moderation review.'
          : 'Product submitted for moderation review.'
      );
    } catch (error) {
      if (!mountedRef.current) return;
      setActionError(
        formatDetailError(error, 'Could not submit product for review. Try again.')
      );
    } finally {
      actingRef.current = false;
      if (mountedRef.current) {
        setActing(null);
      }
    }
  };

  const executeArchive = async () => {
    if (
      actingRef.current ||
      acting !== null ||
      loadingRef.current ||
      refreshingRef.current ||
      !product ||
      product.status !== 'published'
    ) {
      return;
    }

    if (!accessToken) {
      setActionError('Your session is not available. Sign in again and retry.');
      return;
    }

    mutationEpochRef.current += 1;
    actingRef.current = true;
    setActing('archive');
    setActionError(null);
    setActionSuccess(null);

    try {
      const updated = await archiveArtisanProduct(accessToken, product.id);
      if (!mountedRef.current) return;

      mutationEpochRef.current += 1;
      setProduct(updated);
      setLoadError(null);
      setActionSuccess('Product archived and removed from active selling flows.');
    } catch (error) {
      if (!mountedRef.current) return;
      setActionError(
        formatDetailError(error, 'Could not archive this product. Try again.')
      );
    } finally {
      actingRef.current = false;
      if (mountedRef.current) {
        setActing(null);
      }
    }
  };

  const handleConfirmArchive = () => {
    if (
      actingRef.current ||
      acting !== null ||
      loadingRef.current ||
      refreshingRef.current ||
      !product ||
      product.status !== 'published'
    ) {
      return;
    }

    Alert.alert(
      'Archive Product?',
      'Archiving removes this product from active selling flows. You can still view it in your archived shop records.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Archive',
          style: 'destructive',
          onPress: () => {
            void executeArchive();
          },
        },
      ]
    );
  };

  if (!isAuthenticated) {
    return null;
  }

  if (!isShopEligible) {
    return (
      <SafeAreaView
        testID="artisan-product-detail-screen"
        style={[styles.safeArea, { backgroundColor: colors.background }]}
        edges={['top']}>
        <View style={[styles.topBar, { backgroundColor: colors.background }]}>
          <Pressable
            onPress={handleGoBack}
            style={({ pressed }) => [
              styles.iconButton,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Go back">
            <Ionicons name="chevron-back" size={22} color={colors.text} />
          </Pressable>
          <Text style={[styles.topBarTitle, { color: colors.text }]}>Product Details</Text>
          <View style={styles.iconSpacer} />
        </View>
        <View style={styles.centeredWrapper}>
          <View
            style={[
              styles.stateCard,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            ]}>
            <Ionicons name="shield-outline" size={32} color={colors.accent} />
            <Text style={[styles.stateTitle, { color: colors.text }]}>
              Approved Artisan Access Required
            </Text>
            <Text style={[styles.stateBody, { color: colors.textSecondary }]}>
              Only active accounts with an approved artisan profile can view shop product details.
            </Text>
            <AuthButton
              label="Return to Profile"
              onPress={() => router.replace('/profile')}
              accessibilityLabel="Return to profile"
            />
          </View>
        </View>
      </SafeAreaView>
    );
  }

  const isBusy = loading || refreshing || acting !== null || imageBusy || savingStock;
  const uploadedImages = product?.images ?? [];
  const hasUploadedImages = uploadedImages.length > 0;
  const hasRequiredStock = (product?.default_variant?.stock_quantity ?? 0) >= 1;
  const canSubmitForReview = hasUploadedImages && hasRequiredStock;
  const canManageStock =
    product !== null &&
    product.default_variant !== null &&
    ['draft', 'rejected', 'published'].includes(product.status);
  const canEditAndSubmit =
    product !== null && (product.status === 'draft' || product.status === 'rejected');
  const canArchive = product !== null && product.status === 'published';
  const guidance = product ? statusGuidance(product.status) : null;

  return (
    <SafeAreaView
      testID="artisan-product-detail-screen"
      style={[styles.safeArea, { backgroundColor: colors.background }]}
      edges={['top']}>
      <View style={[styles.topBar, { backgroundColor: colors.background }]}>
        <Pressable
          onPress={handleGoBack}
          disabled={acting !== null}
          style={({ pressed }) => [
            styles.iconButton,
            { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            acting !== null && styles.disabled,
            pressed && acting === null && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Back to shop management">
          <Ionicons name="chevron-back" size={22} color={colors.text} />
        </Pressable>
        <Text style={[styles.topBarTitle, { color: colors.text }]}>
          Product Details
        </Text>
        <Pressable
          onPress={() => void loadProduct('refresh')}
          disabled={isBusy || !isValidProductId}
          style={({ pressed }) => [
            styles.iconButton,
            { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            (isBusy || !isValidProductId) && styles.disabled,
            pressed && !isBusy && isValidProductId && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Refresh product details">
          <Ionicons name="refresh-outline" size={20} color={colors.secondaryAccent} />
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            enabled={!loading && acting === null && !imageBusy && isValidProductId}
            onRefresh={() => void loadProduct('refresh')}
            tintColor={colors.secondaryAccent}
            colors={[colors.secondaryAccent, colors.accent]}
          />
        }>
        <View style={styles.innerColumn}>
          <TibebAccentStrip />

          {loading ? (
            <View
              style={[
                styles.stateCard,
                { backgroundColor: colors.backgroundElement, borderColor: colors.border },
              ]}>
              <ActivityIndicator size="small" color={colors.secondaryAccent} />
              <Text style={[styles.stateBody, { color: colors.textSecondary }]}>
                Loading product details...
              </Text>
            </View>
          ) : loadError && !product ? (
            <View
              style={[
                styles.stateCard,
                { backgroundColor: colors.backgroundElement, borderColor: colors.border },
              ]}>
              <Ionicons name="alert-circle-outline" size={30} color={errorColor} />
              <Text style={[styles.stateTitle, { color: colors.text }]}>
                Could Not Load Product
              </Text>
              <Text style={[styles.errorText, { color: errorColor }]}>{loadError}</Text>
              {!loadNotFound && isValidProductId ? (
                <AuthButton
                  label="Retry"
                  variant="secondary"
                  onPress={() => void loadProduct('initial')}
                  accessibilityLabel="Retry loading product details"
                />
              ) : null}
              <AuthButton
                label="Back to Shop"
                variant={loadNotFound || !isValidProductId ? 'primary' : 'secondary'}
                onPress={handleGoBack}
                accessibilityLabel="Back to shop management"
              />
            </View>
          ) : product ? (
            <>
              {loadError ? (
                <View
                  style={[
                    styles.inlineErrorCard,
                    { backgroundColor: colors.backgroundSelected, borderColor: colors.border },
                  ]}>
                  <Text style={[styles.inlineErrorText, { color: errorColor }]}>{loadError}</Text>
                  <AuthButton
                    label="Retry Refresh"
                    variant="secondary"
                    onPress={() => void loadProduct('refresh')}
                    disabled={isBusy}
                    accessibilityLabel="Retry refreshing product"
                  />
                </View>
              ) : null}

              {createdFlag && !hasUploadedImages && product.status === 'draft' ? (
                <View
                  style={[
                    styles.successBanner,
                    {
                      backgroundColor: colors.backgroundSelected,
                      borderColor: colors.secondaryAccent,
                    },
                  ]}>
                  <Ionicons
                    name="checkmark-circle"
                    size={18}
                    color={colors.secondaryAccent}
                  />
                  <Text style={[styles.successBannerText, { color: colors.secondaryAccent }]}>
                    Draft saved! Upload at least one product photo below before submitting for
                    admin review.
                  </Text>
                </View>
              ) : null}

              {actionSuccess ? (
                <View
                  style={[
                    styles.successBanner,
                    {
                      backgroundColor: colors.backgroundSelected,
                      borderColor: colors.secondaryAccent,
                    },
                  ]}>
                  <Ionicons
                    name="checkmark-circle"
                    size={18}
                    color={colors.secondaryAccent}
                  />
                  <Text style={[styles.successBannerText, { color: colors.secondaryAccent }]}>
                    {actionSuccess}
                  </Text>
                </View>
              ) : null}

              {actionError ? (
                <View
                  style={[
                    styles.inlineErrorCard,
                    { backgroundColor: colors.backgroundSelected, borderColor: colors.border },
                  ]}>
                  <Text style={[styles.inlineErrorText, { color: errorColor }]}>{actionError}</Text>
                </View>
              ) : null}

              {/* Product status & timestamps */}
              <View
                style={[
                  styles.card,
                  { backgroundColor: colors.backgroundElement, borderColor: colors.border },
                ]}>
                <View style={styles.statusHeader}>
                  <Text style={[styles.productName, { color: colors.text }]}>{product.name}</Text>
                  <ProductStatusBadge status={product.status} />
                </View>

                <View style={styles.metaList}>
                  <DetailRow
                    label="Created"
                    value={formatDateTime(product.created_at)}
                  />
                  <DetailRow
                    label="Last Updated"
                    value={formatDateTime(product.updated_at)}
                  />
                  {product.published_at ? (
                    <DetailRow
                      label="Published"
                      value={formatDateTime(product.published_at)}
                    />
                  ) : null}
                </View>

                {guidance ? (
                  <View
                    style={[
                      styles.guidanceBanner,
                      { backgroundColor: colors.background, borderColor: colors.border },
                    ]}>
                    <Text style={[styles.guidanceText, { color: colors.textSecondary }]}>
                      {guidance}
                    </Text>
                  </View>
                ) : null}

                {product.status === 'rejected' ? (
                  <View
                    style={[
                      styles.rejectionBanner,
                      { backgroundColor: colors.backgroundSelected, borderColor: colors.border },
                    ]}>
                    <View style={styles.rejectionHeader}>
                      <Ionicons name="alert-circle" size={17} color={errorColor} />
                      <Text style={[styles.rejectionTitle, { color: errorColor }]}>
                        Rejection Reason
                      </Text>
                    </View>
                    <Text style={[styles.rejectionText, { color: colors.text }]}>
                      {product.rejection_reason?.trim()
                        ? product.rejection_reason
                        : 'No specific rejection reason was provided by the reviewer.'}
                    </Text>
                  </View>
                ) : null}
              </View>

              {/* Product images */}
              <ProductImagesManager
                productId={product.id}
                productName={product.name}
                accessToken={accessToken}
                images={uploadedImages}
                editable={canEditAndSubmit}
                parentBusy={loading || refreshing || acting !== null}
                onApplyServerImages={handleApplyServerImages}
                onRefreshProduct={refreshProductAfterImageChange}
                onBusyChange={handleImageBusyChange}
              />

              {/* Product information */}
              <View
                style={[
                  styles.card,
                  { backgroundColor: colors.backgroundElement, borderColor: colors.border },
                ]}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>
                  Product Information
                </Text>

                <View style={styles.metaList}>
                  <DetailRow label="Category" value={product.category.name} />
                  <DetailRow
                    label="Base Price"
                    value={formatEtbPrice(product.base_price_etb)}
                    emphasize
                  />
                  <DetailRow label="Origin Region" value={product.origin_region} />
                  <DetailRow
                    label="Handmade"
                    value={product.is_handmade ? 'Yes, handmade' : 'No'}
                  />
                </View>

                <View style={styles.divider} />

                <View style={styles.textSection}>
                  <Text style={[styles.subLabel, { color: colors.text }]}>Description</Text>
                  <Text style={[styles.bodyCopy, { color: colors.text }]}>{product.description}</Text>
                </View>

                {product.craftsmanship?.trim() ? (
                  <View style={styles.textSection}>
                    <Text style={[styles.subLabel, { color: colors.text }]}>Craftsmanship</Text>
                    <Text style={[styles.bodyCopy, { color: colors.text }]}>{product.craftsmanship}</Text>
                  </View>
                ) : null}

                {product.materials.length > 0 ? (
                  <View style={styles.textSection}>
                    <Text style={[styles.subLabel, { color: colors.text }]}>Materials</Text>
                    <View style={styles.bulletList}>
                      {product.materials.map((item, idx) => (
                        <Text key={`${idx}-${item}`} style={[styles.bulletItem, { color: colors.text }]}>
                          • {item}
                        </Text>
                      ))}
                    </View>
                  </View>
                ) : null}

                {product.specifications.length > 0 ? (
                  <View style={styles.textSection}>
                    <Text style={[styles.subLabel, { color: colors.text }]}>Specifications</Text>
                    <View style={styles.bulletList}>
                      {product.specifications.map((item, idx) => (
                        <Text key={`${idx}-${item}`} style={[styles.bulletItem, { color: colors.text }]}>
                          • {item}
                        </Text>
                      ))}
                    </View>
                  </View>
                ) : null}
              </View>

              {/* Default variant (only when returned) */}
              {product.default_variant ? (
                <View
                  style={[
                    styles.card,
                    { backgroundColor: colors.backgroundElement, borderColor: colors.border },
                  ]}>
                  <View style={styles.sectionTitleRow}>
                    <Text style={[styles.sectionTitle, { color: colors.text }]}>
                      Default Variant & Stock
                    </Text>
                    <Text
                      style={[
                        styles.availabilityText,
                        (!product.default_variant.is_available ||
                          product.default_variant.stock_quantity <= 0) &&
                          styles.unavailableText,
                        {
                          color: product.default_variant.is_available
                            ? colors.secondaryAccent
                            : colors.textSecondary,
                        },
                      ]}>
                      {!product.default_variant.is_available
                        ? 'Unavailable'
                        : product.default_variant.stock_quantity > 0
                          ? 'In Stock'
                          : 'Out of Stock'}
                    </Text>
                  </View>
                  <View style={styles.metaList}>
                    <DetailRow
                      label="Variant"
                      value={product.default_variant.title}
                    />
                    <DetailRow
                      label="Price"
                      value={formatEtbPrice(product.default_variant.price_etb)}
                    />
                    <DetailRow
                      label="Current Stock"
                      value={String(product.default_variant.stock_quantity)}
                      emphasize
                    />
                  </View>

                  {canManageStock ? (
                    <>
                      <View style={styles.divider} />
                      <View style={styles.stockEditorSection}>
                        <AuthTextField
                          label={
                            product.status === 'published'
                              ? 'Restock Quantity'
                              : 'Update Stock Quantity'
                          }
                          value={stockInput}
                          onChangeText={(text) => {
                            setStockInput(text);
                            setStockError(null);
                            setStockSuccess(null);
                          }}
                          placeholder="0"
                          keyboardType="number-pad"
                          editable={!isBusy}
                          error={stockError ?? undefined}
                          helperText={
                            product.status === 'published'
                              ? 'Update inventory (0 to 1,000,000) without affecting your published status or product price.'
                              : 'Enter whole units (0 to 1,000,000). At least 1 unit is required before submitting for review.'
                          }
                        />

                        {stockSuccess ? (
                          <View
                            style={[
                              styles.stockSuccessBanner,
                              {
                                backgroundColor: colors.backgroundSelected,
                                borderColor: colors.secondaryAccent,
                              },
                            ]}>
                            <Ionicons
                              name="checkmark-circle"
                              size={16}
                              color={colors.secondaryAccent}
                            />
                            <Text
                              style={[
                                styles.stockSuccessText,
                                { color: colors.secondaryAccent },
                              ]}>
                              {stockSuccess}
                            </Text>
                          </View>
                        ) : null}

                        <Pressable
                          onPress={() => void handleSaveStock()}
                          disabled={isBusy}
                          style={({ pressed }) => [
                            styles.secondaryActionButton,
                            {
                              backgroundColor: colors.backgroundElement,
                              borderColor: colors.secondaryAccent,
                            },
                            isBusy && styles.disabled,
                            pressed && !isBusy && styles.pressed,
                          ]}
                          accessibilityRole="button"
                          accessibilityLabel="Save stock quantity"
                          accessibilityState={{ disabled: isBusy, busy: savingStock }}>
                          {savingStock ? (
                            <ActivityIndicator size="small" color={colors.secondaryAccent} />
                          ) : (
                            <View style={styles.buttonContent}>
                              <Ionicons
                                name="cube-outline"
                                size={18}
                                color={colors.secondaryAccent}
                              />
                              <Text
                                style={[
                                  styles.secondaryActionText,
                                  { color: colors.secondaryAccent },
                                ]}>
                                Save Stock
                              </Text>
                            </View>
                          )}
                        </Pressable>
                      </View>
                    </>
                  ) : null}
                </View>
              ) : null}

              {/* Deferred features notice */}
              <View
                style={[
                  styles.deferredCard,
                  { backgroundColor: colors.backgroundSelected, borderColor: colors.border },
                ]}>
                <Ionicons
                  name="information-circle-outline"
                  size={18}
                  color={colors.accent}
                  style={styles.deferredIcon}
                />
                <Text style={[styles.deferredText, { color: colors.textSecondary }]}>
                  Additional product options and multi-variant management are not available yet
                  and will be added in a later update.
                </Text>
              </View>

              {/* Lifecycle actions strictly per status table */}
              {canEditAndSubmit ? (
                <View style={styles.actionsCard}>
                  {!hasUploadedImages ? (
                    <View
                      style={[
                        styles.submitBlockedBanner,
                        { backgroundColor: colors.backgroundSelected, borderColor: colors.border },
                      ]}>
                      <Ionicons
                        name="images-outline"
                        size={17}
                        color={colors.accent}
                      />
                      <Text style={[styles.submitBlockedText, { color: colors.text }]}>
                        Upload at least 1 product image above before submitting for review.
                        Selecting a photo from your phone does not count until upload completes.
                      </Text>
                    </View>
                  ) : null}

                  {!hasRequiredStock ? (
                    <View
                      style={[
                        styles.submitBlockedBanner,
                        { backgroundColor: colors.backgroundSelected, borderColor: colors.border },
                      ]}>
                      <Ionicons
                        name="cube-outline"
                        size={17}
                        color={colors.accent}
                      />
                      <Text style={[styles.submitBlockedText, { color: colors.text }]}>
                        Add at least 1 unit of stock above (or via Edit Product) before
                        submitting this product for admin review.
                      </Text>
                    </View>
                  ) : null}

                  <Pressable
                    onPress={() =>
                      router.push({
                        pathname: '/artisan/products/[id]/edit',
                        params: { id: product.id },
                      } as Href)
                    }
                    disabled={isBusy}
                    style={({ pressed }) => [
                      styles.secondaryActionButton,
                      isBusy && styles.disabled,
                      pressed && !isBusy && styles.pressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Edit product">
                    <Ionicons
                      name="create-outline"
                      size={18}
                      color={colors.secondaryAccent}
                    />
                    <Text
                      style={[
                        styles.secondaryActionText,
                        { color: colors.secondaryAccent },
                      ]}>
                      Edit Product
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => void handleSubmitForReview()}
                    disabled={isBusy || !canSubmitForReview}
                    style={({ pressed }) => [
                      styles.primaryActionButton,
                      { backgroundColor: colors.secondaryAccent },
                      (isBusy || !canSubmitForReview) && styles.disabled,
                      pressed && !isBusy && canSubmitForReview && styles.pressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={
                      product.status === 'rejected'
                        ? 'Resubmit for review'
                        : 'Submit for review'
                    }
                    accessibilityState={{
                      disabled: isBusy || !canSubmitForReview,
                      busy: acting === 'submit',
                    }}>
                    {acting === 'submit' ? (
                      <ActivityIndicator size="small" color={colors.backgroundElement} />
                    ) : (
                      <View style={styles.buttonContent}>
                        <Ionicons
                          name="send-outline"
                          size={17}
                          color={colors.backgroundElement}
                        />
                        <Text style={[styles.primaryActionText, { color: colors.backgroundElement }]}>
                          {product.status === 'rejected'
                            ? 'Resubmit for Review'
                            : 'Submit for Review'}
                        </Text>
                      </View>
                    )}
                  </Pressable>
                </View>
              ) : null}

              {canArchive ? (
                <View style={styles.actionsCard}>
                  <Pressable
                    onPress={handleConfirmArchive}
                    disabled={isBusy}
                    style={({ pressed }) => [
                      styles.archiveActionButton,
                      { backgroundColor: colors.backgroundSelected, borderColor: errorColor },
                      isBusy && styles.disabled,
                      pressed && !isBusy && styles.pressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Archive product"
                    accessibilityState={{
                      disabled: isBusy,
                      busy: acting === 'archive',
                    }}>
                    {acting === 'archive' ? (
                      <ActivityIndicator size="small" color={errorColor} />
                    ) : (
                      <View style={styles.buttonContent}>
                        <Ionicons
                          name="archive-outline"
                          size={18}
                          color={errorColor}
                        />
                        <Text style={[styles.archiveActionText, { color: errorColor }]}>
                          Archive Product
                        </Text>
                      </View>
                    )}
                  </Pressable>
                </View>
              ) : null}
            </>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function DetailRow({
  label,
  value,
  emphasize = false,
}: {
  label: string;
  value: string;
  emphasize?: boolean;
}) {
  const colors = useThemeColors();
  const themeColors = colors as typeof colors & { error?: string };
  return (
    <View style={styles.detailRow}>
      <Text style={[styles.detailLabel, { color: colors.textSecondary }]}>{label}</Text>
      <Text
        style={[
          styles.detailValue,
          { color: colors.text },
          emphasize && styles.detailValueEmphasis,
          emphasize && { color: colors.accent },
        ]}
        selectable>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Palette.warmIvory,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: Palette.border,
    backgroundColor: Palette.warmIvory,
  },
  iconButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconSpacer: {
    width: 38,
    height: 38,
  },
  topBarTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 21,
    color: Palette.charcoal,
  },
  disabled: {
    opacity: 0.5,
  },
  pressed: {
    opacity: 0.82,
  },
  scrollContent: {
    alignItems: 'center',
    padding: Spacing.lg,
    paddingBottom: Spacing.xxl,
  },
  innerColumn: {
    width: '100%',
    maxWidth: Math.min(MaxContentWidth, 640),
    gap: Spacing.lg,
  },
  centeredWrapper: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  stateCard: {
    width: '100%',
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.md,
    ...CardShadow,
  },
  stateTitle: {
    fontFamily: FontFamilies.headingSemiBold,
    fontSize: 18,
    color: Palette.charcoal,
    textAlign: 'center',
  },
  stateBody: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    lineHeight: 20,
    color: Palette.textSecondary,
    textAlign: 'center',
  },
  errorText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    lineHeight: 20,
    color: Palette.error,
    textAlign: 'center',
  },
  inlineErrorCard: {
    backgroundColor: Palette.terracottaSoft,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  inlineErrorText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 18,
    color: Palette.error,
  },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Palette.forestGreenSoft,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.forestGreenSoft,
    padding: Spacing.md,
  },
  successBannerText: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13.5,
    lineHeight: 19,
    color: Palette.forestGreenDark,
  },
  card: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.lg,
    gap: Spacing.md,
    ...CardShadow,
  },
  statusHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  productName: {
    flex: 1,
    fontFamily: FontFamilies.headingBold,
    fontSize: 22,
    lineHeight: 28,
    color: Palette.charcoal,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  sectionTitle: {
    fontFamily: FontFamilies.headingSemiBold,
    fontSize: 17,
    color: Palette.charcoal,
  },
  availabilityText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12.5,
    color: Palette.forestGreen,
  },
  unavailableText: {
    color: Palette.textMuted,
  },
  metaList: {
    gap: Spacing.xs,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: Spacing.md,
    paddingVertical: 2,
  },
  detailLabel: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    color: Palette.textSecondary,
  },
  detailValue: {
    flex: 1,
    textAlign: 'right',
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13.5,
    color: Palette.charcoal,
  },
  detailValueEmphasis: {
    fontFamily: FontFamilies.bodyBold,
    fontSize: 15,
    color: Palette.terracottaDark,
  },
  divider: {
    height: 1,
    backgroundColor: Palette.border,
  },
  textSection: {
    gap: 4,
  },
  subLabel: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13,
    color: Palette.charcoal,
  },
  bodyCopy: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    lineHeight: 21,
    color: Palette.charcoal,
  },
  bulletList: {
    gap: 4,
  },
  bulletItem: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    lineHeight: 20,
    color: Palette.charcoal,
  },
  guidanceBanner: {
    backgroundColor: Palette.warmIvory,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.md,
  },
  guidanceText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 19,
    color: Palette.textSecondary,
  },
  rejectionBanner: {
    backgroundColor: Palette.terracottaSoft,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.md,
    gap: Spacing.xs,
  },
  rejectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  rejectionTitle: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.error,
  },
  rejectionText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    lineHeight: 20,
    color: Palette.charcoal,
  },
  deferredCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    backgroundColor: Palette.surfaceMuted,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.md,
  },
  deferredIcon: {
    marginTop: 1,
  },
  deferredText: {
    flex: 1,
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 18,
    color: Palette.textSecondary,
  },
  actionsCard: {
    gap: Spacing.sm,
  },
  submitBlockedBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.xs,
    backgroundColor: Palette.terracottaSoft,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.md,
  },
  submitBlockedText: {
    flex: 1,
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 19,
    color: Palette.charcoal,
  },
  primaryActionButton: {
    minHeight: 50,
    borderRadius: Radius.pill,
    backgroundColor: Palette.forestGreen,
    paddingHorizontal: Spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryActionText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15,
    color: Palette.surface,
  },
  secondaryActionButton: {
    minHeight: 50,
    borderRadius: Radius.pill,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.forestGreen,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.xl,
  },
  secondaryActionText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15,
    color: Palette.forestGreen,
  },
  archiveActionButton: {
    minHeight: 50,
    borderRadius: Radius.pill,
    backgroundColor: Palette.terracottaSoft,
    borderWidth: 1,
    borderColor: Palette.error,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.xl,
  },
  archiveActionText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15,
    color: Palette.error,
  },
  buttonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
  },
  stockEditorSection: {
    gap: Spacing.sm,
  },
  stockSuccessBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    backgroundColor: Palette.forestGreenSoft,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.forestGreenSoft,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  stockSuccessText: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    color: Palette.forestGreenDark,
  },
});
