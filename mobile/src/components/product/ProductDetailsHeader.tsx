import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ArtisanConnectLogo } from '@/components/home/ArtisanConnectLogo';
import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';
import { FontFamilies, Palette, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';

interface ProductDetailsHeaderProps {
  onPressBack: () => void;
  isFavorite: boolean;
  onToggleFavorite: () => void;
  cartCount: number;
  onPressCart: () => void;
}

export function ProductDetailsHeader({
  onPressBack,
  isFavorite,
  onToggleFavorite,
  cartCount,
  onPressCart,
}: ProductDetailsHeaderProps) {
  const colors = useThemeColors();
  return (
    <View style={[styles.wrapper, { backgroundColor: colors.background }]}>
      <View style={styles.row}>
        <Pressable
          onPress={onPressBack}
          style={({ pressed }) => [styles.iconButton, { backgroundColor: colors.backgroundElement, borderColor: colors.border }, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={21} color={colors.text} />
        </Pressable>

        <View style={styles.logoContainer}>
          <ArtisanConnectLogo />
        </View>

        <View style={styles.actions}>
          <Pressable
            onPress={onToggleFavorite}
            style={({ pressed }) => [styles.iconButton, { backgroundColor: colors.backgroundElement, borderColor: colors.border }, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityState={{ selected: isFavorite }}
            accessibilityLabel={isFavorite ? 'Remove from wishlist' : 'Add to wishlist'}>
            <Ionicons
              name={isFavorite ? 'heart' : 'heart-outline'}
              size={21}
              color={isFavorite ? colors.accent : colors.text}
            />
          </Pressable>

          <Pressable
            onPress={onPressCart}
            style={({ pressed }) => [styles.iconButton, { backgroundColor: colors.backgroundElement, borderColor: colors.border }, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={`Shopping cart, ${cartCount} items`}>
            <Ionicons name="bag-outline" size={21} color={colors.text} />
            {cartCount > 0 ? (
              <View style={[styles.badge, { backgroundColor: colors.accent, borderColor: colors.background }]}>
                <Text style={[styles.badgeText, { color: colors.background }]}>{cartCount > 99 ? '99+' : cartCount}</Text>
              </View>
            ) : null}
          </Pressable>
        </View>
      </View>

      <TibebAccentStrip />
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    backgroundColor: Palette.warmIvory,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    gap: Spacing.sm,
  },
  logoContainer: {
    flex: 1,
    alignItems: 'center',
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.72,
  },
  badge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: Palette.terracotta,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: Palette.warmIvory,
  },
  badgeText: {
    fontFamily: FontFamilies.bodyBold,
    fontSize: 10,
    lineHeight: 12,
    color: Palette.surface,
  },
});
