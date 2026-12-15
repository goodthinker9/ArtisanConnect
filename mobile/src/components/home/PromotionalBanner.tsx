import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { CardShadow, FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
import { PROMO_BANNER_IMAGE } from '@/data/homeData';

import { SafeImage } from './SafeImage';

interface PromotionalBannerProps {
  onPressExplore: () => void;
}

export function PromotionalBanner({ onPressExplore }: PromotionalBannerProps) {
  return (
    <View style={styles.container}>
      <View style={styles.card}>
        <SafeImage
          source={PROMO_BANNER_IMAGE}
          alt="Ethiopian shemane weaver working on a traditional wooden cotton loom"
          style={styles.backgroundImage}
          fallbackLabel="Ethiopian Craftsmanship"
        />

        <LinearGradient
          colors={[
            'rgba(25, 53, 43, 0.38)',
            'rgba(25, 53, 43, 0.78)',
            'rgba(41, 40, 36, 0.94)',
          ]}
          locations={[0, 0.55, 1]}
          style={styles.overlay}>
          <View style={styles.eyebrowRow}>
            <View style={styles.eyebrowDot} />
            <Text style={styles.eyebrowText}>ETHIOPIAN HERITAGE</Text>
          </View>

          <Text style={styles.headline}>Discover Ethiopian Craftsmanship</Text>
          <Text style={styles.supporting}>
            Explore unique handmade treasures and the people behind them.
          </Text>

          <Pressable
            onPress={onPressExplore}
            style={({ pressed }) => [styles.ctaButton, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Explore crafts">
            <Text style={styles.ctaText}>Explore crafts</Text>
            <Ionicons name="arrow-forward" size={16} color={Palette.surface} />
          </Pressable>
        </LinearGradient>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.md,
  },
  card: {
    height: 204,
    borderRadius: Radius.xl,
    overflow: 'hidden',
    backgroundColor: Palette.forestGreenDark,
    ...CardShadow,
  },
  backgroundImage: {
    ...StyleSheet.absoluteFill,
    width: '100%',
    height: '100%',
  },
  overlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'flex-end',
    padding: Spacing.lg,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  eyebrowDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Palette.gold,
  },
  eyebrowText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 10,
    letterSpacing: 1.6,
    color: Palette.warmIvory,
  },
  headline: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 22,
    lineHeight: 27,
    color: Palette.surface,
    marginBottom: 4,
  },
  supporting: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 18,
    color: Palette.warmIvory,
    marginBottom: Spacing.md,
  },
  ctaButton: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    backgroundColor: Palette.terracotta,
    paddingHorizontal: Spacing.lg,
    paddingVertical: 9,
    borderRadius: Radius.pill,
  },
  ctaText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13,
    color: Palette.surface,
  },
  pressed: {
    opacity: 0.85,
  },
});
