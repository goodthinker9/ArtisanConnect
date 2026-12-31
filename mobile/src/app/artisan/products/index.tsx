import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Href, router, useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ProductStatusBadge } from '@/components/artisan/ProductStatusBadge';
import { AuthButton } from '@/components/auth/AuthButton';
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
import { useNotifications } from '@/context/NotificationsContext';
import { useThemeColors } from '@/context/ThemeContext';
import { formatEtbPrice } from '@/data/homeData';
import { ApiError, ApiNetworkError } from '@/lib/api';
import { getArtisanProfile, updateArtisanProfile } from '@/services/artisanApi';
import {
  isEligibleArtisanShopUser,
  listArtisanProducts,
} from '@/services/artisanProductsApi';
import { ArtisanProfile } from '@/types/artisan';
import { ArtisanProduct } from '@/types/product';

const PAGE_SIZE = 20;

function formatDashboardError(error: unknown, fallback: string): string {
  if (error instanceof ApiNetworkError) {
    return 'Could not reach the ArtisanConnect server. Check your connection and try again.';
  }
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return 'Your session has expired. Sign in again and retry.';
    }
    if (error.status === 403) {
      return error.message || 'An active approved artisan account is required to manage this shop.';
    }
    return error.message || fallback;
  }
  return fallback;
}

