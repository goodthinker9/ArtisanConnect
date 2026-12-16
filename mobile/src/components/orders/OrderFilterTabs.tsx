import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
import { ORDER_FILTERS, OrderFilterKey } from '@/data/ordersData';

interface OrderFilterTabsProps {
  selectedFilter: OrderFilterKey;
  counts: Record<OrderFilterKey, number>;
  onSelectFilter: (filterKey: OrderFilterKey) => void;
}

export function OrderFilterTabs({
  selectedFilter,
  counts,
  onSelectFilter,
}: OrderFilterTabsProps) {
  return (
    <View style={styles.wrapper}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}>
        {ORDER_FILTERS.map((filter) => {
          const isSelected = selectedFilter === filter.key;
          const count = counts[filter.key];

          return (
            <Pressable
              key={filter.key}
              onPress={() => onSelectFilter(filter.key)}
              style={({ pressed }) => [
                styles.chip,
                isSelected && styles.chipSelected,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={`${filter.label} orders (${count})`}>
              <Text style={[styles.label, isSelected && styles.labelSelected]}>
                {filter.label}
              </Text>
              <View style={[styles.countPill, isSelected && styles.countPillSelected]}>
                <Text style={[styles.countText, isSelected && styles.countTextSelected]}>
                  {count}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    paddingVertical: Spacing.sm,
  },
  scrollContent: {
    paddingHorizontal: Spacing.lg,
    gap: Spacing.sm,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.pill,
    paddingVertical: 7,
    paddingLeft: 14,
    paddingRight: 8,
  },
  chipSelected: {
    backgroundColor: Palette.terracotta,
    borderColor: Palette.terracotta,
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
  countPill: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: Palette.warmIvory,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  countPillSelected: {
    backgroundColor: 'rgba(255, 255, 255, 0.24)',
  },
  countText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11,
    color: Palette.textSecondary,
  },
  countTextSelected: {
    color: Palette.surface,
  },
  pressed: {
    opacity: 0.82,
  },
});
