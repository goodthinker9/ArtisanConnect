import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';
import { CardShadow, FontFamilies, MaxContentWidth, Palette, Radius, Spacing } from '@/constants/theme';
import { useCart } from '@/context/CartContext';
import { formatEtbPrice } from '@/data/homeData';

export default function CheckoutPlaceholderScreen() {
  const { totalQuantity, subtotalEtb } = useCart();

  const handleGoBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/cart');
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Pressable
          onPress={handleGoBack}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Back to cart">
          <Ionicons name="arrow-back" size={21} color={Palette.charcoal} />
        </Pressable>

        <Text style={styles.headerTitle}>Checkout</Text>

        <View style={styles.badge}>
          <Text style={styles.badgeText}>Coming Soon</Text>
        </View>
      </View>
      <TibebAccentStrip />

      <View style={styles.contentWrapper}>
        <View style={styles.card}>
          <View style={styles.iconCircle}>
            <Ionicons name="card-outline" size={30} color={Palette.forestGreen} />
          </View>

          <Text style={styles.title}>Checkout Coming Soon</Text>
          <Text style={styles.description}>
            Delivery address entry, shipping calculation, Chapa payment integration, and
            order placement are planned for an upcoming phase and are not yet active.
          </Text>

          <View style={styles.summaryBox}>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Cart Items</Text>
              <Text style={styles.summaryValue}>
                {totalQuantity} {totalQuantity === 1 ? 'item' : 'items'}
              </Text>
            </View>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Subtotal (Preview)</Text>
              <Text style={styles.summaryHighlight}>{formatEtbPrice(subtotalEtb)}</Text>
            </View>
          </View>

          <Pressable
            onPress={handleGoBack}
            style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Return to Shopping Cart">
            <Ionicons name="arrow-back" size={16} color={Palette.surface} />
            <Text style={styles.primaryText}>Return to Cart</Text>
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    gap: Spacing.sm,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    flex: 1,
    fontFamily: FontFamilies.headingBold,
    fontSize: 21,
    color: Palette.charcoal,
    textAlign: 'center',
  },
  badge: {
    backgroundColor: Palette.terracottaSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  badgeText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11,
    color: Palette.terracotta,
  },
  contentWrapper: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  card: {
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
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Palette.forestGreenSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.xs,
  },
  title: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 20,
    color: Palette.charcoal,
    textAlign: 'center',
  },
  description: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    lineHeight: 21,
    color: Palette.textSecondary,
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  summaryBox: {
    alignSelf: 'stretch',
    backgroundColor: Palette.warmIvory,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.md,
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  summaryLabel: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    color: Palette.textSecondary,
  },
  summaryValue: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.charcoal,
  },
  summaryHighlight: {
    fontFamily: FontFamilies.bodyBold,
    fontSize: 14.5,
    color: Palette.forestGreen,
  },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    backgroundColor: Palette.terracotta,
    paddingHorizontal: Spacing.xl,
    paddingVertical: 11,
    borderRadius: Radius.pill,
  },
  primaryText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.surface,
  },
  pressed: {
    opacity: 0.85,
  },
});
