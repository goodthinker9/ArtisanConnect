import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AuthButton } from '@/components/auth/AuthButton';
import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';
import { OrderStatusBadge } from '@/components/orders/OrderStatusBadge';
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
import { ApiError, ApiNetworkError } from '@/lib/api';
import { listArtisanOrders } from '@/services/artisanOrdersApi';
import { isEligibleArtisanShopUser } from '@/services/artisanProductsApi';
import { ArtisanOrderSummary } from '@/types/artisanOrder';
import { humanizeCodeLabel } from '@/utils/orderFormatting';
import { formatOrderDate } from '@/utils/orderFormatting';

const PAGE_SIZE = 20;

const ORDER_STATUSES = [
  'all',
  'pending',
  'confirmed',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
] as const;

const FULFILLMENT_STATUSES = [
  'all',
  'pending',
  'accepted',
  'preparing',
  'ready_for_shipment',
  'rejected',
  'cancelled',
  'fulfilled',
] as const;

type OrderStatusFilter = (typeof ORDER_STATUSES)[number];
type FulfillmentStatusFilter = (typeof FULFILLMENT_STATUSES)[number];

function formatError(error: unknown, fallback: string): string {
  if (error instanceof ApiNetworkError) {
    return 'Could not reach the ArtisanConnect server. Check your connection and try again.';
  }
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return 'Your session has expired. Sign in again and retry.';
    }
    if (error.status === 403) {
      return error.message || 'An active approved artisan account is required.';
    }
    return error.message || fallback;
  }
  return fallback;
}

