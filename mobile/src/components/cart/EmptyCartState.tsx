import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { CardShadow, FontFamilies, MaxContentWidth, Palette, Radius, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';

interface EmptyCartStateProps {
  onPressExplore: () => void;
}

export function EmptyCartState({ onPressExplore }: EmptyCartStateProps) {
  const colors = useThemeColors();
  return (
    <View style={styles.wrapper}>
      <View style={[styles.card, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
        <View style={[styles.iconCircle, { backgroundColor: colors.backgroundSelected }]}>
          <Ionicons name="bag-outline" size={32} color={colors.accent} />
        </View>

        <Text style={[styles.title, { color: colors.text }]}>Your Cart is Empty</Text>
        <Text style={[styles.description, { color: colors.textSecondary }]}>
          Browse handwoven Ethiopian Netela, Gabi, Habesha Kemis, pottery, jewelry, and
          woven baskets crafted by local artisans.
        </Text>

        <Pressable
          onPress={onPressExplore}
          style={({ pressed }) => [styles.exploreButton, { backgroundColor: colors.secondaryAccent }, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Explore Products">
          <Ionicons name="compass-outline" size={18} color={colors.background} />
          <Text style={[styles.exploreText, { color: colors.background }]}>Explore Products</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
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
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: Palette.terracottaSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.xs,
  },
  title: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 21,
    color: Palette.charcoal,
    textAlign: 'center',
  },
  description: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    lineHeight: 21,
    color: Palette.textSecondary,
    textAlign: 'center',
    marginBottom: Spacing.md,
  },
  exploreButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Palette.forestGreen,
    paddingHorizontal: Spacing.xl,
    paddingVertical: 12,
    borderRadius: Radius.pill,
  },
  exploreText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14.5,
    color: Palette.surface,
  },
  pressed: {
    opacity: 0.85,
  },
});
