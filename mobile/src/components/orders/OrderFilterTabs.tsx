import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';
import { ORDER_STATUS_FILTERS, OrderStatusFilter } from '@/utils/orderFormatting';

interface OrderFilterTabsProps {
  selectedFilter: OrderStatusFilter;
  disabled?: boolean;
  onSelectFilter: (filterKey: OrderStatusFilter) => void;
}

export function OrderFilterTabs({
  selectedFilter,
  disabled = false,
  onSelectFilter,
}: OrderFilterTabsProps) {
  const colors = useThemeColors();
  return (
    <View style={styles.wrapper}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}>
        {ORDER_STATUS_FILTERS.map((filter) => {
          const isSelected = selectedFilter === filter.key;

          return (
            <Pressable
              key={filter.key}
              onPress={() => onSelectFilter(filter.key)}
              disabled={disabled}
              hitSlop={4}
              style={({ pressed }) => [
                styles.chip,
                { backgroundColor: colors.backgroundElement, borderColor: colors.border },
                isSelected && [styles.chipSelected, { backgroundColor: colors.secondaryAccent, borderColor: colors.secondaryAccent }],
                disabled && styles.disabled,
                pressed && !disabled && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected, disabled }}
              accessibilityLabel={`Filter orders by ${filter.label}`}>
              {isSelected ? <View style={[styles.selectedDot, { backgroundColor: colors.accent }]} /> : null}
              <Text style={[styles.label, { color: colors.text }, isSelected && [styles.labelSelected, { color: colors.background }]]}>
                {filter.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    paddingVertical: Spacing.xs,
  },
  scrollContent: {
    paddingHorizontal: Spacing.md,
    gap: Spacing.sm,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.pill,
    paddingVertical: 7,
    paddingHorizontal: 14,
  },
  chipSelected: {
    backgroundColor: Palette.forestGreen,
    borderColor: Palette.forestGreen,
  },
  selectedDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Palette.gold,
  },
  label: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    color: Palette.charcoal,
  },
  labelSelected: {
    fontFamily: FontFamilies.bodySemiBold,
    color: Palette.surface,
  },
  disabled: {
    opacity: 0.65,
  },
  pressed: {
    opacity: 0.82,
  },
});