function mergeUniqueProducts(
  existing: ArtisanProduct[],
  incoming: ArtisanProduct[]
): ArtisanProduct[] {
  const seen = new Set(existing.map((item) => item.id));
  const merged = [...existing];
  for (const item of incoming) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

export default function ArtisanShopDashboardScreen() {
  const { isAuthenticated, user, artisanProfile, accessToken, refreshArtisanProfile } = useAuth();
  const { unreadCount } = useNotifications();
  const colors = useThemeColors();
  const themeColors = colors as typeof colors & { error?: string };
  const errorColor = themeColors.error ?? Palette.error;
  const isShopEligible = isEligibleArtisanShopUser(user, artisanProfile);
  const unreadBadgeLabel = unreadCount > 99 ? '99+' : String(unreadCount);
  const notificationsLabel =
    unreadCount > 0 ? `Notifications, ${unreadBadgeLabel} unread` : 'Notifications';

  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const listEpochRef = useRef(0);
  const profileEpochRef = useRef(0);
  const loadingRef = useRef(false);
  const refreshingRef = useRef(false);
  const loadingMoreRef = useRef(false);
  const togglingOrdersRef = useRef(false);

  const [shopProfile, setShopProfile] = useState<ArtisanProfile | null>(null);
  const [products, setProducts] = useState<ArtisanProduct[]>([]);
  const [page, setPage] = useState(1);
  const [totalProducts, setTotalProducts] = useState(0);
  const [totalPages, setTotalPages] = useState(0);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [savingAcceptingOrders, setSavingAcceptingOrders] = useState(false);

  const [profileError, setProfileError] = useState<string | null>(null);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [toggleError, setToggleError] = useState<string | null>(null);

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

  const loadDashboard = useCallback(
    async (mode: 'initial' | 'refresh') => {
      if (!isAuthenticated || !isShopEligible) {
        if (mountedRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
        return;
      }

      if (!accessToken) {
        if (mountedRef.current) {
          setLoading(false);
          setRefreshing(false);
          setProductsError('Your session is not available. Sign in again and retry.');
        }
        return;
      }

      if (mode === 'refresh') {
        if (refreshingRef.current || loadingRef.current || togglingOrdersRef.current) return;
        refreshingRef.current = true;
        setRefreshing(true);
      } else {
        if (loadingRef.current) return;
        loadingRef.current = true;
        setLoading(true);
      }

      const seq = ++loadSeqRef.current;
      const profileEpoch = profileEpochRef.current;
      listEpochRef.current += 1;
      loadingMoreRef.current = false;
      setLoadingMore(false);

      setProfileError(null);
      setProductsError(null);
      setLoadMoreError(null);

      try {
        const [profileResult, productsResult] = await Promise.allSettled([
          getArtisanProfile(accessToken),
          listArtisanProducts(accessToken, 1, PAGE_SIZE),
        ]);

        if (!mountedRef.current || seq !== loadSeqRef.current) {
          return;
        }

        if (profileEpoch === profileEpochRef.current && !togglingOrdersRef.current) {
          if (profileResult.status === 'fulfilled') {
            setShopProfile(profileResult.value);
          } else {
            setProfileError(
              formatDashboardError(
                profileResult.reason,
                'Could not refresh your shop settings. Pull down or tap Retry.'
              )
            );
          }
        }

        if (productsResult.status === 'fulfilled') {
          setProducts(productsResult.value.products);
          setPage(productsResult.value.pagination.page);
          setTotalProducts(productsResult.value.pagination.total);
          setTotalPages(productsResult.value.pagination.total_pages);
        } else {
          setProductsError(
            formatDashboardError(
              productsResult.reason,
              'Could not load your shop products. Retry.'
            )
          );
        }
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
    [accessToken, isAuthenticated, isShopEligible]
  );

  useFocusEffect(
    useCallback(() => {
      if (!isAuthenticated || !isShopEligible) {
        return undefined;
      }
      void loadDashboard('initial');
      return undefined;
    }, [isAuthenticated, isShopEligible, loadDashboard])
  );

  const handleLoadMore = async () => {
    if (
      loadingMoreRef.current ||
      loadingRef.current ||
      refreshingRef.current ||
      !accessToken ||
      page >= totalPages
    ) {
      return;
    }

    const nextPage = page + 1;
    const epoch = listEpochRef.current;

    loadingMoreRef.current = true;
    setLoadingMore(true);
    setLoadMoreError(null);

    try {
      const result = await listArtisanProducts(accessToken, nextPage, PAGE_SIZE);
      if (!mountedRef.current || epoch !== listEpochRef.current) {
        return;
      }
      setProducts((previous) => mergeUniqueProducts(previous, result.products));
      setPage(result.pagination.page);
      setTotalProducts(result.pagination.total);
      setTotalPages(result.pagination.total_pages);
    } catch (error) {
      if (!mountedRef.current || epoch !== listEpochRef.current) {
        return;
      }
      setLoadMoreError(
        formatDashboardError(error, 'Could not load more products. Try again.')
      );
    } finally {
      if (epoch === listEpochRef.current) {
        loadingMoreRef.current = false;
        if (mountedRef.current) {
          setLoadingMore(false);
        }
      }
    }
  };

  const handleToggleAcceptingOrders = async (nextValue: boolean) => {
    if (
      togglingOrdersRef.current ||
      savingAcceptingOrders ||
      loadingRef.current ||
      refreshingRef.current ||
      loading ||
      refreshing ||
      !accessToken
    ) {
      return;
    }

    const toggleEpoch = ++profileEpochRef.current;
    togglingOrdersRef.current = true;
    setSavingAcceptingOrders(true);
    setToggleError(null);

    try {
      const updated = await updateArtisanProfile(accessToken, {
        is_accepting_orders: nextValue,
      });
      if (!mountedRef.current) return;

      if (toggleEpoch === profileEpochRef.current) {
        profileEpochRef.current += 1;
        setShopProfile(updated);
        setProfileError(null);
      }
      await refreshArtisanProfile();
    } catch (error) {
      if (!mountedRef.current) return;
      setToggleError(
        formatDashboardError(
          error,
          'Could not update order availability. Your shop status was not changed.'
        )
      );
    } finally {
      togglingOrdersRef.current = false;
      if (mountedRef.current) {
        setSavingAcceptingOrders(false);
      }
    }
  };

  const handleGoBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/profile');
    }
  };

  if (!isAuthenticated) {
    return null;
  }

  if (!isShopEligible) {
    return (
      <SafeAreaView testID="artisan-products-screen" style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top']}>
        <View
          testID="artisan-products-restricted-top-bar"
          style={[styles.topBar, { backgroundColor: colors.background, borderBottomColor: colors.border }]}>
          <Pressable
            onPress={handleGoBack}
            style={({ pressed }) => [styles.iconButton, { backgroundColor: colors.backgroundElement, borderColor: colors.border }, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Go back">
            <Ionicons name="chevron-back" size={22} color={colors.text} />
          </Pressable>
          <Text style={[styles.topBarTitle, { color: colors.text }]}>Shop Management</Text>
          <View style={styles.iconSpacer} />
        </View>
        <View style={styles.restrictedWrapper}>
          <View style={[styles.restrictedCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
            <Ionicons name="shield-outline" size={32} color={colors.accent} />
            <Text style={[styles.restrictedTitle, { color: colors.text }]}>Approved Artisan Access Required</Text>
            <Text style={[styles.restrictedBody, { color: colors.textSecondary }]}>
              Only active accounts with an approved artisan profile can manage shop products.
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

  const businessName =
    shopProfile?.business_name ?? artisanProfile?.business_name ?? 'Artisan Shop';
  const craftSpecialty =
    shopProfile?.craft_specialty ?? artisanProfile?.craft_specialty ?? null;
  const shopLocation =
    shopProfile?.city && shopProfile?.region
      ? `${shopProfile.city}, ${shopProfile.region}`
      : null;
  const isAcceptingOrders =
    shopProfile?.is_accepting_orders ?? artisanProfile?.is_accepting_orders ?? false;
  const canLoadMore = page < totalPages;
  const isBusy = loading || refreshing;

  return (
    <SafeAreaView testID="artisan-products-screen" style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top']}>
      <View
        testID="artisan-products-top-bar"
        style={[styles.topBar, { backgroundColor: colors.background, borderBottomColor: colors.border }]}>
        <Pressable
          onPress={handleGoBack}
          style={({ pressed }) => [styles.iconButton, { backgroundColor: colors.backgroundElement, borderColor: colors.border }, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Back to profile">
          <Ionicons name="chevron-back" size={22} color={colors.text} />
        </Pressable>
        <Text style={[styles.topBarTitle, { color: colors.text }]} numberOfLines={1}>
          Shop Management
        </Text>
        <View style={styles.topBarActions}>
          <Pressable
            testID="artisan-products-notifications-button"
            onPress={() => router.push('/notifications')}
            style={({ pressed }) => [
              styles.iconButton,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={notificationsLabel}>
            <Ionicons name="notifications-outline" size={20} color={colors.text} />
            {unreadCount > 0 ? (
              <View
                testID="artisan-products-notifications-badge"
                style={[styles.unreadBadge, { backgroundColor: colors.accent }]}>
                <Text style={styles.unreadBadgeText}>{unreadBadgeLabel}</Text>
              </View>
            ) : null}
          </Pressable>
          <Pressable
            onPress={() => void loadDashboard('refresh')}
            disabled={isBusy || savingAcceptingOrders}
            style={({ pressed }) => [
              styles.iconButton,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
              (isBusy || savingAcceptingOrders) && styles.iconButtonDisabled,
              pressed && !isBusy && !savingAcceptingOrders && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Refresh shop dashboard">
            <Ionicons name="refresh-outline" size={20} color={colors.secondaryAccent} />
          </Pressable>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            enabled={!loading && !savingAcceptingOrders}
            onRefresh={() => void loadDashboard('refresh')}
            tintColor={colors.secondaryAccent}
            colors={[colors.secondaryAccent, colors.accent]}
          />
        }>
        <View style={styles.innerColumn}>
          <TibebAccentStrip />

          {/* Shop overview and accepting-orders control */}
          <View
            testID="artisan-shop-card"
            style={[styles.shopCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
            <View style={styles.shopHeaderRow}>
              <View style={styles.shopIdentity}>
                <Text style={[styles.shopOverline, { color: colors.accent }]}>Artisan Shop</Text>
                <Text style={[styles.shopName, { color: colors.text }]}>{businessName}</Text>
                {craftSpecialty ? (
                  <Text style={[styles.shopMeta, { color: colors.textSecondary }]}>{craftSpecialty}</Text>
                ) : null}
                {shopLocation ? (
                  <View style={styles.locationRow}>
                    <Ionicons
                      name="location-outline"
                      size={14}
                      color={colors.textSecondary}
                    />
                    <Text style={[styles.shopLocation, { color: colors.textSecondary }]}>{shopLocation}</Text>
                  </View>
                ) : null}
              </View>

              <View
                testID="artisan-approved-badge"
                style={[styles.approvedBadge, { backgroundColor: colors.backgroundSelected }]}>
                <Ionicons
                  name="checkmark-circle"
                  size={14}
                  color={colors.secondaryAccent}
                />
                <Text style={[styles.approvedBadgeText, { color: colors.secondaryAccent }]}>Approved</Text>
              </View>
            </View>

            {profileError ? (
              <View style={[styles.inlineErrorBanner, { backgroundColor: colors.backgroundSelected, borderColor: errorColor }]}>
                <Text style={[styles.inlineErrorText, { color: errorColor }]}>{profileError}</Text>
              </View>
            ) : null}

            <View style={[styles.divider, { backgroundColor: colors.border }]} />

            <View style={styles.toggleRow}>
              <View style={styles.toggleCopy}>
                <Text style={[styles.toggleTitle, { color: colors.text }]}>Accepting Orders</Text>
                <Text style={[styles.toggleSubtitle, { color: colors.textSecondary }]}>
                  {savingAcceptingOrders
                    ? 'Saving shop availability...'
                    : isAcceptingOrders
                      ? 'Your shop is currently open to receive new orders.'
                      : 'Orders are currently paused for your shop.'}
                </Text>
              </View>

              <View style={styles.toggleControl}>
                {savingAcceptingOrders ? (
                  <ActivityIndicator size="small" color={colors.secondaryAccent} />
                ) : null}
                <Switch
                  value={isAcceptingOrders}
                  onValueChange={(value) => void handleToggleAcceptingOrders(value)}
                  disabled={isBusy || savingAcceptingOrders || !accessToken}
                  trackColor={{ false: colors.border, true: colors.secondaryAccent }}
                  thumbColor={colors.backgroundElement}
                  accessibilityLabel="Accepting orders"
                  accessibilityState={{
                    checked: isAcceptingOrders,
                    disabled: isBusy || savingAcceptingOrders || !accessToken,
                  }}
                />
              </View>
            </View>

            {toggleError ? (
              <View
                testID="artisan-toggle-error-banner"
                style={[styles.inlineErrorBanner, { backgroundColor: colors.backgroundSelected, borderColor: errorColor }]}>
                <Text style={[styles.inlineErrorText, { color: errorColor }]}>{toggleError}</Text>
              </View>
            ) : null}
          </View>

          {/* Add Product CTA */}
          <AuthButton
            label="Add Product"
            onPress={() => router.push('/artisan/products/new' as Href)}
            icon="add-circle-outline"
            accessibilityLabel="Add product"
          />

          {/* Deferred capabilities notice */}
          <View
            testID="artisan-deferred-card"
            style={[styles.deferredCard, { backgroundColor: colors.backgroundSelected, borderColor: colors.border }]}>
            <Ionicons
              name="information-circle-outline"
              size={18}
              color={colors.accent}
              style={styles.deferredIcon}
            />
            <Text style={[styles.deferredText, { color: colors.textSecondary }]}>
              Manage default variant stock when creating, editing, or restocking products.
              Additional product options and multi-variant management will be added in a later
              update.
            </Text>
          </View>

          {/* My Products section */}
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>My Products</Text>
            {!loading && !productsError ? (
              <View
                testID="artisan-products-count-pill"
                style={[styles.countPill, { backgroundColor: colors.backgroundSelected }]}>
                <Text style={[styles.countPillText, { color: colors.secondaryAccent }]}>
                  {totalProducts} {totalProducts === 1 ? 'product' : 'products'}
                </Text>
              </View>
            ) : null}
          </View>

          {loading ? (
            <View
              testID="artisan-products-state-card"
              style={[styles.stateCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
              <ActivityIndicator size="small" color={colors.secondaryAccent} />
              <Text style={[styles.stateSubtitle, { color: colors.textSecondary }]}>Loading your shop products...</Text>
            </View>
          ) : productsError && products.length === 0 ? (
            <View
              testID="artisan-products-state-card"
              style={[styles.stateCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
              <Ionicons name="alert-circle-outline" size={30} color={errorColor} />
              <Text style={[styles.stateTitle, { color: colors.text }]}>Could Not Load Products</Text>
              <Text style={[styles.errorStateText, { color: errorColor }]}>{productsError}</Text>
              <AuthButton
                label="Retry"
                variant="secondary"
                onPress={() => void loadDashboard('initial')}
                accessibilityLabel="Retry loading products"
              />
            </View>
          ) : products.length === 0 ? (
            <View
              testID="artisan-products-state-card"
              style={[styles.stateCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
              <Ionicons name="cube-outline" size={32} color={colors.textSecondary} />
              <Text style={[styles.stateTitle, { color: colors.text }]}>No products in your shop yet</Text>
              <Text style={[styles.stateSubtitle, { color: colors.textSecondary }]}>
                Tap Add Product above to create your first draft product.
              </Text>
            </View>
          ) : (
            <View style={styles.productList}>
              {productsError ? (
                <View style={[styles.refreshErrorCard, { backgroundColor: colors.backgroundElement, borderColor: errorColor }]}>
                  <Text style={[styles.inlineErrorText, { color: errorColor }]}>{productsError}</Text>
                  <AuthButton
                    label="Retry Refresh"
                    variant="secondary"
                    onPress={() => void loadDashboard('refresh')}
                    accessibilityLabel="Retry refreshing products"
                  />
                </View>
              ) : null}

              {products.map((product) => {
                const uploadedImages = product.images ?? [];
                const primaryImage =
                  uploadedImages.find((img) => img.is_primary) ?? uploadedImages[0] ?? null;

                return (
                <View
                  key={product.id}
                  testID={`artisan-product-card-${product.id}`}
                  style={[styles.productCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
                  <Pressable
                    onPress={() =>
                      router.push({
                        pathname: '/artisan/products/[id]',
                        params: { id: product.id },
                      } as Href)
                    }
                    style={({ pressed }) => [
                      styles.cardDetailPressable,
                      pressed && styles.pressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={`View details for ${product.name}`}>
                    <View style={styles.productHeaderRow}>
                      {primaryImage?.image_url ? (
                        <Image
                          source={{ uri: primaryImage.image_url }}
                          style={[styles.productThumb, { backgroundColor: colors.backgroundSelected, borderColor: colors.border }]}
                          contentFit="cover"
                          transition={120}
                        />
                      ) : (
                        <View style={[styles.productThumbPlaceholder, { backgroundColor: colors.backgroundSelected, borderColor: colors.border }]}>
                          <Ionicons
                            name="image-outline"
                            size={18}
                            color={colors.textSecondary}
                          />
                        </View>
                      )}
                      <Text style={[styles.productName, { color: colors.text }]} numberOfLines={2}>
                        {product.name}
                      </Text>
                      <ProductStatusBadge status={product.status} />
                    </View>

                    <View style={styles.productMetaRow}>
                      <View style={styles.categoryTag}>
                        <Ionicons
                          name="pricetag-outline"
                          size={12}
                          color={colors.secondaryAccent}
                        />
                        <Text style={[styles.categoryText, { color: colors.secondaryAccent }]} numberOfLines={1}>
                          {product.category.name}
                        </Text>
                      </View>
                      <Text style={[styles.basePriceText, { color: colors.accent }]}>
                        {formatEtbPrice(product.base_price_etb)}
                      </Text>
                    </View>

                    {product.default_variant ? (
                      <View
                        testID={`artisan-product-variant-box-${product.id}`}
                        style={[styles.variantBox, { backgroundColor: colors.backgroundSelected, borderColor: colors.border }]}>
                        <View style={styles.variantHeader}>
                          <Text style={[styles.variantTitle, { color: colors.text }]} numberOfLines={1}>
                            Default variant: {product.default_variant.title}
                          </Text>
                          <Text
                            style={[
                              styles.variantAvailability,
                              { color: product.default_variant.is_available ? colors.secondaryAccent : colors.textSecondary },
                              !product.default_variant.is_available &&
                                styles.variantUnavailable,
                            ]}>
                            {product.default_variant.is_available
                              ? 'Available'
                              : 'Unavailable'}
                          </Text>
                        </View>
                        <View style={styles.variantStatsRow}>
                          <Text style={[styles.variantStatText, { color: colors.textSecondary }]}>
                            Price: {formatEtbPrice(product.default_variant.price_etb)}
                          </Text>
                          <Text style={[styles.variantStatText, { color: colors.textSecondary }]}>
                            Stock: {product.default_variant.stock_quantity}
                          </Text>
                        </View>
                      </View>
                    ) : null}

                    <View style={styles.detailHintRow}>
                      <Text style={[styles.detailHintText, { color: colors.textSecondary }]}>View Details</Text>
                      <Ionicons
                        name="chevron-forward"
                        size={14}
                        color={colors.textSecondary}
                      />
                    </View>
                  </Pressable>

                  {product.status === 'draft' || product.status === 'rejected' ? (
                    <View style={[styles.cardFooterRow, { borderTopColor: colors.border }]}>
                      <Pressable
                        onPress={() =>
                          router.push({
                            pathname: '/artisan/products/[id]/edit',
                            params: { id: product.id },
                          } as Href)
                        }
                        style={({ pressed }) => [
                          styles.editButton,
                          { backgroundColor: colors.backgroundSelected, borderColor: colors.secondaryAccent },
                          pressed && styles.pressed,
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel={`Edit ${product.name}`}>
                        <Ionicons
                          name="create-outline"
                          size={15}
                          color={colors.secondaryAccent}
                        />
                        <Text style={[styles.editButtonText, { color: colors.secondaryAccent }]}>Edit Product</Text>
                      </Pressable>
                    </View>
                  ) : null}
                </View>
                );
              })}

              <Text style={[styles.paginationSummary, { color: colors.textSecondary }]}>
                Showing {products.length} of {totalProducts}{' '}
                {totalProducts === 1 ? 'product' : 'products'} (Page {page} of{' '}
                {Math.max(totalPages, 1)})
              </Text>

              {loadMoreError ? (
                <View style={[styles.inlineErrorBanner, { backgroundColor: colors.backgroundSelected, borderColor: errorColor }]}>
                  <Text style={[styles.inlineErrorText, { color: errorColor }]}>{loadMoreError}</Text>
                </View>
              ) : null}

              {canLoadMore ? (
                <AuthButton
                  label={loadingMore ? 'Loading...' : 'Load More Products'}
                  variant="secondary"
                  onPress={() => void handleLoadMore()}
                  loading={loadingMore}
                  disabled={loadingMore || isBusy}
                  accessibilityLabel="Load more products"
                />
              ) : null}
            </View>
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
  iconButtonDisabled: {
    opacity: 0.5,
  },
  iconSpacer: {
    width: 38,
    height: 38,
  },
  topBarTitle: {
    flexShrink: 1,
    fontFamily: FontFamilies.headingBold,
    fontSize: 21,
    color: Palette.charcoal,
  },
  topBarActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  unreadBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadBadgeText: {
    fontFamily: FontFamilies.bodyBold,
    fontSize: 10,
    color: Palette.surface,
  },
  pressed: {
    opacity: 0.8,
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
  restrictedWrapper: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  restrictedCard: {
    width: '100%',
    maxWidth: 460,
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.md,
    ...CardShadow,
  },
  restrictedTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 20,
    color: Palette.charcoal,
    textAlign: 'center',
  },
  restrictedBody: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    lineHeight: 20,
    color: Palette.textSecondary,
    textAlign: 'center',
  },
  shopCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.lg,
    gap: Spacing.md,
    ...CardShadow,
  },
  shopHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  shopIdentity: {
    flex: 1,
    gap: 3,
  },
  shopOverline: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11.5,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: Palette.terracotta,
  },
  shopName: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 22,
    color: Palette.charcoal,
  },
  shopMeta: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13.5,
    color: Palette.textSecondary,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  shopLocation: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    color: Palette.textSecondary,
  },
  approvedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Palette.forestGreenSoft,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
  },
  approvedBadgeText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11.5,
    color: Palette.forestGreen,
  },
  divider: {
    height: 1,
    backgroundColor: Palette.border,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  toggleCopy: {
    flex: 1,
    gap: 3,
  },
  toggleTitle: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15,
    color: Palette.charcoal,
  },
  toggleSubtitle: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 18,
    color: Palette.textSecondary,
  },
  toggleControl: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  inlineErrorBanner: {
    backgroundColor: Palette.surfaceMuted,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.error,
    padding: Spacing.md,
  },
  inlineErrorText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 18,
    color: Palette.error,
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
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  sectionTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 20,
    color: Palette.charcoal,
  },
  countPill: {
    backgroundColor: Palette.forestGreenSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  countPillText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12,
    color: Palette.forestGreen,
  },
  stateCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.sm,
    ...CardShadow,
  },
  stateTitle: {
    fontFamily: FontFamilies.headingSemiBold,
    fontSize: 17,
    color: Palette.charcoal,
    textAlign: 'center',
  },
  stateSubtitle: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    lineHeight: 20,
    color: Palette.textSecondary,
    textAlign: 'center',
  },
  errorStateText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    lineHeight: 20,
    color: Palette.error,
    textAlign: 'center',
  },
  productList: {
    gap: Spacing.md,
  },
  refreshErrorCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.error,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  productCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.lg,
    gap: Spacing.sm,
    ...CardShadow,
  },
  cardDetailPressable: {
    gap: Spacing.sm,
  },
  detailHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 2,
    marginTop: 2,
  },
  detailHintText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    color: Palette.textSecondary,
  },
  productHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  productThumb: {
    width: 48,
    height: 48,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.warmIvory,
  },
  productThumbPlaceholder: {
    width: 48,
    height: 48,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.warmIvory,
    alignItems: 'center',
    justifyContent: 'center',
  },
  productName: {
    flex: 1,
    fontFamily: FontFamilies.headingSemiBold,
    fontSize: 17,
    lineHeight: 22,
    color: Palette.charcoal,
  },
  productMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  categoryTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 1,
  },
  categoryText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    color: Palette.forestGreen,
  },
  basePriceText: {
    fontFamily: FontFamilies.bodyBold,
    fontSize: 15,
    color: Palette.terracottaDark,
  },
  variantBox: {
    backgroundColor: Palette.warmIvory,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    gap: 4,
    marginTop: 2,
  },
  variantHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  variantTitle: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    color: Palette.charcoal,
  },
  variantAvailability: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11.5,
    color: Palette.forestGreen,
  },
  variantUnavailable: {
    color: Palette.textMuted,
  },
  variantStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  variantStatText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
    color: Palette.textSecondary,
  },
  cardFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Palette.border,
  },
  editButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Palette.forestGreenSoft,
    borderWidth: 1,
    borderColor: Palette.forestGreen,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.md,
    paddingVertical: 7,
  },
  editButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12.5,
    color: Palette.forestGreen,
  },
  paginationSummary: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
    color: Palette.textSecondary,
    textAlign: 'center',
    marginTop: Spacing.xs,
  },
});
