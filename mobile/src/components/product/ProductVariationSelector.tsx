import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
import { CartProductVariationGroup, SelectedVariations } from '@/context/CartContext';

interface ProductVariationSelectorProps {
  groups: CartProductVariationGroup[];
  selectedVariations: SelectedVariations;
  onSelectOption: (groupId: string, optionId: string) => void;
  disabled?: boolean;
}

export function ProductVariationSelector({
  groups,
  selectedVariations,
  onSelectOption,
  disabled = false,
}: ProductVariationSelectorProps) {
  if (groups.length === 0) {
    return null;
  }

  return (
    <View style={styles.section}>
      {groups.map((group) => {
        const selectedOptionId = selectedVariations[group.id];
        const selectedOption = group.options.find(
          (opt) => opt.id === selectedOptionId || opt.label === selectedOptionId
        );
        const selectedLabel = selectedOption?.label ?? '';
        const needsSelection = group.required && !selectedLabel;

        return (
          <View key={group.id} style={styles.group}>
            <View style={styles.groupHeader}>
              <Text style={styles.groupTitle}>{group.name}</Text>
              {group.required ? (
                <Text
                  style={[
                    styles.requirementLabel,
                    needsSelection
                      ? styles.requirementPending
                      : styles.requirementSatisfied,
                  ]}>
                  {selectedLabel ? selectedLabel : 'Required — Select an option'}
                </Text>
              ) : (
                <Text style={styles.optionalLabel}>
                  {selectedLabel ? selectedLabel : 'Optional'}
                </Text>
              )}
            </View>

            <View style={styles.optionsWrap}>
              {group.options.map((option) => {
                const isSelected =
                  selectedOptionId === option.id || selectedOptionId === option.label;
                const isOptionDisabled = disabled || !option.available;

                return (
                  <Pressable
                    key={option.id}
                    disabled={isOptionDisabled}
                    onPress={() => onSelectOption(group.id, option.id)}
                    style={({ pressed }) => [
                      styles.optionChip,
                      isSelected && styles.optionChipSelected,
                      !option.available && styles.optionChipUnavailable,
                      pressed && !isOptionDisabled && styles.pressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityState={{
                      selected: isSelected,
                      disabled: isOptionDisabled,
                    }}
                    accessibilityLabel={
                      option.available
                        ? `${group.name}: ${option.label}`
                        : `${group.name}: ${option.label}, unavailable`
                    }>
                    <Text
                      style={[
                        styles.optionText,
                        isSelected && styles.optionTextSelected,
                        !option.available && styles.optionTextUnavailable,
                      ]}>
                      {option.label}
                    </Text>
                    {!option.available ? (
                      <Text style={styles.unavailableTag}>Unavailable</Text>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    gap: Spacing.lg,
  },
  group: {
    gap: Spacing.sm,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    flexWrap: 'wrap',
  },
  groupTitle: {
    fontFamily: FontFamilies.headingSemiBold,
    fontSize: 16,
    color: Palette.charcoal,
  },
  requirementLabel: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
  },
  requirementPending: {
    color: Palette.terracotta,
  },
  requirementSatisfied: {
    color: Palette.forestGreen,
  },
  optionalLabel: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    color: Palette.textSecondary,
  },
  optionsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  optionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.md,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  optionChipSelected: {
    backgroundColor: Palette.forestGreen,
    borderColor: Palette.forestGreen,
  },
  optionChipUnavailable: {
    backgroundColor: Palette.surfaceMuted,
    borderColor: Palette.border,
    opacity: 0.65,
  },
  optionText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13.5,
    color: Palette.charcoal,
  },
  optionTextSelected: {
    fontFamily: FontFamilies.bodySemiBold,
    color: Palette.surface,
  },
  optionTextUnavailable: {
    textDecorationLine: 'line-through',
    color: Palette.textSecondary,
  },
  unavailableTag: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 11,
    color: Palette.textMuted,
  },
  pressed: {
    opacity: 0.8,
  },
});
