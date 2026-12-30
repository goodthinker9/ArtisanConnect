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

interface FieldErrors {
  fullName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
}

export default function SignUpScreen() {
  const colors = useThemeColors();
  const { resolvedTheme } = useThemeContext();
  const isDark = resolvedTheme === 'dark';
  const errorColor = (colors as { error?: string }).error ?? Palette.error;
  const { signUp, resendConfirmationEmail, isConfigured } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Synchronous guard: React state updates do not block two presses in the same frame.
  const submittingRef = useRef(false);
  const [confirmationEmail, setConfirmationEmail] = useState<string | null>(null);
  const [resendLoading, setResendLoading] = useState(false);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);

  const clearFieldError = (field: keyof FieldErrors) => {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleSubmit = async () => {
    if (submittingRef.current || submitting) return;
    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim();

    const nextErrors: FieldErrors = {};
    if (!trimmedName) {
      nextErrors.fullName = 'Full name is required.';
    } else if (trimmedName.length < 2) {
      nextErrors.fullName = 'Enter at least 2 characters for your full name.';
    }
    if (!trimmedEmail) {
      nextErrors.email = 'Email address is required.';
    } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
      nextErrors.email = 'Enter a valid email address.';
    }
    if (!password) {
      nextErrors.password = 'Password is required.';
    } else if (password.length < 6) {
      nextErrors.password = 'Password must be at least 6 characters.';
    }
    if (!confirmPassword) {
      nextErrors.confirmPassword = 'Confirm your password.';
    } else if (confirmPassword !== password) {
      nextErrors.confirmPassword = 'Passwords do not match.';
    }

    setErrors(nextErrors);
    setFormError(null);
    if (Object.keys(nextErrors).length > 0) return;

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const result = await signUp({
        fullName: trimmedName,
        email: trimmedEmail,
        password,
      });

      if (!result.ok) {
        setFormError(result.message ?? 'Could not create your account. Please try again.');
        return;
      }

      if (result.needsEmailConfirmation) {
        setConfirmationEmail(trimmedEmail);
      }
      // When Supabase returns a session, the auth guard opens the main app.
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (!confirmationEmail || resendLoading) return;
    setResendLoading(true);
    setResendError(null);
    setResendMessage(null);
    const result = await resendConfirmationEmail(confirmationEmail);
    setResendLoading(false);
    if (result.ok) {
      setResendMessage(result.message ?? 'Confirmation email sent.');
    } else {
      setResendError(result.message ?? 'Could not resend the confirmation email.');
    }
  };

  if (confirmationEmail) {
    return (
      <SafeAreaView
        testID="signup-screen"
        style={[styles.safeArea, isDark && { backgroundColor: colors.background }]}
        edges={['top', 'bottom']}>
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <View style={styles.innerColumn}>
            <View style={styles.brandBlock}>
              <ArtisanConnectLogo />
              <TibebAccentStrip />
            </View>

            <View
              testID="signup-card"
              style={[
                styles.card,
                isDark && {
                  backgroundColor: colors.backgroundElement,
                  borderColor: colors.border,
                },
              ]}>
              <View
                testID="signup-confirm-icon-circle"
                style={[
                  styles.confirmIconCircle,
                  isDark && { backgroundColor: colors.backgroundSelected },
                ]}>
                <Ionicons
                  name="mail-open-outline"
                  size={30}
                  color={isDark ? colors.secondaryAccent : Palette.forestGreen}
                />
              </View>

              <Text style={[styles.confirmTitle, isDark && { color: colors.text }]}>
                Check Your Email
              </Text>
              <Text style={[styles.confirmBody, isDark && { color: colors.textSecondary }]}>
                We sent a confirmation link to{' '}
                <Text style={[styles.confirmEmail, isDark && { color: colors.text }]}>
                  {confirmationEmail}
                </Text>
                . Confirm your email address, then sign in.
              </Text>

              {resendMessage ? (
                <View
                  testID="signup-success-banner"
                  style={[
                    styles.successBanner,
                    isDark && {
                      backgroundColor: colors.backgroundSelected,
                      borderColor: colors.secondaryAccent,
                    },
                  ]}>
                  <Ionicons
                    name="checkmark-circle-outline"
                    size={18}
                    color={isDark ? colors.secondaryAccent : Palette.forestGreen}
                  />
                  <Text
                    style={[
                      styles.successBannerText,
                      isDark && { color: colors.secondaryAccent },
                    ]}>
                    {resendMessage}
                  </Text>
                </View>
              ) : null}

              {resendError ? (
                <View
                  testID="signup-error-banner"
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
                    {resendError}
                  </Text>
                </View>
              ) : null}

              <View style={styles.actions}>
                <AuthButton
                  label="Back to Sign In"
                  onPress={() => router.replace('/login')}
                  icon="log-in-outline"
                />
                <AuthButton
                  label="Resend Confirmation Email"
                  variant="secondary"
                  onPress={handleResend}
                  loading={resendLoading}
                  icon="send-outline"
                />
              </View>

              <Text style={[styles.footnote, isDark && { color: colors.textSecondary }]}>
                If you do not see the email, check your spam folder. Email delivery settings are
                managed in the Supabase project dashboard.
              </Text>
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      testID="signup-screen"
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
              <Text style={[styles.title, isDark && { color: colors.text }]}>
                Create Your Account
              </Text>
              <Text style={[styles.subtitle, isDark && { color: colors.textSecondary }]}>
                Join ArtisanConnect to shop authentic Ethiopian crafts and manage your orders.
              </Text>
            </View>

            {!isConfigured ? (
              <View
                testID="signup-setup-banner"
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
              testID="signup-card"
              style={[
                styles.card,
                isDark && {
                  backgroundColor: colors.backgroundElement,
                  borderColor: colors.border,
                },
              ]}>
              <AuthTextField
                label="Full Name"
                value={fullName}
                onChangeText={(text) => {
                  setFullName(text);
                  clearFieldError('fullName');
                }}
                placeholder="e.g. Abebe Bikila"
                autoCapitalize="words"
                autoComplete="name"
                textContentType="name"
                error={errors.fullName}
              />

              <AuthTextField
                label="Email Address"
                value={email}
                onChangeText={(text) => {
                  setEmail(text);
                  clearFieldError('email');
                }}
                placeholder="you@example.com"
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                textContentType="emailAddress"
                error={errors.email}
              />

              <AuthTextField
                label="Password"
                value={password}
                onChangeText={(text) => {
                  setPassword(text);
                  clearFieldError('password');
                }}
                placeholder="At least 6 characters"
                secure
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="new-password"
                textContentType="newPassword"
                error={errors.password}
                helperText="Use at least 6 characters."
              />

              <AuthTextField
                label="Confirm Password"
                value={confirmPassword}
                onChangeText={(text) => {
                  setConfirmPassword(text);
                  clearFieldError('confirmPassword');
                }}
                placeholder="Re-enter your password"
                secure
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="new-password"
                textContentType="newPassword"
                error={errors.confirmPassword}
              />

              {formError ? (
                <View
                  testID="signup-error-banner"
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
                label="Create Account"
                onPress={handleSubmit}
                loading={submitting}
                icon="person-add-outline"
                accessibilityLabel="Create account"
              />

              <Text style={[styles.roleNote, isDark && { color: colors.textSecondary }]}>
                New accounts are created as customer accounts. Artisan and administrator roles are
                assigned by the marketplace team.
              </Text>
            </View>

            <View style={styles.footerBlock}>
              <Text style={[styles.footerText, isDark && { color: colors.textSecondary }]}>
                Already have an account?
              </Text>
              <Pressable
                onPress={() => router.replace('/login')}
                style={({ pressed }) => [styles.footerLinkButton, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Sign in instead">
                <Text style={[styles.footerLink, isDark && { color: colors.accent }]}>
                  Sign in
                </Text>
              </Pressable>
            </View>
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
  successBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    backgroundColor: Palette.forestGreenSoft,
    borderWidth: 1,
    borderColor: Palette.forestGreen,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  successBannerText: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    lineHeight: 18,
    color: Palette.forestGreen,
  },
  roleNote: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    lineHeight: 17,
    color: Palette.textMuted,
  },
  confirmIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Palette.forestGreenSoft,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  confirmTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 22,
    color: Palette.charcoal,
    textAlign: 'center',
  },
  confirmBody: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    lineHeight: 21,
    color: Palette.textSecondary,
    textAlign: 'center',
  },
  confirmEmail: {
    fontFamily: FontFamilies.bodySemiBold,
    color: Palette.charcoal,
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
  pressed: {
    opacity: 0.75,
  },
});
