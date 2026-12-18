import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { AuthButton } from '@/components/auth/AuthButton';
import {
  CardShadow,
  FontFamilies,
  MaxContentWidth,
  Palette,
  Radius,
  Spacing,
} from '@/constants/theme';

interface GuestSignInPanelProps {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  description: string;
}

export function GuestSignInPanel({ icon, title, description }: GuestSignInPanelProps) {
  return (
    <View style={styles.card}>
      <View style={styles.iconCircle}>
        <Ionicons name={icon} size={30} color={Palette.forestGreen} />
      </View>

      <Text style={styles.title}>{title}</Text>
      <Text style={styles.description}>{description}</Text>

      <View style={styles.actions}>
        <AuthButton
          label="Sign In"
          onPress={() => router.push('/login')}
          icon="log-in-outline"
          accessibilityLabel="Sign in to your account"
        />
        <AuthButton
          label="Create Account"
          variant="secondary"
          onPress={() => router.push('/sign-up')}
          icon="person-add-outline"
          accessibilityLabel="Create a new account"
        />
      </View>

      <Text style={styles.footnote}>
        You can keep browsing as a guest. Sign in only when you need your account or checkout.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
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
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Palette.forestGreenSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.xs,
  },
  title: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 20,
    color: Palette.charcoal,
    textAlign: 'center',
  },
  description: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    lineHeight: 21,
    color: Palette.textSecondary,
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  actions: {
    width: '100%',
    gap: Spacing.sm,
    marginBottom: Spacing.xs,
  },
  footnote: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    lineHeight: 17,
    color: Palette.textMuted,
    textAlign: 'center',
  },
});
