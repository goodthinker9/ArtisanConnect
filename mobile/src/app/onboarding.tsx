import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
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

const ONBOARDING_FEATURES: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  description: string;
}[] = [
  {
    icon: 'color-palette-outline',
    title: 'Authentic Ethiopian Crafts',
    description: 'Discover handwoven textiles, pottery, jewelry, and more from Ethiopian makers.',
  },
  {
    icon: 'cash-outline',
    title: 'Prices in Ethiopian Birr',
    description: 'Browse clear product details and prices in ETB.',
  },
  {
    icon: 'storefront-outline',
    title: 'Browse Freely, Sign In When Ready',
    description: 'Explore as a guest. Sign in when you want your account or checkout.',
  },
];

export default function OnboardingScreen() {
  const colors = useThemeColors();
  const { resolvedTheme } = useThemeContext();
  const isDark = resolvedTheme === 'dark';
  const { completeOnboarding } = useAuth();
  const [finishing, setFinishing] = useState(false);

  const handleGetStarted = async () => {
    if (finishing) return;
    setFinishing(true);
    await completeOnboarding();
    setFinishing(false);
  };

  const handleSignIn = async () => {
    if (finishing) return;
    setFinishing(true);
    await completeOnboarding();
    setFinishing(false);
    router.replace('/login');
  };

  return (
    <SafeAreaView
      testID="onboarding-screen"
      style={[styles.safeArea, isDark && { backgroundColor: colors.background }]}
      edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        <View style={styles.innerColumn}>
          <View style={styles.brandBlock}>
            <ArtisanConnectLogo />
            <TibebAccentStrip />
          </View>

          <View
            testID="onboarding-hero-card"
            style={[
              styles.heroCard,
              isDark && { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            ]}>
            <View
              testID="onboarding-badge"
              style={[styles.badge, isDark && { backgroundColor: colors.backgroundSelected }]}>
              <Text style={[styles.badgeText, isDark && { color: colors.accent }]}>
                Made in Ethiopia
              </Text>
            </View>

            <Text style={[styles.title, isDark && { color: colors.text }]}>
              Discover Ethiopia&apos;s Finest Handmade Crafts
            </Text>
            <Text style={[styles.subtitle, isDark && { color: colors.textSecondary }]}>
              ArtisanConnect brings together weavers, potters, and artisans from across Ethiopia in
              one warm marketplace.
            </Text>

            <View style={styles.featureList}>
              {ONBOARDING_FEATURES.map((feature, index) => (
                <View key={feature.title} style={styles.featureRow}>
                  <View
                    testID={`onboarding-feature-icon-circle-${index}`}
                    style={[
                      styles.iconCircle,
                      isDark && { backgroundColor: colors.backgroundSelected },
                    ]}>
                    <Ionicons
                      name={feature.icon}
                      size={19}
                      color={isDark ? colors.secondaryAccent : Palette.forestGreen}
                    />
                  </View>
                  <View style={styles.featureTextBlock}>
                    <Text style={[styles.featureTitle, isDark && { color: colors.text }]}>
                      {feature.title}
                    </Text>
                    <Text
                      style={[
                        styles.featureDescription,
                        isDark && { color: colors.textSecondary },
                      ]}>
                      {feature.description}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          </View>

          <View style={styles.actions}>
            <AuthButton
              label="Get Started"
              onPress={handleGetStarted}
              loading={finishing}
              icon="arrow-forward"
              accessibilityLabel="Get started and browse ArtisanConnect"
            />
            <AuthButton
              label="I Already Have an Account"
              variant="secondary"
              onPress={handleSignIn}
              disabled={finishing}
              icon="log-in-outline"
              accessibilityLabel="Sign in to an existing account"
            />
          </View>

          <Text style={[styles.footnote, isDark && { color: colors.textSecondary }]}>
            You can browse as a guest and sign in later from the Profile tab.
          </Text>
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
  scrollContent: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
    paddingVertical: Spacing.xl,
  },
  innerColumn: {
    width: '100%',
    maxWidth: Math.min(MaxContentWidth, 520),
    gap: Spacing.lg,
  },
  brandBlock: {
    gap: Spacing.sm,
  },
  heroCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.xl,
    gap: Spacing.sm,
    ...CardShadow,
  },
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: Palette.terracottaSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  badgeText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11,
    color: Palette.terracotta,
  },
  title: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 27,
    lineHeight: 34,
    color: Palette.charcoal,
    marginTop: Spacing.xs,
  },
  subtitle: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    lineHeight: 21,
    color: Palette.textSecondary,
    marginBottom: Spacing.sm,
  },
  featureList: {
    gap: Spacing.md,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.md,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Palette.forestGreenSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureTextBlock: {
    flex: 1,
    gap: 2,
  },
  featureTitle: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.charcoal,
  },
  featureDescription: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
    lineHeight: 18,
    color: Palette.textSecondary,
  },
  actions: {
    gap: Spacing.sm,
  },
  footnote: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    lineHeight: 17,
    color: Palette.textMuted,
    textAlign: 'center',
  },
});
