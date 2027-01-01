import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';

export interface CatalogCategoryItem {
  id: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}

export function resolveCategoryIcon(
  iconName: string | null | undefined
): keyof typeof Ionicons.glyphMap {
  if (iconName && iconName in Ionicons.glyphMap) {
    return iconName as keyof typeof Ionicons.glyphMap;
  }
  return 'pricetag-outline';
}

interface CategoryListProps {
  categories: CatalogCategoryItem[];
  selectedCategoryId: string | null;
  onSelectCategory: (categoryId: string) => void;
}

export function CategoryList({
  categories,
  selectedCategoryId,
  onSelectCategory,
}: CategoryListProps) {
  const colors = useThemeColors();
  if (categories.length === 0) {
    return null;
  }

  return (
    <View style={styles.section}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}>
        {categories.map((category) => {
          const isSelected = selectedCategoryId === category.id;
          return (
            <Pressable
              key={category.id}
              onPress={() => onSelectCategory(category.id)}
              style={({ pressed }) => [
                styles.chip,
                {
                  backgroundColor: isSelected
                    ? colors.accent
                    : colors.backgroundElement,
                  borderColor: isSelected ? colors.accent : colors.border,
                },
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={`${category.label} category`}>
              <View
                style={[
                  styles.iconCircle,
                  {
                    backgroundColor: isSelected
                      ? 'rgba(255, 255, 255, 0.22)'
                      : colors.successSoft,
                  },
                ]}>
                <Ionicons
                  name={category.icon}
                  size={16}
                  color={isSelected ? colors.background : colors.secondaryAccent}
                />
              </View>
              <Text
                style={[
                  styles.label,
                  { color: isSelected ? colors.background : colors.text },
                  isSelected && styles.labelSelected,
                ]}
                numberOfLines={1}>
                {category.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.sm,
  },
  scrollContent: {
    paddingHorizontal: Spacing.lg,
    gap: 10,
    alignItems: 'center',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 42,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.pill,
    paddingVertical: 5,
    paddingLeft: 6,
    paddingRight: 14,
    gap: 8,
  },
  iconCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: Palette.forestGreenSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    lineHeight: 18,
    letterSpacing: 0.1,
    color: Palette.charcoal,
  },
  labelSelected: {
    fontFamily: FontFamilies.bodySemiBold,
  },
  pressed: {
    opacity: 0.8,
  },
});
