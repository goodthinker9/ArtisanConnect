import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { FontFamilies, Palette, Radius } from '@/constants/theme';
import { OrderStatus } from '@/data/ordersData';

interface OrderStatusBadgeProps {
  status: OrderStatus;
}

const STATUS_CONFIG: Record<
  OrderStatus,
  {
    bg: string;
    text: string;
    icon: keyof typeof Ionicons.glyphMap;
  }
> = {
  Pending: {
    bg: Palette.terracottaSoft,
    text: Palette.terracottaDark,
    icon: 'time-outline',
  },
  Confirmed: {
    bg: Palette.forestGreenSoft,
    text: Palette.forestGreen,
    icon: 'checkmark-circle-outline',
  },
  Processing: {
    bg: '#F7EEDB',
    text: '#8A5B14',
    icon: 'construct-outline',
  },
  Shipped: {
    bg: Palette.forestGreenSoft,
    text: Palette.forestGreenDark,
    icon: 'car-outline',
  },
  Delivered: {
    bg: Palette.forestGreen,
    text: Palette.surface,
    icon: 'checkmark-done-circle-outline',
  },
  Cancelled: {
    bg: '#FBEAEA',
    text: Palette.error,
    icon: 'close-circle-outline',
  },
};

export function OrderStatusBadge({ status }: OrderStatusBadgeProps) {
  const config = STATUS_CONFIG[status];

  return (
    <View
      style={[styles.badge, { backgroundColor: config.bg }]}
      accessibilityLabel={`Order status: ${status}`}>
      <Ionicons name={config.icon} size={13} color={config.text} />
      <Text style={[styles.label, { color: config.text }]}>{status}</Text>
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
