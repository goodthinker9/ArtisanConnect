import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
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

export default function OrderDetailsScreen() {
  const handleGoBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/orders');
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Pressable
          onPress={handleGoBack}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Back to My Orders">
          <Ionicons name="arrow-back" size={21} color={Palette.charcoal} />
        </Pressable>

        <Text style={styles.headerTitle}>Order Details</Text>

        <View style={styles.headerBadge}>
          <Text style={styles.headerBadgeText}>Coming Soon</Text>
        </View>
      </View>
      <TibebAccentStrip />

      <View style={styles.contentWrapper}>
        <View style={styles.card}>
          <View style={styles.iconCircle}>
            <Ionicons name="receipt-outline" size={34} color={Palette.terracotta} />
          </View>
          <Text style={styles.title}>Order Details Not Available Yet</Text>
          <Text style={styles.body}>
            Order details are not connected yet. The Orders API is not available, so no order
            information can be shown here. Your real orders and their details will appear here
            after ordering is connected.
          </Text>
          <Pressable
            onPress={() => router.replace('/orders')}
            style={({ pressed }) => [styles.returnButton, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Return to My Orders">
            <Text style={styles.returnButtonText}>Return to My Orders</Text>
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
  headerBadge: {
    backgroundColor: Palette.terracottaSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  headerBadgeText: {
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
    maxWidth: Math.min(MaxContentWidth, 420),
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
    backgroundColor: Palette.terracottaSoft,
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
  body: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    lineHeight: 20,
    color: Palette.textSecondary,
    textAlign: 'center',
    marginBottom: Spacing.sm,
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
  pressed: {
    opacity: 0.85,
  },
});
