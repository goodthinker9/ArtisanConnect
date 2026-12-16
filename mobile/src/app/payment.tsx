import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';
import {
  CardShadow,
  FontFamilies,
  MaxContentWidth,
  Palette,
  Radius,
  Spacing,
} from '@/constants/theme';
import { useCart } from '@/context/CartContext';
import { formatEtbPrice } from '@/data/homeData';

function pickParam(value: string | string[] | undefined, fallback: string): string {
  if (Array.isArray(value)) return value[0] || fallback;
  return value || fallback;
}

export default function PaymentPlaceholderScreen() {
  const params = useLocalSearchParams<{
    recipient?: string | string[];
    city?: string | string[];
    region?: string | string[];
    method?: string | string[];
  }>();

  const { totalQuantity, subtotalEtb } = useCart();

  const recipient = pickParam(params.recipient, 'Customer');
  const city = pickParam(params.city, '');
  const region = pickParam(params.region, '');
  const method = pickParam(params.method, 'Chapa Payment (Planned)');

  const handleBackToCheckout = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/checkout');
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Pressable
          onPress={handleBackToCheckout}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Back to Checkout">
          <Ionicons name="arrow-back" size={21} color={Palette.charcoal} />
        </Pressable>

        <Text style={styles.headerTitle}>Payment</Text>

        <View style={styles.badge}>
          <Text style={styles.badgeText}>Coming Soon</Text>
        </View>
      </View>
      <TibebAccentStrip />

      <View style={styles.contentWrapper}>
        <View style={styles.card}>
          <View style={styles.iconCircle}>
            <Ionicons name="shield-checkmark-outline" size={30} color={Palette.forestGreen} />
          </View>

          <Text style={styles.title}>Payment Integration Planned</Text>
          <Text style={styles.description}>
            Chapa and Ethiopian payment processing will be connected in a future phase.
            No order has been placed, no payment was charged, and your cart items remain
            saved.
          </Text>

          <View style={styles.summaryBox}>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Recipient</Text>
              <Text style={styles.summaryValue}>{recipient}</Text>
            </View>

            {city || region ? (
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Destination</Text>
                <Text style={styles.summaryValue}>
                  {[city, region].filter(Boolean).join(', ')}
                </Text>
              </View>
            ) : null}

            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Selected Placeholder</Text>
              <Text style={styles.summaryValue}>{method}</Text>
            </View>

            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Items in Cart</Text>
              <Text style={styles.summaryValue}>
                {totalQuantity} {totalQuantity === 1 ? 'item' : 'items'}
              </Text>
            </View>

            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Subtotal (Preview)</Text>
              <Text style={styles.summaryHighlight}>{formatEtbPrice(subtotalEtb)}</Text>
            </View>
          </View>

          <View style={styles.actions}>
            <Pressable
              onPress={handleBackToCheckout}
              style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Back to Checkout">
              <Ionicons name="arrow-back" size={16} color={Palette.surface} />
              <Text style={styles.primaryText}>Back to Checkout</Text>
            </Pressable>

            <Pressable
              onPress={() => router.replace('/cart')}
              style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Return to Cart">
              <Text style={styles.secondaryText}>Return to Cart</Text>
            </Pressable>
          </View>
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
    gap: Spacing.md,
  },
  summaryLabel: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    color: Palette.textSecondary,
  },
  summaryValue: {
    flex: 1,
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.charcoal,
    textAlign: 'right',
  },
  summaryHighlight: {
    fontFamily: FontFamilies.bodyBold,
    fontSize: 14.5,
    color: Palette.forestGreen,
  },
  actions: {
    width: '100%',
    gap: Spacing.sm,
    alignItems: 'center',
  },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    backgroundColor: Palette.terracotta,
    paddingHorizontal: Spacing.xl,
    paddingVertical: 12,
    borderRadius: Radius.pill,
    width: '100%',
  },
  primaryText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14.5,
    color: Palette.surface,
  },
  secondaryButton: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: 8,
  },
  secondaryText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.forestGreen,
  },
  pressed: {
    opacity: 0.85,
  },
});
