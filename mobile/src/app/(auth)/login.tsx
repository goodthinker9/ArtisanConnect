import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AuthButton } from '@/components/auth/AuthButton';
import { AuthTextField } from '@/components/auth/AuthTextField';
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

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function LoginScreen() {
  const colors = useThemeColors();
  const { resolvedTheme } = useThemeContext();
  const isDark = resolvedTheme === 'dark';
  const errorColor = (colors as { error?: string }).error ?? Palette.error;
  const { signIn, isConfigured } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState<string | undefined>();
  const [passwordError, setPasswordError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Synchronous guard: React state updates do not block two presses in the same frame.
  const submittingRef = useRef(false);

  const handleSubmit = async () => {
    if (submittingRef.current || submitting) return;
    const trimmedEmail = email.trim();
    const nextEmailError = !trimmedEmail
      ? 'Email address is required.'
      : !EMAIL_PATTERN.test(trimmedEmail)
        ? 'Enter a valid email address.'
        : undefined;
    const nextPasswordError = !password ? 'Password is required.' : undefined;

    setEmailError(nextEmailError);
    setPasswordError(nextPasswordError);
    setFormError(null);

    if (nextEmailError || nextPasswordError) return;

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const result = await signIn(trimmedEmail, password);
      if (!result.ok) {
        setFormError(result.message ?? 'Could not sign in. Please try again.');
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView
      testID="login-screen"
      style={[styles.safeArea, isDark && { backgroundColor: colors.background }]}
      edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <View style={styles.innerColumn}>
            <View style={styles.brandBlock}>
              <ArtisanConnectLogo />
              <TibebAccentStrip />
            </View>

            <View style={styles.headingBlock}>
              <Text style={[styles.title, isDark && { color: colors.text }]}>Welcome Back</Text>
              <Text style={[styles.subtitle, isDark && { color: colors.textSecondary }]}>
                Sign in to manage your ArtisanConnect account and checkout.
              </Text>
            </View>

            {!isConfigured ? (
              <View
                testID="login-setup-banner"
                style={[
                  styles.setupBanner,
                  isDark && {
                    backgroundColor: colors.backgroundSelected,
                    borderColor: colors.accent,
                  },
                ]}>
                <Ionicons
                  name="information-circle-outline"
                  size={18}
                  color={isDark ? colors.accent : Palette.terracotta}
                />
                <Text style={[styles.setupBannerText, isDark && { color: colors.accent }]}>
                  Authentication is not set up yet. Add your Supabase URL and publishable key to
                  mobile/.env, then restart the app.
                </Text>
              </View>
            ) : null}

            <View
              testID="login-card"
              style={[
                styles.card,
                isDark && {
                  backgroundColor: colors.backgroundElement,
                  borderColor: colors.border,
                },
              ]}>
              <AuthTextField
                label="Email Address"
                value={email}
                onChangeText={(text) => {
                  setEmail(text);
                  if (emailError) setEmailError(undefined);
                }}
                placeholder="you@example.com"
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                textContentType="emailAddress"
                error={emailError}
              />

              <AuthTextField
                label="Password"
                value={password}
                onChangeText={(text) => {
                  setPassword(text);
                  if (passwordError) setPasswordError(undefined);
                }}
                placeholder="Enter your password"
                secure
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="password"
                textContentType="password"
                error={passwordError}
              />

              {formError ? (
                <View
                  testID="login-error-banner"
                  style={[
                    styles.errorBanner,
                    isDark && {
                      backgroundColor: colors.backgroundSelected,
                      borderColor: errorColor,
                    },
                  ]}>
                  <Ionicons
                    name="alert-circle-outline"
                    size={18}
                    color={isDark ? errorColor : Palette.error}
                  />
                  <Text style={[styles.errorBannerText, isDark && { color: errorColor }]}>
                    {formError}
                  </Text>
                </View>
              ) : null}

              <AuthButton
                label="Sign In"
                onPress={handleSubmit}
                loading={submitting}
                icon="log-in-outline"
                accessibilityLabel="Sign in"
              />
            </View>

            <View style={styles.footerBlock}>
              <Text style={[styles.footerText, isDark && { color: colors.textSecondary }]}>
                New to ArtisanConnect?
              </Text>
              <Pressable
                onPress={() => router.replace('/sign-up')}
                style={({ pressed }) => [styles.footerLinkButton, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Create a new account">
                <Text style={[styles.footerLink, isDark && { color: colors.accent }]}>
                  Create an account
                </Text>
              </Pressable>
            </View>

            <Pressable
              onPress={() => router.replace('/')}
              style={({ pressed }) => [styles.guestButton, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Continue browsing as a guest">
              <Ionicons
                name="storefront-outline"
                size={16}
                color={isDark ? colors.secondaryAccent : Palette.forestGreen}
              />
              <Text style={[styles.guestButtonText, isDark && { color: colors.secondaryAccent }]}>
                Continue browsing as a guest
              </Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Palette.warmIvory,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    alignItems: 'center',
    padding: Spacing.lg,
    paddingVertical: Spacing.xl,
  },
  innerColumn: {
    width: '100%',
    maxWidth: Math.min(MaxContentWidth, 480),
    gap: Spacing.lg,
  },
  brandBlock: {
    gap: Spacing.sm,
  },
  headingBlock: {
    gap: 6,
  },
  title: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 28,
    color: Palette.charcoal,
  },
  subtitle: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    lineHeight: 21,
    color: Palette.textSecondary,
  },
  setupBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    backgroundColor: Palette.terracottaSoft,
    borderWidth: 1,
    borderColor: Palette.terracotta,
    borderRadius: Radius.md,
    padding: Spacing.md,
  },
  setupBannerText: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    lineHeight: 18,
    color: Palette.terracottaDark,
  },
  card: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.xl,
    gap: Spacing.md,
    ...CardShadow,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    backgroundColor: '#FBEAEA',
    borderWidth: 1,
    borderColor: Palette.error,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  errorBannerText: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    lineHeight: 18,
    color: Palette.error,
  },
  footerBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  footerText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    color: Palette.textSecondary,
  },
  footerLinkButton: {
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  footerLink: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.terracotta,
  },
  guestButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: Spacing.sm,
  },
  guestButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.forestGreen,
  },
  pressed: {
    opacity: 0.75,
  },
});
