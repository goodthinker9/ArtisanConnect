import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';
import { FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';

interface CartHeaderProps {
  totalQuantity: number;
  onPressBack: () => void;
  showClear?: boolean;
  clearing?: boolean;
  onPressClear?: () => void;
}

export function CartHeader({
  totalQuantity,
  onPressBack,
  showClear = false,
  clearing = false,
  onPressClear,
}: CartHeaderProps) {
  const colors = useThemeColors();
  return (
    <View style={[styles.wrapper, { backgroundColor: colors.background }]}>
      <View style={styles.row}>
        <Pressable
          onPress={onPressBack}
          style={({ pressed }) => [styles.backButton, { backgroundColor: colors.backgroundElement, borderColor: colors.border }, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={21} color={colors.text} />
        </Pressable>

        <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
          Shopping Cart
        </Text>

        <View style={styles.rightActions}>
          {showClear && onPressClear ? (
            <Pressable
              disabled={clearing}
              onPress={onPressClear}
              style={({ pressed }) => [
                styles.clearButton,
                clearing && styles.disabled,
                pressed && !clearing && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityState={{ disabled: clearing, busy: clearing }}
              accessibilityLabel="Clear cart">
              {clearing ? (
                <ActivityIndicator size="small" color={colors.accent} />
              ) : (
                <Text style={[styles.clearText, { color: colors.accent }]}>Clear</Text>
              )}
            </Pressable>
          ) : null}

          <View style={[styles.countBadge, { backgroundColor: colors.backgroundSelected }]}>
            <Text style={[styles.countText, { color: colors.secondaryAccent }]}>
              {totalQuantity} {totalQuantity === 1 ? 'item' : 'items'}
            </Text>
          </View>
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
  title: {
    flex: 1,
    fontFamily: FontFamilies.headingBold,
    fontSize: 20,
    color: Palette.charcoal,
    textAlign: 'center',
  },
  rightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  clearButton: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: '#E5B4B4',
    backgroundColor: '#FBEAEA',
    minHeight: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11.5,
    color: Palette.error,
  },
  countBadge: {
    minWidth: 60,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
    backgroundColor: Palette.forestGreenSoft,
    alignItems: 'center',
  },
  countText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11.5,
    color: Palette.forestGreen,
  },
  disabled: {
    opacity: 0.5,
  },
  pressed: {
    opacity: 0.72,
  },
});
