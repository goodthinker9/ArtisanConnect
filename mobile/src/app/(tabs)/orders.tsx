import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GuestSignInPanel } from '@/components/auth/GuestSignInPanel';
import { SafeImage } from '@/components/home/SafeImage';
import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';
import { OrderCard } from '@/components/orders/OrderCard';
import { OrderFilterTabs } from '@/components/orders/OrderFilterTabs';
import {
  CardShadow,
  FontFamilies,
  Palette,
  Radius,
  Spacing,
} from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';
import { useThemeColors } from '@/context/ThemeContext';
import { formatOrderError, listCustomerOrders } from '@/services/ordersApi';
import { CustomerOrderSummary, OrderPagination } from '@/types/order';
import {
  OrderStatusFilter,
  getOrderStatusMeta,
  mergeOrdersPage,
} from '@/utils/orderFormatting';

const ORDERS_PAGE_LIMIT = 15;
const EMPTY_ORDERS_CRAFT_IMAGE = require('../../../assets/images/crafts/netela.jpg');

export default function OrdersScreen() {
  const colors = useThemeColors();
  const { isAuthenticated, user, accessToken } = useAuth();

  const isGuest = !isAuthenticated || !user;
  const isNonCustomerRole = isAuthenticated && user !== null && user.role !== 'customer';
  const isActiveCustomer =
    isAuthenticated &&
    user?.role === 'customer' &&
    user?.account_status === 'active' &&
    Boolean(accessToken);
  const activeCustomerId = isActiveCustomer && user ? user.id : null;

  const [orders, setOrders] = useState<CustomerOrderSummary[]>([]);
  const [pagination, setPagination] = useState<OrderPagination>({
    page: 1,
    limit: ORDERS_PAGE_LIMIT,
    total: 0,
    total_pages: 0,
  });
  const [statusFilter, setStatusFilter] = useState<OrderStatusFilter>('all');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const accountEpochRef = useRef(0);
  const queryEpochRef = useRef(0);
  const ownerCustomerIdRef = useRef<string | null>(activeCustomerId);
  const accessTokenRef = useRef<string | null>(accessToken);
  const activeAbortRef = useRef<AbortController | null>(null);
  const loadingMoreRef = useRef(false);
  const hasLoadedOnceRef = useRef(false);
  const firstFocusSkippedRef = useRef(false);
  const queryParamsRef = useRef<{ status: OrderStatusFilter; search: string }>({
    status: 'all',
    search: '',
  });

  accessTokenRef.current = accessToken;
  queryParamsRef.current = { status: statusFilter, search: debouncedSearch };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      activeAbortRef.current?.abort();
    };
  }, []);

  // Debounce order reference search so typing doesn't fire redundant API requests.
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === debouncedSearch) return;
    const timer = setTimeout(() => {
      setDebouncedSearch(trimmed);
    }, 300);
    return () => clearTimeout(timer);
  }, [debouncedSearch, searchInput]);

  const fetchOrdersPage = useCallback(
    async (
      expectedCustomerId: string,
      page: number,
      mode: 'initial' | 'refresh' | 'loadMore',
      options?: {
        silent?: boolean;
        status?: OrderStatusFilter;
        search?: string;
      }
    ) => {
      const token = accessTokenRef.current;
      if (!token || ownerCustomerIdRef.current !== expectedCustomerId) return;

      if (mode === 'loadMore') {
        if (loadingMoreRef.current) return;
        loadingMoreRef.current = true;
        if (mountedRef.current) {
          setLoadingMore(true);
          setError(null);
        }
      } else {
        // Page-1 / filter / refresh supersedes any earlier list or loadMore request.
        queryEpochRef.current += 1;
        activeAbortRef.current?.abort();
        loadingMoreRef.current = false;
        if (mountedRef.current) {
          setLoadingMore(false);
          if (!options?.silent) {
            setError(null);
            if (mode === 'refresh') {
              setRefreshing(true);
            } else {
              setLoading(true);
            }
          }
        }
      }

      const controller = new AbortController();
      activeAbortRef.current = controller;
      const capturedAccountEpoch = accountEpochRef.current;
      const capturedQueryEpoch = queryEpochRef.current;
      const effectiveStatus = options?.status ?? queryParamsRef.current.status;
      const effectiveSearch = options?.search ?? queryParamsRef.current.search;

      try {
        const result = await listCustomerOrders(
          token,
          {
            status: effectiveStatus === 'all' ? undefined : effectiveStatus,
            search: effectiveSearch || undefined,
            page,
            limit: ORDERS_PAGE_LIMIT,
          },
          controller.signal
        );

        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          accountEpochRef.current !== capturedAccountEpoch ||
          queryEpochRef.current !== capturedQueryEpoch ||
          ownerCustomerIdRef.current !== expectedCustomerId
        ) {
          return;
        }

        hasLoadedOnceRef.current = true;
        setOrders((prev) => mergeOrdersPage(prev, result.orders, mode === 'loadMore'));
        setPagination(result.pagination);
        setError(null);
      } catch (err) {
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          accountEpochRef.current !== capturedAccountEpoch ||
          queryEpochRef.current !== capturedQueryEpoch ||
          ownerCustomerIdRef.current !== expectedCustomerId
        ) {
          return;
        }
        setError(formatOrderError(err));
      } finally {
        if (activeAbortRef.current === controller) {
          activeAbortRef.current = null;
        }
        if (
          mountedRef.current &&
          accountEpochRef.current === capturedAccountEpoch &&
          queryEpochRef.current === capturedQueryEpoch &&
          ownerCustomerIdRef.current === expectedCustomerId
        ) {
          if (mode === 'loadMore') {
            loadingMoreRef.current = false;
            setLoadingMore(false);
          } else {
            setLoading(false);
            setRefreshing(false);
          }
        }
      }
    },
    []
  );

  // Wipe order state immediately on logout, role change, or account switch.
  useEffect(() => {
    ownerCustomerIdRef.current = activeCustomerId;
    accountEpochRef.current += 1;
    queryEpochRef.current += 1;
    activeAbortRef.current?.abort();
    loadingMoreRef.current = false;
    hasLoadedOnceRef.current = false;
    firstFocusSkippedRef.current = false;

    setOrders([]);
    setPagination({ page: 1, limit: ORDERS_PAGE_LIMIT, total: 0, total_pages: 0 });
    setStatusFilter('all');
    setSearchInput('');
    setDebouncedSearch('');
    setLoading(false);
    setRefreshing(false);
    setLoadingMore(false);
    setError(null);
  }, [activeCustomerId]);

  // Fetch page 1 for initial customer load and whenever server filter/search changes.
  useEffect(() => {
    if (!activeCustomerId) return;
    void fetchOrdersPage(activeCustomerId, 1, hasLoadedOnceRef.current ? 'refresh' : 'initial', {
      status: statusFilter,
      search: debouncedSearch,
    });
  }, [activeCustomerId, debouncedSearch, fetchOrdersPage, statusFilter]);

  // Silently refresh when returning from Checkout or Order Details.
  useFocusEffect(
    useCallback(() => {
      if (!activeCustomerId) return;
      if (!firstFocusSkippedRef.current) {
        firstFocusSkippedRef.current = true;
        return;
      }
      if (!hasLoadedOnceRef.current) return;
      void fetchOrdersPage(activeCustomerId, 1, 'refresh', { silent: true });
    }, [activeCustomerId, fetchOrdersPage])
  );

  const hasActiveFilters = statusFilter !== 'all' || searchInput.trim().length > 0;
  const hasMorePages = pagination.page < pagination.total_pages;

  const handleResetFilters = () => {
    setStatusFilter('all');
    setSearchInput('');
    setDebouncedSearch('');
  };

  const handleSubmitSearch = () => {
    const trimmed = searchInput.trim();
    if (trimmed !== debouncedSearch) {
      setDebouncedSearch(trimmed);
    } else if (activeCustomerId) {
      void fetchOrdersPage(activeCustomerId, 1, 'refresh', {
        status: statusFilter,
        search: trimmed,
      });
    }
  };

  const handleRefresh = () => {
    if (!activeCustomerId) return;
    void fetchOrdersPage(activeCustomerId, 1, 'refresh');
  };

  const handleLoadMore = () => {
    if (!activeCustomerId || loading || refreshing || loadingMore || !hasMorePages) {
      return;
    }
    void fetchOrdersPage(activeCustomerId, pagination.page + 1, 'loadMore');
  };

  const handleOpenOrder = (orderId: string) => {
    router.push({
      pathname: '/order/[id]',
      params: { id: orderId },
    });
  };

  if (isGuest) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top']}>
        <View style={[styles.header, { backgroundColor: colors.background }]}>
          <View style={styles.headerTitleCol}>
            <Text style={[styles.headerTitle, { color: colors.text }]}>My Orders</Text>
            <Text style={[styles.headerSubtitle, { color: colors.textSecondary }]}>
              Sign in to view purchases and delivery progress
            </Text>
          </View>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>Account</Text>
          </View>
        </View>
        <TibebAccentStrip />
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.centeredScrollContent}
          showsVerticalScrollIndicator={false}>
          <View style={styles.innerColumn}>
            <GuestSignInPanel
              icon="receipt-outline"
              title="Sign In to View Orders"
              description="Order history and delivery tracking are saved to your customer account. Sign in to view your real orders."
            />
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (isNonCustomerRole) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top']}>
        <View style={[styles.header, { backgroundColor: colors.background }]}>
          <View style={styles.headerTitleCol}>
            <Text style={[styles.headerTitle, { color: colors.text }]}>My Orders</Text>
            <Text style={[styles.headerSubtitle, { color: colors.textSecondary }]}>Customer marketplace purchases</Text>
          </View>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>Customer Only</Text>
          </View>
        </View>
        <TibebAccentStrip />
        <View style={styles.centerWrapper}>
          <View style={[styles.statusCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
            <View style={styles.iconCircleInfo}>
              <Ionicons name="person-circle-outline" size={32} color={colors.secondaryAccent} />
            </View>
            <MiniTibebDivider />
            <Text style={[styles.statusTitle, { color: colors.text }]}>Customer Account Required</Text>
            <Text style={[styles.statusText, { color: colors.textSecondary }]}>
              Customer order history is available for customer accounts only.
            </Text>
            <Pressable
              onPress={() => router.replace('/explore')}
              style={({ pressed }) => [styles.primaryButton, { backgroundColor: colors.secondaryAccent }, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Browse Catalog">
              <Ionicons name="compass-outline" size={17} color={colors.background} />
              <Text style={[styles.primaryButtonText, { color: colors.background }]}>Browse Catalog</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.header}>
        <View style={styles.headerTitleCol}>
          <Text style={styles.headerTitle}>My Orders</Text>
          <Text style={[styles.headerSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>
            Purchases, delivery updates, and payment status
          </Text>
        </View>
        <View style={[styles.badge, { backgroundColor: colors.backgroundSelected }]}>
          <View style={[styles.badgeDot, { backgroundColor: colors.accent }]} />
          <Text style={[styles.badgeText, { color: colors.secondaryAccent }]}>
            {pagination.total} {pagination.total === 1 ? 'order' : 'orders'}
          </Text>
        </View>
      </View>
      <TibebAccentStrip />

      <View style={styles.controlsBlock}>
        <View style={styles.searchOuter}>
          <View
            style={[
              styles.searchShell,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
              searchFocused && [styles.searchShellFocused, { borderColor: colors.secondaryAccent }],
            ]}>
            <Ionicons
              name="search-outline"
              size={18}
              color={searchFocused ? colors.secondaryAccent : colors.textSecondary}
              style={styles.searchIcon}
            />
            <TextInput
              value={searchInput}
              onChangeText={setSearchInput}
              onSubmitEditing={handleSubmitSearch}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              placeholder="Search by order reference (e.g. AC-2026-...)"
              placeholderTextColor={colors.textSecondary}
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="characters"
              style={styles.searchInput}
              accessibilityLabel="Search orders by reference"
            />
            {searchInput.length > 0 ? (
              <Pressable
                onPress={() => {
                  setSearchInput('');
                  setDebouncedSearch('');
                }}
                hitSlop={10}
                style={styles.clearSearchButton}
                accessibilityRole="button"
                accessibilityLabel="Clear order search">
                <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
              </Pressable>
            ) : null}
          </View>
        </View>

        <OrderFilterTabs
          selectedFilter={statusFilter}
          onSelectFilter={setStatusFilter}
        />

        {hasActiveFilters ? (
          <View style={styles.filterMetaRow}>
            <Text style={[styles.filterMetaText, { color: colors.textSecondary }]} numberOfLines={1}>
              {statusFilter !== 'all'
                ? `${getOrderStatusMeta(statusFilter).label} · `
                : ''}
              {pagination.total} {pagination.total === 1 ? 'match' : 'matches'}
            </Text>
            <Pressable
              onPress={handleResetFilters}
              hitSlop={6}
              style={({ pressed }) => [styles.resetLinkBtn, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Clear all order filters">
              <Ionicons name="close-outline" size={14} color={colors.accent} />
              <Text style={[styles.resetLinkText, { color: colors.accent }]}>Clear Filters</Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      {loading && orders.length === 0 ? (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.skeletonListContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <View style={styles.loadingBanner}>
            <ActivityIndicator size="small" color={colors.secondaryAccent} />
            <Text style={[styles.loadingBannerText, { color: colors.textSecondary }]}>Loading your order history...</Text>
          </View>
          <OrderCardSkeleton />
          <OrderCardSkeleton />
          <OrderCardSkeleton />
        </ScrollView>
      ) : error && orders.length === 0 ? (
        <View style={styles.centerWrapper}>
          <View style={[styles.statusCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
            <View style={[styles.iconCircleError, { backgroundColor: colors.backgroundSelected }]}>
              <Ionicons name="cloud-offline-outline" size={32} color={colors.accent} />
            </View>
            <MiniTibebDivider />
            <Text style={[styles.statusTitle, { color: colors.text }]}>Could Not Load Orders</Text>
            <Text style={[styles.statusText, { color: colors.textSecondary }]}>{error}</Text>
            <Pressable
              onPress={() => {
                if (activeCustomerId) {
                  void fetchOrdersPage(activeCustomerId, 1, 'initial');
                }
              }}
              style={({ pressed }) => [styles.primaryButton, { backgroundColor: colors.secondaryAccent }, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Retry loading orders">
              <Ionicons name="refresh-outline" size={17} color={colors.background} />
              <Text style={[styles.primaryButtonText, { color: colors.background }]}>Try Again</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <FlatList
          data={orders}
          keyExtractor={(item) => item.id}
          style={styles.flex}
          contentContainerStyle={styles.listContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              colors={[colors.secondaryAccent, colors.accent]}
              tintColor={colors.secondaryAccent}
              progressBackgroundColor={colors.backgroundElement}
            />
          }
          ListHeaderComponent={
            error ? (
              <View style={[styles.inlineErrorBanner, { backgroundColor: colors.backgroundSelected, borderColor: colors.accent }]}>
                <Ionicons name="alert-circle-outline" size={17} color={colors.accent} />
                <Text style={[styles.inlineErrorText, { color: colors.accent }]}>{error}</Text>
                <Pressable
                  onPress={handleRefresh}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel="Retry refreshing orders">
                  <Text style={[styles.inlineRetryText, { color: colors.accent }]}>Retry</Text>
                </Pressable>
              </View>
            ) : undefined
          }
          renderItem={({ item }) => (
            <View style={styles.itemWrapper}>
              <OrderCard order={item} onPressViewDetails={handleOpenOrder} />
            </View>
          )}
          ListEmptyComponent={
            <View style={styles.innerColumn}>
              <View style={[styles.emptyCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
                {hasActiveFilters ? (
                  <View style={[styles.iconCircleEmpty, { backgroundColor: colors.backgroundSelected }]}>
                    <Ionicons
                      name="search-outline"
                      size={30}
                      color={colors.accent}
                    />
                  </View>
                ) : (
                  <View style={styles.emptyArtWrapper}>
                    <SafeImage
                      source={EMPTY_ORDERS_CRAFT_IMAGE}
                      alt="Handwoven Ethiopian netela craft"
                      style={[styles.emptyArtImage, { backgroundColor: colors.backgroundSelected, borderColor: colors.accent }]}
                      fallbackLabel="Crafts"
                    />
                    <View style={[styles.emptyArtBadge, { backgroundColor: colors.secondaryAccent }]}>
                      <Ionicons
                        name="receipt-outline"
                        size={14}
                        color={colors.background}
                      />
                    </View>
                  </View>
                )}
                <MiniTibebDivider />
                <Text style={[styles.statusTitle, { color: colors.text }]}>
                  {hasActiveFilters ? 'No Matching Orders' : 'No Orders Yet'}
                </Text>
                <Text style={[styles.statusText, { color: colors.textSecondary }]}>
                  {hasActiveFilters
                    ? 'No orders matched your selected status filter or reference search. Try adjusting your search or resetting filters.'
                    : 'Your handcrafted purchases from Ethiopian artisans will appear here once you place your first order.'}
                </Text>
                <Pressable
                  onPress={
                    hasActiveFilters ? handleResetFilters : () => router.navigate('/')
                  }
                  style={({ pressed }) => [styles.primaryButton, { backgroundColor: colors.secondaryAccent }, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel={
                    hasActiveFilters ? 'Clear Filters' : 'Browse Marketplace'
                  }>
                  <Ionicons
                    name={hasActiveFilters ? 'refresh-outline' : 'compass-outline'}
                    size={17}
                    color={colors.background}
                  />
                  <Text style={[styles.primaryButtonText, { color: colors.background }]}>
                    {hasActiveFilters ? 'Clear Filters' : 'Browse Marketplace'}
                  </Text>
                </Pressable>
              </View>
            </View>
          }
          ListFooterComponent={
            orders.length > 0 ? (
              <View style={styles.footerBlock}>
                <View style={styles.paginationSummaryPill}>
                  <Text style={[styles.paginationSummary, { color: colors.textSecondary }]}>
                    Showing {orders.length} of {pagination.total}{' '}
                    {pagination.total === 1 ? 'order' : 'orders'}
                  </Text>
                </View>

                {hasMorePages ? (
                  <Pressable
                    onPress={handleLoadMore}
                    disabled={loadingMore}
                    style={({ pressed }) => [
                      styles.loadMoreButton,
                      loadingMore && styles.disabled,
                      pressed && !loadingMore && styles.pressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: loadingMore, busy: loadingMore }}
                    accessibilityLabel="Load more orders">
                    {loadingMore ? (
                      <ActivityIndicator size="small" color={colors.secondaryAccent} />
                    ) : (
                      <>
                        <Text style={styles.loadMoreText}>Load More Orders</Text>
                        <Ionicons
                          name="chevron-down"
                          size={15}
                          color={colors.secondaryAccent}
                        />
                      </>
                    )}
                  </Pressable>
                ) : (
                  <Text style={[styles.endOfListText, { color: colors.textSecondary }]}>All orders loaded</Text>
                )}
              </View>
            ) : undefined
          }
        />
      )}
    </SafeAreaView>
  );
}

function MiniTibebDivider() {
  return (
    <View style={styles.miniTibebRow} accessibilityElementsHidden>
      <View style={[styles.miniTibebBar, { backgroundColor: Palette.forestGreen }]} />
      <View style={[styles.miniTibebBar, { backgroundColor: Palette.gold }]} />
      <View style={[styles.miniTibebBar, { backgroundColor: Palette.terracotta }]} />
    </View>
  );
}

function OrderCardSkeleton() {
  return (
    <View style={styles.skeletonCard}>
      <View style={styles.skeletonTopRow}>
        <View style={styles.skeletonCol}>
          <View style={[styles.skeletonLine, { width: 132, height: 14 }]} />
          <View style={[styles.skeletonLine, { width: 88, height: 11 }]} />
        </View>
        <View style={styles.skeletonBadge} />
      </View>

      <View style={styles.skeletonBodyBox}>
        <View style={styles.skeletonThumb} />
        <View style={styles.skeletonBodyCol}>
          <View style={[styles.skeletonLine, { width: '82%', height: 14 }]} />
          <View style={[styles.skeletonLine, { width: '54%', height: 12 }]} />
        </View>
      </View>

      <View style={styles.skeletonDivider} />

      <View style={styles.skeletonSummaryCol}>
        <View style={styles.skeletonSummaryRow}>
          <View style={[styles.skeletonLine, { width: 46, height: 13 }]} />
          <View style={[styles.skeletonLine, { width: 92, height: 15 }]} />
        </View>
        <View style={styles.skeletonSummaryRow}>
          <View style={[styles.skeletonLine, { width: 62, height: 11 }]} />
          <View style={[styles.skeletonLine, { width: 104, height: 11 }]} />
        </View>
        <View style={styles.skeletonSummaryRow}>
          <View style={[styles.skeletonLine, { width: 58, height: 11 }]} />
          <View style={[styles.skeletonLine, { width: 96, height: 11 }]} />
        </View>
      </View>

      <View style={styles.skeletonDivider} />

      <View style={styles.skeletonFooterRow}>
        <View style={[styles.skeletonLine, { width: 114, height: 13 }]} />
        <View style={styles.skeletonArrowCircle} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    width: '100%',
    backgroundColor: Palette.warmIvory,
  },
  flex: {
    flex: 1,
    width: '100%',
  },
  header: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  headerTitleCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  headerTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 23,
    color: Palette.charcoal,
  },
  headerSubtitle: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
    lineHeight: 17,
    color: Palette.textSecondary,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Palette.forestGreenSoft,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: Radius.pill,
  },
  badgeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Palette.gold,
  },
  badgeText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11.5,
    color: Palette.forestGreen,
  },
  controlsBlock: {
    width: '100%',
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.xs,
    gap: 2,
  },
  searchOuter: {
    width: '100%',
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.xs,
  },
  searchShell: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    paddingHorizontal: Spacing.md,
    minHeight: 46,
  },
  searchShellFocused: {
    borderColor: Palette.forestGreen,
  },
  searchIcon: {
    marginRight: Spacing.sm,
  },
  searchInput: {
    flex: 1,
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    color: Palette.charcoal,
    paddingVertical: Spacing.sm,
  },
  clearSearchButton: {
    paddingLeft: Spacing.xs,
  },
  filterMetaRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingTop: 2,
    gap: Spacing.sm,
  },
  filterMetaText: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
    color: Palette.textSecondary,
  },
  resetLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: Palette.terracottaSoft,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: Radius.pill,
  },
  resetLinkText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12,
    color: Palette.terracottaDark,
  },
  centeredScrollContent: {
    width: '100%',
    padding: Spacing.md,
    paddingBottom: Spacing.xl,
  },
  centerWrapper: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.md,
  },
  skeletonListContent: {
    width: '100%',
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xl,
    gap: Spacing.md,
  },
  loadingBanner: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.xs,
  },
  loadingBannerText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    color: Palette.textSecondary,
  },
  skeletonCard: {
    width: '100%',
    alignSelf: 'stretch',
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    borderTopWidth: 3,
    borderTopColor: Palette.surfaceMuted,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  skeletonTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  skeletonCol: {
    gap: 5,
  },
  skeletonLine: {
    borderRadius: Radius.sm,
    backgroundColor: Palette.surfaceMuted,
  },
  skeletonBadge: {
    width: 82,
    height: 24,
    borderRadius: Radius.pill,
    backgroundColor: Palette.surfaceMuted,
  },
  skeletonDivider: {
    height: 1,
    backgroundColor: Palette.border,
  },
  skeletonBodyBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: 2,
  },
  skeletonThumb: {
    width: 72,
    height: 72,
    borderRadius: Radius.md,
    backgroundColor: Palette.surfaceMuted,
  },
  skeletonBodyCol: {
    flex: 1,
    gap: 7,
  },
  skeletonSummaryCol: {
    backgroundColor: Palette.warmIvory,
    borderRadius: Radius.md,
    padding: Spacing.sm,
    gap: 6,
  },
  skeletonSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  skeletonFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  skeletonArrowCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: Palette.surfaceMuted,
  },
  listContent: {
    width: '100%',
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xl,
    gap: Spacing.md,
    flexGrow: 1,
  },
  itemWrapper: {
    width: '100%',
    alignSelf: 'stretch',
  },
  innerColumn: {
    width: '100%',
    alignSelf: 'stretch',
  },
  statusCard: {
    width: '100%',
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.sm,
    ...CardShadow,
  },
  emptyCard: {
    width: '100%',
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.sm,
    ...CardShadow,
  },
  iconCircleEmpty: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: Palette.terracottaSoft,
    borderWidth: 1.5,
    borderColor: '#E5CE9A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyArtWrapper: {
    position: 'relative',
    marginBottom: 2,
  },
  emptyArtImage: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 2,
    borderColor: Palette.gold,
    backgroundColor: Palette.warmIvory,
  },
  emptyArtBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: Palette.forestGreen,
    borderWidth: 2,
    borderColor: Palette.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCircleInfo: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: Palette.forestGreenSoft,
    borderWidth: 1.5,
    borderColor: '#C9DBD3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCircleError: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#FBEAEA',
    borderWidth: 1.5,
    borderColor: '#E9B9B9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniTibebRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginVertical: 2,
  },
  miniTibebBar: {
    width: 14,
    height: 3,
    borderRadius: 2,
  },
  statusTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 20,
    color: Palette.charcoal,
    textAlign: 'center',
  },
  statusText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    lineHeight: 20,
    color: Palette.textSecondary,
    textAlign: 'center',
    marginBottom: Spacing.xs,
  },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    backgroundColor: Palette.forestGreen,
    minHeight: 46,
    paddingHorizontal: Spacing.xl,
    paddingVertical: 11,
    borderRadius: Radius.pill,
  },
  primaryButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.surface,
  },
  inlineErrorBanner: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: '#FBEAEA',
    borderWidth: 1,
    borderColor: Palette.error,
    borderRadius: Radius.md,
    padding: Spacing.md,
    marginBottom: Spacing.xs,
  },
  inlineErrorText: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    color: Palette.error,
  },
  inlineRetryText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12.5,
    color: Palette.error,
    textDecorationLine: 'underline',
  },
  footerBlock: {
    width: '100%',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.md,
  },
  paginationSummaryPill: {
    backgroundColor: Palette.surfaceMuted,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  paginationSummary: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
    color: Palette.textSecondary,
  },
  loadMoreButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.forestGreen,
    borderRadius: Radius.pill,
    minHeight: 44,
    paddingHorizontal: Spacing.xl,
    paddingVertical: 10,
    minWidth: 180,
  },
  loadMoreText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.forestGreen,
  },
  endOfListText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    color: Palette.textMuted,
  },
  disabled: {
    opacity: 0.6,
  },
  pressed: {
    opacity: 0.85,
  },
});
