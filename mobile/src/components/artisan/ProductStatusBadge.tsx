import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { FontFamilies, Palette, Radius } from '@/constants/theme';
import { ProductStatus } from '@/types/product';

interface ProductStatusBadgeProps {
  status: ProductStatus;
}

const STATUS_CONFIG: Record<
  ProductStatus,
  {
    label: string;
    bg: string;
    text: string;
    icon: keyof typeof Ionicons.glyphMap;
  }
> = {
  draft: {
    label: 'Draft',
    bg: Palette.surfaceMuted,
    text: Palette.textSecondary,
    icon: 'document-text-outline',
  },
  pending: {
    label: 'Pending Review',
    bg: Palette.terracottaSoft,
    text: Palette.terracottaDark,
    icon: 'time-outline',
  },
  published: {
    label: 'Published',
    bg: Palette.forestGreenSoft,
    text: Palette.forestGreen,
    icon: 'checkmark-circle-outline',
  },
  rejected: {
    label: 'Rejected',
    bg: '#FBEAEA',
    text: Palette.error,
    icon: 'close-circle-outline',
  },
  archived: {
    label: 'Archived',
    bg: Palette.surfaceMuted,
    text: Palette.textMuted,
    icon: 'archive-outline',
  },
};

export function ProductStatusBadge({ status }: ProductStatusBadgeProps) {
  const config = STATUS_CONFIG[status] ?? {
    label: status,
    bg: Palette.surfaceMuted,
    text: Palette.textSecondary,
    icon: 'help-circle-outline' as const,
  };

  return (
    <View
      style={[styles.badge, { backgroundColor: config.bg }]}
      accessibilityLabel={`Product status: ${config.label}`}>
      <Ionicons name={config.icon} size={13} color={config.text} />
      <Text style={[styles.label, { color: config.text }]}>{config.label}</Text>
    </View>
  );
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
