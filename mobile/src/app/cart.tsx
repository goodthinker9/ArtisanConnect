import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GuestSignInPanel } from '@/components/auth/GuestSignInPanel';
import { CartHeader } from '@/components/cart/CartHeader';
import { CartItemCard } from '@/components/cart/CartItemCard';
import { CartOrderSummary } from '@/components/cart/CartOrderSummary';
import { EmptyCartState } from '@/components/cart/EmptyCartState';
import {
  CardShadow,
  FontFamilies,
  MaxContentWidth,
  Palette,
  Radius,
  Spacing,
} from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';
import { useCart } from '@/context/CartContext';
import { useThemeColors } from '@/context/ThemeContext';

interface FeedbackBannerState {
  tone: 'error' | 'success';
  message: string;
}

export default function CartScreen() {
  const colors = useThemeColors();
  const { isAuthenticated, user } = useAuth();
  const {
    items,
    totalQuantity,
    availableItemCount,
    unavailableItemCount,
    hasUnavailableItems,
    subtotalEtb,
    loading,
    refreshing,
    error,
    clearingCart,
    isItemPending,
    refreshCart,
    updateItemQuantity,
    removeItem,
    clearCart,
  } = useCart();

  const [feedback, setFeedback] = useState<FeedbackBannerState | null>(null);
  const [confirmClearWeb, setConfirmClearWeb] = useState(false);
  const firstFocusSkippedRef = useRef(false);

  const isGuest = !isAuthenticated || !user;
  const isCustomer = isAuthenticated && user?.role === 'customer';
  const isNonCustomerRole = isAuthenticated && user !== null && user.role !== 'customer';

  // Keep live availability and stock synced whenever the customer returns to Cart.
  useFocusEffect(
    useCallback(() => {
      if (!isCustomer) {
        return;
      }
      if (!firstFocusSkippedRef.current) {
        firstFocusSkippedRef.current = true;
        return;
      }
      void refreshCart({ silent: true });
    }, [isCustomer, refreshCart])
  );

  const handleGoBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  };

  const handlePressProduct = (productId: string) => {
    router.push({
      pathname: '/product/[id]',
      params: { id: productId },
    });
  };

  const handleIncrement = async (itemId: string, currentQty: number) => {
    setConfirmClearWeb(false);
    const res = await updateItemQuantity(itemId, currentQty + 1);
    setFeedback(res.ok ? null : { tone: 'error', message: res.message });
  };

  const handleDecrement = async (itemId: string, currentQty: number) => {
    setConfirmClearWeb(false);
    const res = await updateItemQuantity(itemId, currentQty - 1);
    setFeedback(res.ok ? null : { tone: 'error', message: res.message });
  };

  const handleRemove = async (itemId: string) => {
    setConfirmClearWeb(false);
    const res = await removeItem(itemId);
    setFeedback({
      tone: res.ok ? 'success' : 'error',
      message: res.message,
    });
  };

  const executeClearCart = async () => {
    setConfirmClearWeb(false);
    const res = await clearCart();
    setFeedback({
      tone: res.ok ? 'success' : 'error',
      message: res.message,
    });
  };

  const handlePressClearCart = () => {
    if (clearingCart || items.length === 0) return;

    if (Platform.OS === 'web') {
      setConfirmClearWeb(true);
      return;
    }

    Alert.alert(
      'Clear Shopping Cart?',
      'All items in your shopping cart will be removed.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear Cart',
          style: 'destructive',
          onPress: () => {
            void executeClearCart();
          },
        },
      ]
    );
  };

  const handleExplore = () => {
    router.replace('/explore');
  };

  const handleCheckout = () => {
    if (hasUnavailableItems || availableItemCount <= 0) {
      setFeedback({
        tone: 'error',
        message: 'Remove unavailable items before proceeding to checkout.',
      });
      return;
    }
    router.push('/checkout');
  };

  if (isGuest) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top']}>
        <CartHeader totalQuantity={0} onPressBack={handleGoBack} />
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.centeredScrollContent}
          showsVerticalScrollIndicator={false}>
          <GuestSignInPanel
            icon="bag-outline"
            title="Sign In to View Your Cart"
            description="Your shopping cart is saved to your customer account. Sign in or create an account to add crafts and continue to checkout."
          />
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (isNonCustomerRole) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top']}>
        <CartHeader totalQuantity={0} onPressBack={handleGoBack} />
        <View style={styles.centerWrapper}>
          <View style={[styles.statusCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
            <View style={[styles.iconCircleInfo, { backgroundColor: colors.backgroundSelected }]}>
              <Ionicons name="person-circle-outline" size={32} color={colors.secondaryAccent} />
            </View>
            <Text style={[styles.statusTitle, { color: colors.text }]}>Customer Account Required</Text>
            <Text style={[styles.statusText, { color: colors.textSecondary }]}>
              Shopping cart and checkout features are available for customer accounts only.
            </Text>
            <Pressable
              onPress={handleExplore}
              style={({ pressed }) => [styles.primaryButton, { backgroundColor: colors.accent }, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Explore Products">
              <Text style={[styles.primaryButtonText, { color: colors.background }]}>Browse Catalog</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  if (loading && items.length === 0) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top']}>
        <CartHeader totalQuantity={0} onPressBack={handleGoBack} />
        <View style={styles.centerWrapper}>
          <View style={[styles.statusCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
            <ActivityIndicator size="large" color={colors.accent} />
            <Text style={[styles.statusTitle, { color: colors.text }]}>Loading Shopping Cart</Text>
            <Text style={[styles.statusText, { color: colors.textSecondary }]}>
              Syncing your saved items, current stock, and ETB pricing...
            </Text>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  if (error && items.length === 0) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top']}>
        <CartHeader totalQuantity={0} onPressBack={handleGoBack} />
        <View style={styles.centerWrapper}>
          <View style={[styles.statusCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
            <View style={[styles.iconCircleError, { backgroundColor: colors.backgroundSelected }]}>
              <Ionicons name="cloud-offline-outline" size={32} color={colors.accent} />
            </View>
            <Text style={[styles.statusTitle, { color: colors.text }]}>Could Not Load Cart</Text>
            <Text style={[styles.statusText, { color: colors.textSecondary }]}>{error}</Text>
            <Pressable
              onPress={() => void refreshCart()}
              style={({ pressed }) => [styles.primaryButton, { backgroundColor: colors.accent }, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Retry loading cart">
              <Text style={[styles.primaryButtonText, { color: colors.background }]}>Retry</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <CartHeader
        totalQuantity={totalQuantity}
        onPressBack={handleGoBack}
        showClear={items.length > 0}
        clearing={clearingCart}
        onPressClear={handlePressClearCart}
      />

      {items.length === 0 ? (
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.emptyScrollContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void refreshCart()}
              tintColor={colors.accent}
            />
          }>
          {feedback ? (
            <View style={styles.emptyFeedbackWrap}>
              <View
                style={[
                  styles.noticeBanner,
                  { backgroundColor: colors.backgroundSelected, borderColor: colors.accent },
                  feedback.tone === 'success' && [styles.successBanner, { backgroundColor: colors.backgroundSelected, borderColor: colors.secondaryAccent }],
                ]}>
                <Text
                  style={[
                    styles.noticeText,
                    { color: colors.textSecondary },
                    feedback.tone === 'success' && [styles.successText, { color: colors.secondaryAccent }],
                  ]}>
                  {feedback.message}
                </Text>
              </View>
            </View>
          ) : null}
          <EmptyCartState onPressExplore={handleExplore} />
        </ScrollView>
      ) : (
        <>
          <ScrollView
            style={styles.scrollView}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => void refreshCart()}
                tintColor={Palette.terracotta}
              />
            }>
            <View style={styles.innerColumn}>
              {confirmClearWeb ? (
                <View style={[styles.confirmClearBox, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
                  <Text style={[styles.confirmClearText, { color: colors.text }]}>
                    Clear all items from your shopping cart?
                  </Text>
                  <View style={styles.confirmClearActions}>
                    <Pressable
                      disabled={clearingCart}
                      onPress={() => setConfirmClearWeb(false)}
                      style={({ pressed }) => [
                        styles.confirmCancelButton,
                        { backgroundColor: colors.background, borderColor: colors.border },
                        pressed && styles.pressed,
                      ]}>
                      <Text style={[styles.confirmCancelText, { color: colors.text }]}>Cancel</Text>
                    </Pressable>
                    <Pressable
                      disabled={clearingCart}
                      onPress={() => void executeClearCart()}
                      style={({ pressed }) => [
                        styles.confirmDangerButton,
                        { backgroundColor: colors.accent },
                        pressed && styles.pressed,
                      ]}>
                      <Text style={[styles.confirmDangerText, { color: colors.background }]}>
                        {clearingCart ? 'Clearing...' : 'Clear Cart'}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}

              {error ? (
                <View style={[styles.noticeBanner, { backgroundColor: colors.backgroundSelected, borderColor: colors.accent }]}>
                  <Text style={[styles.noticeText, { color: colors.textSecondary }]}>{error}</Text>
                </View>
              ) : null}

              {feedback ? (
                <View
                  style={[
                    styles.noticeBanner,
                    { backgroundColor: colors.backgroundSelected, borderColor: colors.accent },
                    feedback.tone === 'success' && [styles.successBanner, { backgroundColor: colors.backgroundSelected, borderColor: colors.secondaryAccent }],
                  ]}>
                  <Text
                    style={[
                      styles.noticeText,
                      { color: colors.textSecondary },
                      feedback.tone === 'success' && [styles.successText, { color: colors.secondaryAccent }],
                    ]}>
                    {feedback.message}
                  </Text>
                </View>
              ) : null}

              {items.map((item) => (
                <CartItemCard
                  key={item.id}
                  item={item}
                  pending={isItemPending(item.id)}
                  disabled={clearingCart}
                  onPressProduct={handlePressProduct}
                  onIncrement={(id, qty) => void handleIncrement(id, qty)}
                  onDecrement={(id, qty) => void handleDecrement(id, qty)}
                  onRemove={(id) => void handleRemove(id)}
                />
              ))}
            </View>
          </ScrollView>

          <CartOrderSummary
            totalQuantity={totalQuantity}
            availableItemCount={availableItemCount}
            unavailableItemCount={unavailableItemCount}
            hasUnavailableItems={hasUnavailableItems}
            subtotalEtb={subtotalEtb}
            busy={clearingCart}
            onPressCheckout={handleCheckout}
          />
        </>
      )}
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
  centeredScrollContent: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  emptyScrollContent: {
    flexGrow: 1,
  },
  emptyFeedbackWrap: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    alignSelf: 'center',
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  scrollContent: {
    alignItems: 'center',
    padding: Spacing.lg,
    paddingBottom: Spacing.xl,
  },
  innerColumn: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: Spacing.md,
  },
  centerWrapper: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  statusCard: {
    width: '100%',
    maxWidth: MaxContentWidth,
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.sm,
    ...CardShadow,
  },
  iconCircleInfo: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Palette.forestGreenSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.xs,
  },
  iconCircleError: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#FBEAEA',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.xs,
  },
  statusTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 20,
    color: Palette.charcoal,
    textAlign: 'center',
  },
  statusText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    lineHeight: 20,
    color: Palette.textSecondary,
    textAlign: 'center',
    marginBottom: Spacing.xs,
  },
  primaryButton: {
    backgroundColor: Palette.terracotta,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.xl,
    paddingVertical: 12,
    minWidth: 150,
    alignItems: 'center',
  },
  primaryButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14.5,
    color: Palette.surface,
  },
  noticeBanner: {
    backgroundColor: '#FBEAEA',
    borderWidth: 1,
    borderColor: Palette.error,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  successBanner: {
    backgroundColor: Palette.forestGreenSoft,
    borderColor: Palette.forestGreen,
  },
  noticeText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    color: Palette.error,
  },
  successText: {
    color: Palette.forestGreenDark,
  },
  confirmClearBox: {
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: '#E5B4B4',
    borderRadius: Radius.md,
    padding: Spacing.md,
    gap: Spacing.sm,
    ...CardShadow,
  },
  confirmClearText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.charcoal,
  },
  confirmClearActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Spacing.sm,
  },
  confirmCancelButton: {
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.warmIvory,
  },
  confirmCancelText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    color: Palette.charcoal,
  },
  confirmDangerButton: {
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    borderRadius: Radius.pill,
    backgroundColor: Palette.error,
  },
  confirmDangerText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13,
    color: Palette.surface,
  },
  pressed: {
    opacity: 0.8,
  },
});
