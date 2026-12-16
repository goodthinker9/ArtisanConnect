import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';
import { FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';

interface CartHeaderProps {
  totalQuantity: number;
  onPressBack: () => void;
}

export function CartHeader({ totalQuantity, onPressBack }: CartHeaderProps) {
  return (
    <View style={styles.wrapper}>
      <View style={styles.row}>
        <Pressable
          onPress={onPressBack}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={21} color={Palette.charcoal} />
        </Pressable>

        <Text style={styles.title} numberOfLines={1}>
          Shopping Cart
        </Text>

        <View style={styles.countBadge}>
          <Text style={styles.countText}>
            {totalQuantity} {totalQuantity === 1 ? 'item' : 'items'}
          </Text>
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
    fontSize: 21,
    color: Palette.charcoal,
    textAlign: 'center',
  },
  countBadge: {
    minWidth: 64,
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
  pressed: {
    opacity: 0.72,
  },
});