function mergeUniqueOrders(
  existing: ArtisanOrderSummary[],
  incoming: ArtisanOrderSummary[]
): ArtisanOrderSummary[] {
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

export default function ArtisanOrdersScreen() {
  const { isAuthenticated, user, artisanProfile, accessToken } = useAuth();
  const { unreadCount } = useNotifications();
  const isShopEligible = isEligibleArtisanShopUser(user, artisanProfile);

  const colors = useThemeColors();
  const errorColor = (colors as { error?: string }).error ?? Palette.error;
  const unreadBadgeLabel = unreadCount > 99 ? '99+' : String(unreadCount);
  const notificationsLabel =
    unreadCount > 0 ? `Notifications, ${unreadBadgeLabel} unread` : 'Notifications';

  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const listEpochRef = useRef(0);
  const loadingRef = useRef(false);
  const refreshingRef = useRef(false);
  const loadingMoreRef = useRef(false);

  const [orders, setOrders] = useState<ArtisanOrderSummary[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] =
    useState<OrderStatusFilter>('all');
  const [fulfillmentStatusFilter, setFulfillmentStatusFilter] =
    useState<FulfillmentStatusFilter>('all');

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

  const loadOrders = useCallback(
    async (mode: 'initial' | 'refresh', pageToLoad = 1, append = false) => {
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
          setError('Your session is not available. Sign in again and retry.');
        }
        return;
      }

      if (mode === 'refresh') {
        if (refreshingRef.current || loadingRef.current) return;
        refreshingRef.current = true;
        setRefreshing(true);
      } else {
        if (loadingRef.current) return;
        loadingRef.current = true;
        if (!append) {
          setLoading(true);
        }
      }

      const seq = ++loadSeqRef.current;
      const epoch = ++listEpochRef.current;
      loadingMoreRef.current = false;
      setLoadingMore(false);

      setError(null);
      if (!append) {
        setLoadMoreError(null);
      }

      try {
        const result = await listArtisanOrders(accessToken, {
          page: pageToLoad,
          limit: PAGE_SIZE,
          ...(orderStatusFilter !== 'all'
            ? { order_status: orderStatusFilter as any }
            : {}),
          ...(fulfillmentStatusFilter !== 'all'
            ? { fulfillment_status: fulfillmentStatusFilter as any }
            : {}),
          ...(searchQuery ? { search: searchQuery } : {}),
        });

        if (!mountedRef.current || seq !== loadSeqRef.current || epoch !== listEpochRef.current) {
          return;
        }

        if (append) {
          setOrders((previous) => mergeUniqueOrders(previous, result.items));
        } else {
          setOrders(result.items);
        }
        setPage(result.page);
        setTotal(result.total);
        setTotalPages(
          result.limit > 0 ? Math.ceil(result.total / result.limit) : 0
        );
      } catch (loadError) {
        if (!mountedRef.current || seq !== loadSeqRef.current) {
          return;
        }
        const message = formatError(
          loadError,
          'Could not load your orders. Retry.'
        );
        if (append) {
          setLoadMoreError(message);
        } else {
          setError(message);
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
          if (!append) {
            setLoadingMore(false);
          }
        }
      }
    },
    [
      accessToken,
      isAuthenticated,
      isShopEligible,
      orderStatusFilter,
      fulfillmentStatusFilter,
      searchQuery,
    ]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearchQuery(searchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (!isAuthenticated || !isShopEligible) return;
    void loadOrders('initial', 1, false);
  }, [isAuthenticated, isShopEligible, loadOrders]);

  useFocusEffect(
    useCallback(() => {
      if (!isAuthenticated || !isShopEligible) {
        return undefined;
      }
      void loadOrders('initial', 1, false);
      return undefined;
    }, [isAuthenticated, isShopEligible, loadOrders])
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
      const result = await listArtisanOrders(accessToken, {
        page: nextPage,
        limit: PAGE_SIZE,
        ...(orderStatusFilter !== 'all'
          ? { order_status: orderStatusFilter as any }
          : {}),
        ...(fulfillmentStatusFilter !== 'all'
          ? { fulfillment_status: fulfillmentStatusFilter as any }
          : {}),
        ...(searchQuery ? { search: searchQuery } : {}),
      });

      if (!mountedRef.current || epoch !== listEpochRef.current) {
        return;
      }
      setOrders((previous) => mergeUniqueOrders(previous, result.items));
      setPage(result.page);
      setTotal(result.total);
      setTotalPages(
        result.limit > 0 ? Math.ceil(result.total / result.limit) : 0
      );
    } catch (loadError) {
      if (!mountedRef.current || epoch !== listEpochRef.current) {
        return;
      }
      setLoadMoreError(
        formatError(loadError, 'Could not load more orders. Try again.')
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
      <SafeAreaView
        testID="artisan-orders-screen"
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
          <Text style={[styles.topBarTitle, { color: colors.text }]}>
            Artisan Orders
          </Text>
          <View style={styles.iconSpacer} />
        </View>
        <View style={styles.restrictedWrapper}>
          <View
            style={[
              styles.restrictedCard,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            ]}>
            <Ionicons name="shield-outline" size={32} color={colors.accent} />
            <Text style={[styles.restrictedTitle, { color: colors.text }]}>
              Approved Artisan Access Required
            </Text>
            <Text style={[styles.restrictedBody, { color: colors.textSecondary }]}>
              Only active accounts with an approved artisan profile can view artisan orders.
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

  const canLoadMore = page < totalPages;
  const isBusy = loading || refreshing;

  return (
    <SafeAreaView
      testID="artisan-orders-screen"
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
          accessibilityLabel="Back to profile">
          <Ionicons name="chevron-back" size={22} color={colors.text} />
        </Pressable>
        <Text style={[styles.topBarTitle, { color: colors.text }]} numberOfLines={1}>
          Artisan Orders
        </Text>
        <View style={styles.topBarActions}>
          <Pressable
            testID="artisan-orders-notifications-button"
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
                testID="artisan-orders-notifications-badge"
                style={[styles.unreadBadge, { backgroundColor: colors.accent }]}>
                <Text style={styles.unreadBadgeText}>{unreadBadgeLabel}</Text>
              </View>
            ) : null}
          </Pressable>
          <Pressable
            onPress={() => void loadOrders('refresh', 1, false)}
            disabled={isBusy}
            style={({ pressed }) => [
              styles.iconButton,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
              isBusy && styles.iconButtonDisabled,
              pressed && !isBusy && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Refresh orders">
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
            enabled={!loading}
            onRefresh={() => void loadOrders('refresh', 1, false)}
            tintColor={colors.secondaryAccent}
            colors={[colors.secondaryAccent, colors.accent]}
          />
        }>
        <View style={styles.innerColumn}>
          <TibebAccentStrip />

          <View
            style={[
              styles.searchCard,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            ]}>
            <View style={styles.searchRow}>
              <Ionicons name="search-outline" size={18} color={colors.textSecondary} />
              <TextInput
                value={searchInput}
                onChangeText={setSearchInput}
                placeholder="Search by order reference"
                placeholderTextColor={colors.textSecondary}
                style={[styles.searchInput, { color: colors.text }]}
                returnKeyType="search"
                accessibilityLabel="Search orders by reference"
              />
              {searchInput ? (
                <Pressable
                  onPress={() => setSearchInput('')}
                  accessibilityRole="button"
                  accessibilityLabel="Clear search">
                  <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
                </Pressable>
              ) : null}
            </View>
          </View>

          <View style={styles.filterSection}>
            <Text style={[styles.filterLabel, { color: colors.textSecondary }]}>Order status</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterRow}>
              {ORDER_STATUSES.map((status) => {
                const selected = orderStatusFilter === status;
                return (
                  <Pressable
                    key={status}
                    onPress={() => setOrderStatusFilter(status)}
                    style={({ pressed }) => [
                      styles.filterChip,
                      { backgroundColor: colors.backgroundElement, borderColor: colors.border },
                      selected && styles.filterChipSelected,
                      selected && { backgroundColor: colors.backgroundSelected, borderColor: colors.secondaryAccent },
                      pressed && styles.pressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}>
                    <Text
                      style={[
                        styles.filterChipText,
                        { color: colors.textSecondary },
                        selected && styles.filterChipTextSelected,
                        selected && { color: colors.secondaryAccent },
                      ]}>
                      {status === 'all' ? 'All' : humanizeCodeLabel(status)}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          <View style={styles.filterSection}>
            <Text style={[styles.filterLabel, { color: colors.textSecondary }]}>Fulfillment status</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterRow}>
              {FULFILLMENT_STATUSES.map((status) => {
                const selected = fulfillmentStatusFilter === status;
                return (
                  <Pressable
                    key={status}
                    onPress={() => setFulfillmentStatusFilter(status)}
                    style={({ pressed }) => [
                      styles.filterChip,
                      { backgroundColor: colors.backgroundElement, borderColor: colors.border },
                      selected && styles.filterChipSelected,
                      selected && { backgroundColor: colors.backgroundSelected, borderColor: colors.secondaryAccent },
                      pressed && styles.pressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}>
                    <Text
                      style={[
                        styles.filterChipText,
                        { color: colors.textSecondary },
                        selected && styles.filterChipTextSelected,
                        selected && { color: colors.secondaryAccent },
                      ]}>
                      {status === 'all' ? 'All' : humanizeCodeLabel(status)}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          {loading ? (
            <View
              style={[
                styles.stateCard,
                { backgroundColor: colors.backgroundElement, borderColor: colors.border },
              ]}>
              <ActivityIndicator size="small" color={colors.secondaryAccent} />
              <Text style={[styles.stateSubtitle, { color: colors.textSecondary }]}>Loading your orders...</Text>
            </View>
          ) : error && orders.length === 0 ? (
            <View
              style={[
                styles.stateCard,
                { backgroundColor: colors.backgroundElement, borderColor: colors.border },
              ]}>
              <Ionicons name="alert-circle-outline" size={30} color={errorColor} />
              <Text style={[styles.stateTitle, { color: colors.text }]}>Could Not Load Orders</Text>
              <Text style={[styles.errorStateText, { color: errorColor }]}>{error}</Text>
              <AuthButton
                label="Retry"
                variant="secondary"
                onPress={() => void loadOrders('initial', 1, false)}
                accessibilityLabel="Retry loading orders"
              />
            </View>
          ) : orders.length === 0 ? (
            <View
              style={[
                styles.stateCard,
                { backgroundColor: colors.backgroundElement, borderColor: colors.border },
              ]}>
              <Ionicons name="receipt-outline" size={32} color={colors.textSecondary} />
              <Text style={[styles.stateTitle, { color: colors.text }]}>No orders found</Text>
              <Text style={[styles.stateSubtitle, { color: colors.textSecondary }]}>
                Orders containing your products will appear here.
              </Text>
            </View>
          ) : (
            <View style={styles.orderList}>
              {error ? (
                <View
                  style={[
                    styles.refreshErrorCard,
                    { backgroundColor: colors.backgroundElement, borderColor: colors.border },
                  ]}>
                  <Text style={[styles.inlineErrorText, { color: errorColor }]}>{error}</Text>
                  <AuthButton
                    label="Retry Refresh"
                    variant="secondary"
                    onPress={() => void loadOrders('refresh', 1, false)}
                    accessibilityLabel="Retry refreshing orders"
                  />
                </View>
              ) : null}

              {orders.map((order) => (
                <View
                  key={order.id}
                  style={[
                    styles.orderCard,
                    { backgroundColor: colors.backgroundElement, borderColor: colors.border },
                  ]}>
                  <Pressable
                    onPress={() => {
                      router.push({
                        pathname: '/artisan/orders/[id]',
                        params: { id: order.id },
                      });
                    }}
                    style={({ pressed }) => [
                      styles.cardPressable,
                      pressed && styles.pressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={`Order ${order.order_reference}`}>
                    <View style={styles.cardHeaderRow}>
                      <Text style={[styles.reference, { color: colors.text }]} numberOfLines={1}>
                        {order.order_reference}
                      </Text>
                      <OrderStatusBadge status={order.order_status} />
                    </View>

                    <View style={styles.metaRow}>
                      <Ionicons
                        name="calendar-outline"
                        size={13}
                        color={colors.textSecondary}
                      />
                      <Text style={[styles.metaText, { color: colors.textSecondary }]}>
                        Placed {formatOrderDate(order.placed_at)}
                      </Text>
                    </View>

                    <View style={styles.metaRow}>
                      <Ionicons
                        name="cube-outline"
                        size={13}
                        color={colors.textSecondary}
                      />
                      <Text style={[styles.metaText, { color: colors.textSecondary }]}>
                        {order.own_item_count}{' '}
                        {order.own_item_count === 1 ? 'item' : 'items'} in this
                        order
                      </Text>
                    </View>

                    {order.first_own_product_name ? (
                      <View style={styles.metaRow}>
                        <Ionicons
                          name="pricetag-outline"
                          size={13}
                          color={colors.textSecondary}
                        />
                        <Text style={[styles.metaText, { color: colors.textSecondary }]} numberOfLines={1}>
                          {order.first_own_product_name}
                        </Text>
                      </View>
                    ) : null}

                    {order.delivery_status ? (
                      <View style={styles.metaRow}>
                        <Ionicons
                          name="car-outline"
                          size={13}
                          color={colors.textSecondary}
                        />
                        <Text style={[styles.metaText, { color: colors.textSecondary }]}>
                          Delivery: {humanizeCodeLabel(order.delivery_status)}
                        </Text>
                      </View>
                    ) : null}

                    <View style={styles.detailHintRow}>
                      <Text style={[styles.detailHintText, { color: colors.textSecondary }]}>View details</Text>
                      <Ionicons
                        name="chevron-forward"
                        size={14}
                        color={colors.textSecondary}
                      />
                    </View>
                  </Pressable>
                </View>
              ))}

              <Text style={[styles.paginationSummary, { color: colors.textSecondary }]}>
                Showing {orders.length} of {total}{' '}
                {total === 1 ? 'order' : 'orders'} (Page {page} of{' '}
                {Math.max(totalPages, 1)})
              </Text>

              {loadMoreError ? (
                <View
                  style={[
                    styles.inlineErrorBanner,
                    { backgroundColor: colors.backgroundSelected, borderColor: colors.border },
                  ]}>
                  <Text style={[styles.inlineErrorText, { color: errorColor }]}>{loadMoreError}</Text>
                </View>
              ) : null}

              {canLoadMore ? (
                <AuthButton
                  label={loadingMore ? 'Loading...' : 'Load More Orders'}
                  variant="secondary"
                  onPress={() => void handleLoadMore()}
                  loading={loadingMore}
                  disabled={loadingMore || isBusy}
                  accessibilityLabel="Load more orders"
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
  searchCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.md,
    ...CardShadow,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  searchInput: {
    flex: 1,
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    color: Palette.charcoal,
    paddingVertical: 4,
  },
  filterSection: {
    gap: Spacing.sm,
  },
  filterLabel: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12.5,
    color: Palette.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  filterRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    paddingRight: Spacing.sm,
  },
  filterChip: {
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.surface,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.md,
    paddingVertical: 7,
  },
  filterChipSelected: {
    borderColor: Palette.forestGreen,
    backgroundColor: Palette.forestGreenSoft,
  },
  filterChipText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    color: Palette.textSecondary,
  },
  filterChipTextSelected: {
    color: Palette.forestGreen,
    fontFamily: FontFamilies.bodySemiBold,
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
  orderList: {
    gap: Spacing.md,
  },
  orderCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    borderTopWidth: 3,
    borderTopColor: Palette.gold,
    padding: Spacing.lg,
    gap: Spacing.sm,
    ...CardShadow,
  },
  cardPressable: {
    gap: Spacing.sm,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  reference: {
    flex: 1,
    flexShrink: 1,
    fontFamily: FontFamilies.bodyBold,
    fontSize: 15,
    color: Palette.charcoal,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metaText: {
    flex: 1,
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    color: Palette.textSecondary,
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
  paginationSummary: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
    color: Palette.textSecondary,
    textAlign: 'center',
    marginTop: Spacing.xs,
  },
  inlineErrorBanner: {
    backgroundColor: Palette.terracottaSoft,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.md,
  },
  inlineErrorText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 18,
    color: Palette.error,
  },
  refreshErrorCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
});
