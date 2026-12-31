import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AuthButton } from '@/components/auth/AuthButton';
import { ArtisanConnectLogo } from '@/components/home/ArtisanConnectLogo';
import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';
import { FontFamilies, MaxContentWidth, Palette, Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';
import { useThemeColors } from '@/context/ThemeContext';

/**
 * Shown when the server cannot be reached while verifying a stored session.
 * The session is preserved; the user can retry or sign out.
 */
export function IdentityUnavailableScreen() {
  const { retryIdentityVerification, signOut } = useAuth();
  const colors = useThemeColors();
  const [retrying, setRetrying] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const handleRetry = async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      await retryIdentityVerification();
    } finally {
      setRetrying(false);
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
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <ArtisanConnectLogo />
      </View>
      <TibebAccentStrip />

      <View style={styles.contentWrapper}>
        <View style={[styles.card, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
          <View style={[styles.iconCircle, { backgroundColor: colors.backgroundSelected }]}>
            <Ionicons name="cloud-offline-outline" size={30} color={colors.secondaryAccent} />
          </View>

          <Text style={[styles.title, { color: colors.text }]}>We Could Not Verify Your Account</Text>
          <Text style={[styles.description, { color: colors.textSecondary }]}>
            Your saved session is safe on this device, but the account service could not be
            reached. Check your internet connection and try again.
          </Text>

          <View style={styles.actions}>
            <AuthButton
              label="Try Again"
              onPress={handleRetry}
              loading={retrying}
              icon="refresh-outline"
              accessibilityLabel="Try verifying your account again"
            />
            <AuthButton
              label="Sign Out"
              variant="secondary"
              onPress={handleSignOut}
              loading={signingOut}
              icon="log-out-outline"
              accessibilityLabel="Sign out of your account"
            />
          </View>

          <Text style={[styles.footnote, { color: colors.textSecondary }]}>
            You stay signed in while offline. Signing out removes the saved session from this
            device.
          </Text>
        </View>
      </View>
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
  contentWrapper: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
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
    fontSize: 21,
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
  },
  footnote: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    lineHeight: 17,
    color: Palette.textMuted,
    textAlign: 'center',
    marginTop: Spacing.xs,
  },
});
