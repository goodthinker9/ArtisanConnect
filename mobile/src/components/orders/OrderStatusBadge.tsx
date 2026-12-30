import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { FontFamilies, Radius } from '@/constants/theme';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';
import { getOrderStatusBadgeMeta } from '@/utils/orderFormatting';

interface OrderStatusBadgeProps {
  status: string;
}

export function OrderStatusBadge({ status }: OrderStatusBadgeProps) {
  const colors = useThemeColors();
  const { resolvedTheme } = useThemeContext();
  const config = getOrderStatusBadgeMeta(status, resolvedTheme, colors);

  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: config.bg,
          borderColor: config.bg,
        },
      ]}
      accessibilityLabel={`Order status: ${config.label}`}>
      <Ionicons name={config.icon} size={13} color={config.text} />
      <Text style={[styles.label, { color: config.text }]}>{config.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  label: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11.5,
    letterSpacing: 0.1,
  },
});
