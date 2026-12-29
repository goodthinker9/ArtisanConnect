import { Ionicons } from '@expo/vector-icons';
import { TabListProps, TabTriggerSlotProps } from 'expo-router/ui';
import React, { ComponentProps } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FontFamilies, Palette, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';

export type BottomNavTabKey = 'home' | 'explore' | 'wishlist' | 'orders' | 'profile';

const TAB_ICONS: Record<
  BottomNavTabKey,
  { active: keyof typeof Ionicons.glyphMap; inactive: keyof typeof Ionicons.glyphMap }
> = {
  home: { active: 'home', inactive: 'home-outline' },
  explore: { active: 'compass', inactive: 'compass-outline' },
  wishlist: { active: 'heart', inactive: 'heart-outline' },
  orders: { active: 'receipt', inactive: 'receipt-outline' },
  profile: { active: 'person', inactive: 'person-outline' },
};

interface BottomNavButtonProps
  extends Omit<TabTriggerSlotProps, 'ref'>,
    Pick<ComponentProps<typeof Pressable>, 'ref'> {
  tabKey: BottomNavTabKey;
  label: string;
  badgeCount?: number;
}

export function BottomNavButton({
  tabKey,
  label,
  badgeCount,
  isFocused,
  ...props
}: BottomNavButtonProps) {
  const colors = useThemeColors();
  const icons = TAB_ICONS[tabKey];
  const color = isFocused ? colors.accent : colors.textSecondary;

  return (
    <Pressable
      {...props}
      style={({ pressed }) => [styles.tabButton, pressed && styles.pressed]}
      accessibilityRole="tab"
      accessibilityState={{ selected: Boolean(isFocused) }}
      accessibilityLabel={
        badgeCount && badgeCount > 0 ? `${label}, ${badgeCount} saved` : label
      }>
      <View style={[styles.iconPill, { backgroundColor: isFocused ? colors.backgroundSelected : 'transparent' }]}>
        <Ionicons
          name={isFocused ? icons.active : icons.inactive}
          size={21}
          color={color}
        />
        {badgeCount && badgeCount > 0 ? (
          <View style={[styles.dotBadge, { backgroundColor: colors.secondaryAccent }]}>
            <Text style={[styles.dotBadgeText, { color: colors.background }]}>{badgeCount > 9 ? '9+' : badgeCount}</Text>
          </View>
        ) : null}
      </View>
      <Text
        style={[styles.tabLabel, { color: colors.textSecondary }, isFocused && [styles.tabLabelActive, { color: colors.accent }]]}
        numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

export function BottomNavigation({ style, ...props }: TabListProps) {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const bottomPadding = Math.max(insets.bottom, Platform.OS === 'android' ? 10 : 8);

  return (
    <View
      {...props}
      style={[
        styles.bar,
        { backgroundColor: colors.backgroundElement, borderTopColor: colors.border },
        style,
        {
          paddingBottom: bottomPadding,
        },
      ]}>
      {props.children}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: Palette.surface,
    borderTopWidth: 1,
    borderTopColor: Palette.border,
    paddingTop: Spacing.sm,
    paddingHorizontal: Spacing.xs,
  },
  tabButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    minHeight: 48,
  },
  iconPill: {
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconPillActive: {
    backgroundColor: Palette.terracottaSoft,
  },
  tabLabel: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 11,
    color: Palette.textSecondary,
  },
  tabLabelActive: {
    fontFamily: FontFamilies.bodySemiBold,
    color: Palette.terracotta,
  },
  dotBadge: {
    position: 'absolute',
    top: 0,
    right: 6,
    minWidth: 15,
    height: 15,
    borderRadius: 8,
    backgroundColor: Palette.forestGreen,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  dotBadgeText: {
    fontFamily: FontFamilies.bodyBold,
    fontSize: 9,
    color: Palette.surface,
  },
  pressed: {
    opacity: 0.75,
  },
});
