import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FontFamilies, MaxContentWidth, Palette, Radius, Spacing } from '@/constants/theme';

import { TibebAccentStrip } from './TibebAccentStrip';

interface PlaceholderTabScreenProps {
  title: string;
  subtitle: string;
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
  plannedFeatures: string[];
}

export function PlaceholderTabScreen({
  title,
  subtitle,
  description,
  icon,
  plannedFeatures,
}: PlaceholderTabScreenProps) {
  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>{title}</Text>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>Upcoming Phase</Text>
        </View>
      </View>
      <TibebAccentStrip />

      <View style={styles.contentWrapper}>
        <View style={styles.card}>
          <View style={styles.iconCircle}>
            <Ionicons name={icon} size={30} color={Palette.forestGreen} />
          </View>

          <Text style={styles.cardTitle}>{subtitle}</Text>
          <Text style={styles.cardDescription}>{description}</Text>

          <View style={styles.featureList}>
            {plannedFeatures.map((item) => (
              <View key={item} style={styles.featureRow}>
                <Ionicons name="ellipse" size={6} color={Palette.terracotta} />
                <Text style={styles.featureText}>{item}</Text>
              </View>
            ))}
          </View>

          <Pressable
            onPress={() => router.navigate('/')}
            style={({ pressed }) => [styles.ctaButton, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Return to Home screen">
            <Ionicons name="arrow-back" size={16} color={Palette.surface} />
            <Text style={styles.ctaText}>Back to Home</Text>
          </Pressable>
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
  },
  headerTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 22,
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
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Palette.forestGreenSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.md,
  },
  cardTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 20,
    color: Palette.charcoal,
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  cardDescription: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    lineHeight: 21,
    color: Palette.textSecondary,
    textAlign: 'center',
    marginBottom: Spacing.lg,
  },
  featureList: {
    alignSelf: 'stretch',
    backgroundColor: Palette.warmIvory,
    borderRadius: Radius.md,
    padding: Spacing.md,
    gap: Spacing.sm,
    marginBottom: Spacing.lg,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  featureText: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    color: Palette.charcoal,
  },
  ctaButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    backgroundColor: Palette.terracotta,
    paddingHorizontal: Spacing.lg,
    paddingVertical: 11,
    borderRadius: Radius.pill,
  },
  ctaText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.surface,
  },
  pressed: {
    opacity: 0.85,
  },
});
