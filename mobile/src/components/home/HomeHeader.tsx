import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { FontFamilies, Palette, Spacing } from '@/constants/theme';

import { ArtisanConnectLogo } from './ArtisanConnectLogo';
import { TibebAccentStrip } from './TibebAccentStrip';

interface HomeHeaderProps {
  cartCount: number;
  unreadCount?: number;
  onPressCart: () => void;
  onPressNotifications: () => void;
}

export function HomeHeader({
  cartCount,
  unreadCount = 0,
  onPressCart,
  onPressNotifications,
}: HomeHeaderProps) {
  return (
    <View style={styles.wrapper}>
      <View style={styles.row}>
        <ArtisanConnectLogo />

        <View style={styles.actions}>
          <Pressable
            onPress={onPressCart}
            style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={`Shopping cart, ${cartCount} ${cartCount === 1 ? 'item' : 'items'}`}>
            <Ionicons name="bag-outline" size={22} color={Palette.charcoal} />
            {cartCount > 0 ? (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{cartCount > 99 ? '99+' : cartCount}</Text>
              </View>
            ) : null}
          </Pressable>

          <Pressable
            onPress={onPressNotifications}
            style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Notifications"
            accessibilityHint={
              unreadCount > 0
                ? `${unreadCount > 99 ? '99+' : unreadCount} unread notifications`
                : undefined
            }>
            <Ionicons name="notifications-outline" size={22} color={Palette.charcoal} />
            {unreadCount > 0 ? (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>
                  {unreadCount > 99 ? '99+' : unreadCount}
                </Text>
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
