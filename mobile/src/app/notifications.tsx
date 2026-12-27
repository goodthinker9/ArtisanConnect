import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GuestSignInPanel } from '@/components/auth/GuestSignInPanel';
import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';
import {
  CardShadow,
  FontFamilies,
  Palette,
  Radius,
  Spacing,
} from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';
import { useNotifications } from '@/context/NotificationsContext';
import { listCustomerOrders } from '@/services/ordersApi';
import { NotificationRecord } from '@/types/notification';
import { UserRole } from '@/types/auth';
import { formatOrderDate } from '@/utils/orderFormatting';
import {
  NotificationDestination,
  NotificationNavigationFallbackReason,
  resolveNotificationDestination,
} from '@/utils/notificationRouting';

export default function NotificationsScreen() {
  const { isAuthenticated, user, accessToken } = useAuth();
  const notifications = useNotifications();
  const [processingIds, setProcessingIds] = useState<Set<string>>(new Set());
  const [feedback, setFeedback] = useState<string | null>(null);
  const processingRef = useRef(new Set<string>());

  const isGuest = !isAuthenticated || !user || !accessToken;
  const role = (user?.role ?? 'customer') as UserRole;
  const hasMorePages =
    notifications.pagination.page < notifications.pagination.total_pages;

  const markAllDisabled =
    notifications.unreadCount === 0 ||
    notifications.markingAllRead ||
    notifications.loading;

  const bannerMessage = notifications.actionError || feedback;

  const handleBack = useCallback(() => {
    router.back();
  }, []);

  const handleMarkAll = useCallback(() => {
    if (markAllDisabled) return;
    void notifications.markAllNotificationsRead();
  }, [markAllDisabled, notifications]);

  const handleRefresh = useCallback(() => {
    void notifications.refreshNotifications();
  }, [notifications]);

  const handleLoadMore = useCallback(() => {
    if (
      notifications.loading ||
      notifications.refreshing ||
      notifications.loadingMore ||
      !hasMorePages
    ) {
      return;
    }
    void notifications.loadMoreNotifications();
  }, [hasMorePages, notifications]);

  const handleNotificationPress = useCallback(
    async (notification: NotificationRecord) => {
      if (processingRef.current.has(notification.id)) return;

      processingRef.current.add(notification.id);
      setProcessingIds(new Set(processingRef.current));
      setFeedback(null);

      try {
        try {
          await notifications.markNotificationRead(notification.id);
        } catch {
          setFeedback('Could not mark this notification as read.');
        }

        const destination = resolveNotificationDestination(notification, role);

        if (destination.type === 'route') {
          if (
            destination.pathname === '/order/[id]' ||
            destination.pathname === '/artisan/orders/[id]' ||
            destination.pathname === '/artisan/products/[id]'
          ) {
            router.push({
              pathname: destination.pathname,
              params: destination.params,
            });
          } else {
            router.push({ pathname: destination.pathname });
          }
          return;
        }

        if (destination.type === 'delivery_order_lookup') {
          if (!accessToken) {
            setFeedback('Could not look up the related order. Please try again.');
            return;
          }

          try {
            const result = await listCustomerOrders(accessToken, {
              search: destination.orderReference,
              page: 1,
              limit: 100,
            });
            const matchingOrder = result.orders.find(
              (order) => order.order_reference === destination.orderReference
            );

            if (!matchingOrder) {
              setFeedback('No matching order was found for this notification.');
              return;
            }

            router.push({
              pathname: '/order/[id]',
              params: { id: matchingOrder.id },
            });
          } catch {
            setFeedback('Could not look up the related order. Please try again.');
          }
          return;
        }

        setFeedback(getFallbackMessage(destination.reason));
      } finally {
        processingRef.current.delete(notification.id);
        setProcessingIds(new Set(processingRef.current));
      }
    },
    [accessToken, notifications, role]
  );

  if (isGuest) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <View style={styles.header}>
          <Pressable
            onPress={handleBack}
            style={styles.iconButton}
            accessibilityRole="button"
            accessibilityLabel="Go back">
            <Ionicons name="arrow-back" size={22} color={Palette.charcoal} />
          </Pressable>
          <Text style={styles.headerTitle}>Notifications</Text>
          <View style={styles.headerSpacer} />
        </View>
        <TibebAccentStrip />
        <View style={styles.centerWrapper}>
          <GuestSignInPanel
            icon="notifications-outline"
            title="Sign In to View Notifications"
            description="Your notifications are tied to your account. Sign in to see updates from orders, payments, and artisans."
          />
        </View>
      </SafeAreaView>
    );
  }

  if (notifications.loading && notifications.notifications.length === 0) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <NotificationsHeader
          onBack={handleBack}
          onMarkAll={handleMarkAll}
          markAllDisabled={markAllDisabled}
          markingAllRead={notifications.markingAllRead}
        />
        <TibebAccentStrip />
        <View style={styles.centerWrapper}>
          <ActivityIndicator size="large" color={Palette.forestGreen} />
          <Text style={styles.statusText}>Loading notifications...</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (notifications.error && notifications.notifications.length === 0) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <NotificationsHeader
          onBack={handleBack}
          onMarkAll={handleMarkAll}
          markAllDisabled={markAllDisabled}
          markingAllRead={notifications.markingAllRead}
        />
        <TibebAccentStrip />
        <View style={styles.centerWrapper}>
          <View style={styles.statusCard}>
            <View style={styles.iconCircleError}>
              <Ionicons
                name="cloud-offline-outline"
                size={32}
                color={Palette.error}
              />
            </View>
            <Text style={styles.statusTitle}>Could Not Load Notifications</Text>
            <Text style={styles.statusText}>{notifications.error}</Text>
            <Pressable
              onPress={() => void notifications.refreshNotifications()}
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Retry loading notifications">
              <Ionicons
                name="refresh-outline"
                size={17}
                color={Palette.surface}
              />
              <Text style={styles.primaryButtonText}>Try Again</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <NotificationsHeader
        onBack={handleBack}
        onMarkAll={handleMarkAll}
        markAllDisabled={markAllDisabled}
        markingAllRead={notifications.markingAllRead}
      />
      <TibebAccentStrip />

      {bannerMessage ? (
        <View style={styles.inlineBanner}>
          <Ionicons
            name="alert-circle-outline"
            size={17}
            color={Palette.error}
          />
          <Text style={styles.inlineBannerText}>{bannerMessage}</Text>
        </View>
      ) : null}

      {notifications.refreshing ? (
        <View style={styles.refreshBanner}>
          <ActivityIndicator size="small" color={Palette.forestGreen} />
          <Text style={styles.refreshBannerText}>Refreshing notifications...</Text>
        </View>
      ) : null}

      <FlatList
        data={notifications.notifications}
        keyExtractor={(item) => item.id}
        style={styles.flex}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={notifications.refreshing}
            onRefresh={handleRefresh}
            colors={[Palette.forestGreen, Palette.terracotta]}
            tintColor={Palette.forestGreen}
            progressBackgroundColor={Palette.surface}
          />
        }
        renderItem={({ item }) => {
          const isUnread = item.read_at === null;
          const isProcessing = processingIds.has(item.id);

          return (
            <Pressable
              onPress={() => void handleNotificationPress(item)}
              disabled={isProcessing}
              style={({ pressed }) => [
                styles.itemCard,
                isUnread ? styles.itemCardUnread : styles.itemCardRead,
                pressed && !isProcessing && styles.pressed,
                isProcessing && styles.disabled,
              ]}
              accessibilityRole="button"
              accessibilityLabel={`${item.title}, ${
                isUnread ? 'unread' : 'read'
              } notification`}
              accessibilityState={{ disabled: isProcessing, busy: isProcessing }}>
              <View style={styles.itemTopRow}>
                {isUnread ? (
                  <View
                    style={styles.unreadDot}
                    accessibilityLabel="Unread notification"
                  />
                ) : (
                  <View style={styles.readDot} />
                )}
                <Text
                  style={[
                    styles.itemTitle,
                    isUnread ? styles.itemTitleUnread : styles.itemTitleRead,
                  ]}
                  numberOfLines={2}>
                  {item.title}
                </Text>
                <Text style={styles.itemStateLabel}>
                  {isUnread ? 'Unread' : 'Read'}
                </Text>
              </View>

              <Text style={styles.itemBody} numberOfLines={3}>
                {item.body}
              </Text>

              <View style={styles.itemFooterRow}>
                <Text style={styles.itemDate}>
                  {formatOrderDate(item.created_at, true)}
                </Text>
                {isProcessing ? (
                  <ActivityIndicator size="small" color={Palette.forestGreen} />
                ) : null}
              </View>
            </Pressable>
          );
        }}
        ListEmptyComponent={
          <View style={styles.emptyCard}>
            <View style={styles.emptyArtWrapper}>
              <View style={styles.emptyArtImagePlaceholder}>
                <Ionicons
                  name="notifications-outline"
                  size={34}
                  color={Palette.forestGreen}
                />
              </View>
            </View>
            <Text style={styles.statusTitle}>No notifications yet</Text>
            <Text style={styles.statusText}>
              Updates about orders, payments, deliveries, and artisan activity
              will appear here.
            </Text>
          </View>
        }
        ListFooterComponent={
          notifications.notifications.length > 0 ? (
            <View style={styles.footerBlock}>
              {hasMorePages ? (
                <Pressable
                  onPress={handleLoadMore}
                  disabled={notifications.loadingMore}
                  style={({ pressed }) => [
                    styles.loadMoreButton,
                    notifications.loadingMore && styles.disabled,
                    pressed && !notifications.loadingMore && styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{
                    disabled: notifications.loadingMore,
                    busy: notifications.loadingMore,
                  }}
                  accessibilityLabel="Load more notifications">
                  {notifications.loadingMore ? (
                    <ActivityIndicator size="small" color={Palette.forestGreen} />
                  ) : (
                    <>
                      <Text style={styles.loadMoreText}>Load More Notifications</Text>
                      <Ionicons
                        name="chevron-down"
                        size={15}
                        color={Palette.forestGreen}
                      />
                    </>
                  )}
                </Pressable>
              ) : (
                <Text style={styles.endOfListText}>All notifications loaded</Text>
              )}

              {notifications.loadMoreError ? (
                <View style={styles.inlineBanner}>
                  <Ionicons
                    name="alert-circle-outline"
                    size={17}
                    color={Palette.error}
                  />
                  <Text style={styles.inlineBannerText}>
                    {notifications.loadMoreError}
                  </Text>
                  <Pressable
                    onPress={handleLoadMore}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel="Retry loading more notifications">
                    <Text style={styles.inlineRetryText}>Retry</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          ) : undefined
        }
      />
    </SafeAreaView>
  );
}

function NotificationsHeader({
  onBack,
  onMarkAll,
  markAllDisabled,
  markingAllRead,
}: {
  onBack: () => void;
  onMarkAll: () => void;
  markAllDisabled: boolean;
  markingAllRead: boolean;
}) {
  return (
    <View style={styles.header}>
      <Pressable
        onPress={onBack}
        style={styles.iconButton}
        accessibilityRole="button"
        accessibilityLabel="Go back">
        <Ionicons name="arrow-back" size={22} color={Palette.charcoal} />
      </Pressable>
      <Text style={styles.headerTitle}>Notifications</Text>
      <Pressable
        onPress={onMarkAll}
        disabled={markAllDisabled}
        style={({ pressed }) => [
          styles.markAllButton,
          markAllDisabled && styles.disabled,
          pressed && !markAllDisabled && styles.pressed,
        ]}
        accessibilityRole="button"
        accessibilityLabel="Mark all as read"
        accessibilityState={{ disabled: markAllDisabled, busy: markingAllRead }}>
        {markingAllRead ? (
          <ActivityIndicator size="small" color={Palette.forestGreen} />
        ) : (
          <Text style={styles.markAllText}>Mark all as read</Text>
        )}
      </Pressable>
    </View>
  );
}

function getFallbackMessage(reason: NotificationNavigationFallbackReason): string {
  switch (reason) {
    case 'missing_metadata':
    case 'invalid_uuid':
      return 'This notification is missing required details.';
    case 'missing_order_reference':
      return 'This notification is missing order details.';
    case 'unsupported_role':
      return 'This notification is not available for your account.';
    case 'unknown_notification':
    default:
      return 'This notification is not available.';
  }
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
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  headerTitle: {
    flex: 1,
    fontFamily: FontFamilies.headingBold,
    fontSize: 22,
    color: Palette.charcoal,
    textAlign: 'center',
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  headerSpacer: {
    width: 40,
    height: 40,
  },
  markAllButton: {
    minHeight: 40,
    paddingHorizontal: Spacing.sm,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Palette.forestGreenSoft,
  },
  markAllText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12,
    color: Palette.forestGreen,
  },
  centerWrapper: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.md,
    gap: Spacing.sm,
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
  inlineBanner: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: '#FBEAEA',
    borderWidth: 1,
    borderColor: Palette.error,
    borderRadius: Radius.md,
    padding: Spacing.md,
    marginHorizontal: Spacing.md,
    marginBottom: Spacing.xs,
  },
  inlineBannerText: {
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
  refreshBanner: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.xs,
  },
  refreshBannerText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    color: Palette.textSecondary,
  },
  listContent: {
    width: '100%',
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xl,
    gap: Spacing.md,
    flexGrow: 1,
  },
  itemCard: {
    width: '100%',
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.md,
    gap: Spacing.sm,
    ...CardShadow,
  },
  itemCardUnread: {
    backgroundColor: Palette.surface,
    borderColor: Palette.forestGreen,
    borderLeftWidth: 4,
    borderLeftColor: Palette.forestGreen,
  },
  itemCardRead: {
    backgroundColor: Palette.warmIvory,
    borderColor: Palette.border,
  },
  itemTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  unreadDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Palette.terracotta,
  },
  readDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Palette.surfaceMuted,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  itemTitle: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
  },
  itemTitleUnread: {
    fontFamily: FontFamilies.bodyBold,
    color: Palette.charcoal,
  },
  itemTitleRead: {
    fontFamily: FontFamilies.bodySemiBold,
    color: Palette.textSecondary,
  },
  itemStateLabel: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11,
    color: Palette.textMuted,
    textTransform: 'uppercase',
  },
  itemBody: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    lineHeight: 19,
    color: Palette.textSecondary,
  },
  itemFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  itemDate: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
    color: Palette.textMuted,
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
  emptyArtWrapper: {
    marginBottom: Spacing.xs,
  },
  emptyArtImagePlaceholder: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: Palette.forestGreenSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerBlock: {
    width: '100%',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.md,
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
