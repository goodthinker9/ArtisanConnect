import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { FontFamilies, Palette, Radius } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';
import { ProductStatus } from '@/types/product';

interface ProductStatusBadgeProps {
  status: ProductStatus;
}

export function ProductStatusBadge({ status }: ProductStatusBadgeProps) {
  const colors = useThemeColors();
  const themeColors = colors as typeof colors & { error?: string };
  const errorColor = themeColors.error ?? Palette.error;

  const config = STATUS_CONFIG(status, colors, errorColor);

  return (
    <View
      style={[styles.badge, { backgroundColor: config.bg }]}
      accessibilityLabel={`Product status: ${config.label}`}>
      <Ionicons name={config.icon} size={13} color={config.text} />
      <Text style={[styles.label, { color: config.text }]}>{config.label}</Text>
    </View>
  );
}

function STATUS_CONFIG(
  status: ProductStatus,
  colors: ReturnType<typeof useThemeColors>,
  errorColor: string
): {
  label: string;
  bg: string;
  text: string;
  icon: keyof typeof Ionicons.glyphMap;
} {
  switch (status) {
    case 'draft':
      return {
        label: 'Draft',
        bg: colors.backgroundSelected,
        text: colors.textSecondary,
        icon: 'document-text-outline',
      };
    case 'pending':
      return {
        label: 'Pending Review',
        bg: colors.backgroundSelected,
        text: colors.accent,
        icon: 'time-outline',
      };
    case 'published':
      return {
        label: 'Published',
        bg: colors.backgroundSelected,
        text: colors.secondaryAccent,
        icon: 'checkmark-circle-outline',
      };
    case 'rejected':
      return {
        label: 'Rejected',
        bg: colors.backgroundSelected,
        text: errorColor,
        icon: 'close-circle-outline',
      };
    case 'archived':
      return {
        label: 'Archived',
        bg: colors.backgroundSelected,
        text: colors.textSecondary,
        icon: 'archive-outline',
      };
    default:
      return {
        label: status,
        bg: colors.backgroundSelected,
        text: colors.textSecondary,
        icon: 'help-circle-outline' as const,
      };
  }
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  label: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11.5,
  },
});