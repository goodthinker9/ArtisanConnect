import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { CardShadow, FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';

export type PaymentMethodPlaceholderId = 'chapa' | 'other';

export interface PaymentMethodPlaceholder {
  id: PaymentMethodPlaceholderId;
  title: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
}

export const PAYMENT_PLACEHOLDER_OPTIONS: PaymentMethodPlaceholder[] = [
  {
    id: 'chapa',
    title: 'Chapa Secure Checkout',
    subtitle: 'Pay in ETB with Telebirr, CBE Birr, cards, or supported Ethiopian banks',
    icon: 'card-outline',
  },
];

interface CheckoutPaymentSectionProps {
  selectedMethod: PaymentMethodPlaceholderId;
  onSelectMethod: (methodId: PaymentMethodPlaceholderId) => void;
}

export function CheckoutPaymentSection({
  selectedMethod,
  onSelectMethod,
}: CheckoutPaymentSectionProps) {
  const colors = useThemeColors();
  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Payment Method</Text>
        <View style={[styles.badge, { backgroundColor: colors.backgroundSelected }]}>
          <Text style={[styles.badgeText, { color: colors.secondaryAccent }]}>Chapa Ready</Text>
        </View>
      </View>

      <View style={[styles.card, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
        <Text style={[styles.disclaimer, { color: colors.textSecondary, backgroundColor: colors.backgroundSelected }]}>
          Your order is created first as pending payment, then you will complete payment on
          Chapa&apos;s secure hosted checkout page. Confirmation is always verified by the
          server before your order is confirmed.
        </Text>

        <View style={styles.optionsList}>
          {PAYMENT_PLACEHOLDER_OPTIONS.map((option) => {
            const isSelected = selectedMethod === option.id;
            return (
              <Pressable
                key={option.id}
                onPress={() => onSelectMethod(option.id)}
                style={({ pressed }) => [
                  styles.optionRow,
                  { borderColor: colors.border, backgroundColor: colors.backgroundElement },
                  isSelected && [styles.optionRowSelected, { borderColor: colors.accent, backgroundColor: colors.backgroundSelected }],
                  pressed && styles.pressed,
                ]}
                accessibilityRole="radio"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={option.title}>
                <View style={[styles.radioOuter, { borderColor: colors.textSecondary }, isSelected && [styles.radioOuterSelected, { borderColor: colors.accent }] ]}>
                  {isSelected ? <View style={[styles.radioInner, { backgroundColor: colors.accent }]} /> : null}
                </View>

                <View style={[styles.optionIconBox, { backgroundColor: colors.backgroundSelected }]}>
                  <Ionicons
                    name={option.icon}
                    size={19}
                    color={isSelected ? colors.secondaryAccent : colors.textSecondary}
                  />
                </View>

                <View style={styles.optionCopy}>
                  <Text style={[styles.optionTitle, { color: colors.text }]}>{option.title}</Text>
                  <Text style={[styles.optionSubtitle, { color: colors.textSecondary }]}>{option.subtitle}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 18,
    color: Palette.charcoal,
  },
  badge: {
    backgroundColor: Palette.forestGreenSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  badgeText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11,
    color: Palette.forestGreen,
  },
  card: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.lg,
    gap: Spacing.md,
    ...CardShadow,
  },
  disclaimer: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
    lineHeight: 18,
    color: Palette.textSecondary,
    backgroundColor: Palette.warmIvory,
    padding: Spacing.sm,
    borderRadius: Radius.sm,
  },
  optionsList: {
    gap: Spacing.sm,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.md,
    padding: Spacing.md,
    backgroundColor: Palette.surface,
  },
  optionRowSelected: {
    borderColor: Palette.terracotta,
    backgroundColor: Palette.warmIvory,
  },
  radioOuter: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.8,
    borderColor: Palette.textMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOuterSelected: {
    borderColor: Palette.terracotta,
  },
  radioInner: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: Palette.terracotta,
  },
  optionIconBox: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Palette.forestGreenSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionCopy: {
    flex: 1,
    gap: 2,
  },
  optionTitle: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.charcoal,
  },
  optionSubtitle: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    lineHeight: 16,
    color: Palette.textSecondary,
  },
  pressed: {
    opacity: 0.85,
  },
});
