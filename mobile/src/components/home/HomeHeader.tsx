import { Ionicons } from '@expo/vector-icons';
import React, { useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { FontFamilies, Palette, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';

import { ArtisanConnectLogo } from './ArtisanConnectLogo';
import { TibebAccentStrip } from './TibebAccentStrip';

export const APPEARANCE_TAP_COOLDOWN_MS = 350;

interface HomeHeaderProps {
  cartCount: number;
  unreadCount?: number;
  onPressCart: () => void;
  onPressNotifications: () => void;
  appearancePreference?: 'light' | 'dark' | 'system';
  onCycleAppearance?: () => void;
}

export function HomeHeader({
  cartCount,
  unreadCount = 0,
  onPressCart,
  onPressNotifications,
  appearancePreference = 'system',
  onCycleAppearance,
}: HomeHeaderProps) {
  const colors = useThemeColors();
  const lastCycleAtRef = useRef<number>(0);

  const handlePress = () => {
    if (!onCycleAppearance) {
      return;
    }
    const now = Date.now();
    if (
      lastCycleAtRef.current !== 0 &&
      now - lastCycleAtRef.current < APPEARANCE_TAP_COOLDOWN_MS
    ) {
      return;
    }
    lastCycleAtRef.current = now;
    onCycleAppearance();
  };

  const appearanceIcon =
    appearancePreference === 'light'
      ? 'sunny-outline'
      : appearancePreference === 'dark'
        ? 'moon-outline'
        : 'desktop-outline';
  const nextAppearance =
    appearancePreference === 'light'
      ? 'dark'
      : appearancePreference === 'dark'
        ? 'system'
        : 'light';
  const appearanceLabel = `Appearance, current mode ${appearancePreference}. Tap to switch to ${nextAppearance}.`;
  return (
    <View style={[styles.wrapper, { backgroundColor: colors.background }]}>
      <View style={styles.row}>
        <ArtisanConnectLogo />

        <View style={styles.actions}>
          <Pressable
            onPress={onPressCart}
            style={({ pressed }) => [
              styles.iconButton,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={`Shopping cart, ${cartCount} ${cartCount === 1 ? 'item' : 'items'}`}>
            <Ionicons name="bag-outline" size={22} color={colors.text} />
            {cartCount > 0 ? (
              <View
                testID="home-cart-badge"
                style={[
                  styles.badge,
                  {
                    backgroundColor: colors.accent,
                    borderColor: colors.background,
                  },
                ]}>
                <Text
                  testID="home-cart-badge-text"
                  style={[styles.badgeText, { color: colors.background }]}>
                  {cartCount > 99 ? '99+' : cartCount}
                </Text>
              </View>
            ) : null}
          </Pressable>

          <Pressable
            onPress={onPressNotifications}
            style={({ pressed }) => [
              styles.iconButton,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Notifications"
            accessibilityHint={
              unreadCount > 0
                ? `${unreadCount > 99 ? '99+' : unreadCount} unread notifications`
                : undefined
            }>
            <Ionicons name="notifications-outline" size={22} color={colors.text} />
            {unreadCount > 0 ? (
              <View
                testID="home-notifications-badge"
                style={[
                  styles.badge,
                  {
                    backgroundColor: colors.accent,
                    borderColor: colors.background,
                  },
                ]}>
                <Text
                  testID="home-notifications-badge-text"
                  style={[styles.badgeText, { color: colors.background }]}>
                  {unreadCount > 99 ? '99+' : unreadCount}
                </Text>
              </View>
            ) : null}
          </Pressable>

          <Pressable
            testID="home-appearance-control"
            onPress={handlePress}
            style={({ pressed }) => [
              styles.iconButton,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={appearanceLabel}>
            <Ionicons name={appearanceIcon} size={22} color={colors.text} />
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
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  iconButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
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
