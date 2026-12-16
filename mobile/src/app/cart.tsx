import { router } from 'expo-router';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CartHeader } from '@/components/cart/CartHeader';
import { CartItemCard } from '@/components/cart/CartItemCard';
import { CartOrderSummary } from '@/components/cart/CartOrderSummary';
import { EmptyCartState } from '@/components/cart/EmptyCartState';
import { FontFamilies, MaxContentWidth, Palette, Radius, Spacing } from '@/constants/theme';
import { useCart } from '@/context/CartContext';

export default function CartScreen() {
  const { items, totalQuantity, subtotalEtb, updateItemQuantity, removeItem } = useCart();
  const [notice, setNotice] = useState<string | null>(null);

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

  const handleIncrement = (cartKey: string, currentQty: number) => {
    const res = updateItemQuantity(cartKey, currentQty + 1);
    setNotice(res.ok ? null : res.message);
  };

  const handleDecrement = (cartKey: string, currentQty: number) => {
    const res = updateItemQuantity(cartKey, currentQty - 1);
    setNotice(res.ok ? null : res.message);
  };

  const handleRemove = (cartKey: string) => {
    setNotice(null);
    removeItem(cartKey);
  };

  const handleExplore = () => {
    router.replace('/explore');
  };

  const handleCheckout = () => {
    router.push('/checkout');
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <CartHeader totalQuantity={totalQuantity} onPressBack={handleGoBack} />

      {items.length === 0 ? (
        <EmptyCartState onPressExplore={handleExplore} />
      ) : (
        <>
          <ScrollView
            style={styles.scrollView}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}>
            <View style={styles.innerColumn}>
              {notice ? (
                <View style={styles.noticeBanner}>
                  <Text style={styles.noticeText}>{notice}</Text>
                </View>
              ) : null}

              {items.map((item) => (
                <CartItemCard
                  key={item.cartKey}
                  item={item}
                  onPressProduct={handlePressProduct}
                  onIncrement={handleIncrement}
                  onDecrement={handleDecrement}
                  onRemove={handleRemove}
                />
              ))}
            </View>
          </ScrollView>

          <CartOrderSummary
            totalQuantity={totalQuantity}
            subtotalEtb={subtotalEtb}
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
  noticeBanner: {
    backgroundColor: Palette.terracottaSoft,
    borderWidth: 1,
    borderColor: Palette.terracotta,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  noticeText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    color: Palette.terracottaDark,
  },
});
