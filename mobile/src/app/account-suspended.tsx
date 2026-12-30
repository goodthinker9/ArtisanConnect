import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AuthButton } from '@/components/auth/AuthButton';
import { ArtisanConnectLogo } from '@/components/home/ArtisanConnectLogo';
import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';
import {
  CardShadow,
  FontFamilies,
  MaxContentWidth,
  Palette,
  Radius,
  Spacing,
} from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';

export default function AccountSuspendedScreen() {
  const colors = useThemeColors();
  const { resolvedTheme } = useThemeContext();
  const isDark = resolvedTheme === 'dark';
  const errorColor = (colors as { error?: string }).error ?? Palette.error;
  const { retryIdentityVerification, signOut } = useAuth();
  const [checking, setChecking] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const handleCheckAgain = async () => {
    if (checking) return;
    setChecking(true);
    try {
      await retryIdentityVerification();
    } finally {
      setChecking(false);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <SafeAreaView
      testID="account-suspended-screen"
      style={[styles.safeArea, isDark && { backgroundColor: colors.background }]}
      edges={['top', 'bottom']}>
      <View style={styles.header}>
        <ArtisanConnectLogo />
      </View>
      <TibebAccentStrip />

      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View
          testID="account-suspended-card"
          style={[
            styles.card,
            isDark && { backgroundColor: colors.backgroundElement, borderColor: colors.border },
          ]}>
          <View
            testID="account-suspended-icon-circle"
            style={[styles.iconCircle, isDark && { backgroundColor: colors.backgroundSelected }]}>
            <Ionicons
              name="lock-closed-outline"
              size={30}
              color={isDark ? errorColor : Palette.error}
            />
          </View>

          <Text style={[styles.title, isDark && { color: colors.text }]}>Account Suspended</Text>
          <Text style={[styles.description, isDark && { color: colors.textSecondary }]}>
            Your ArtisanConnect account is not active right now. Account features and checkout are
            unavailable until an administrator reactivates your account.
          </Text>
          <Text style={[styles.description, isDark && { color: colors.textSecondary }]}>
            If you think this is a mistake, contact ArtisanConnect support.
          </Text>

          <View style={styles.actions}>
            <AuthButton
              label="Check Again"
              onPress={handleCheckAgain}
              loading={checking}
              icon="refresh-outline"
              accessibilityLabel="Check account status again"
            />
            <AuthButton
              label="Sign Out and Browse as Guest"
              variant="secondary"
              onPress={handleSignOut}
              loading={signingOut}
              icon="log-out-outline"
              accessibilityLabel="Sign out and browse as a guest"
            />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Palette.warmIvory,
  },
  header: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
  },
  scrollContent: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  card: {
    width: '100%',
    maxWidth: Math.min(MaxContentWidth, 480),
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
    backgroundColor: '#FBEAEA',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.xs,
  },
  title: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 22,
    color: Palette.charcoal,
    textAlign: 'center',
  },
  description: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    lineHeight: 21,
    color: Palette.textSecondary,
    textAlign: 'center',
  },
  actions: {
    width: '100%',
    gap: Spacing.sm,
    marginTop: Spacing.md,
  },
});
