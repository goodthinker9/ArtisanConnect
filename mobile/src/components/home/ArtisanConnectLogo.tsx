import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path, Polygon } from 'react-native-svg';

import { FontFamilies, Palette, Spacing } from '@/constants/theme';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';

export type ArtisanConnectLogoVariant = 'full' | 'compact' | 'mark-only';
export type ArtisanConnectLogoTone = 'auto' | 'light' | 'dark' | 'on-brand';

export interface ArtisanConnectLogoProps {
  compact?: boolean;
  variant?: ArtisanConnectLogoVariant;
  size?: number;
  tone?: ArtisanConnectLogoTone;
  showTagline?: boolean;
  stacked?: boolean;
  testID?: string;
}

/**
 * Custom geometric ArtisanConnect brand mark combining a woven Ethiopian tibeb
 * diamond loom frame with interlocking craft threads.
 */
export function ArtisanConnectLogo({
  compact = false,
  variant,
  size = 32,
  tone = 'auto',
  showTagline = false,
  stacked = false,
  testID,
}: ArtisanConnectLogoProps) {
  const colors = useThemeColors();
  const { resolvedTheme } = useThemeContext();

  const resolvedVariant: ArtisanConnectLogoVariant =
    variant ?? (compact ? 'mark-only' : 'full');
  const hideWordmark = resolvedVariant === 'mark-only' || resolvedVariant === 'compact';

  const isOnBrand = tone === 'on-brand';
  const isDarkSurface = tone === 'dark' || (tone === 'auto' && resolvedTheme === 'dark');

  const titleColor = isOnBrand
    ? Palette.warmIvory
    : tone === 'light'
      ? Palette.charcoal
      : tone === 'dark'
        ? '#F4EFE4'
        : colors.text;

  const accentColor = isOnBrand
    ? '#E39A77'
    : tone === 'light'
      ? Palette.terracotta
      : tone === 'dark'
        ? '#D47A56'
        : colors.accent;

  const subtitleColor = isOnBrand
    ? '#E6C27A'
    : tone === 'light'
      ? Palette.forestGreen
      : tone === 'dark'
        ? '#6FA08F'
        : colors.secondaryAccent;

  const taglineColor = isOnBrand
    ? 'rgba(247, 243, 234, 0.82)'
    : isDarkSurface
      ? '#C8C0B2'
      : Palette.textSecondary;

  const outerFill = isOnBrand ? '#1D3D32' : Palette.forestGreen;
  const outerStroke = isOnBrand ? '#D9A752' : isDarkSurface ? '#D9A752' : Palette.gold;
  const innerStroke = Palette.warmIvory;
  const arcPrimary = isOnBrand ? '#E08862' : Palette.terracotta;
  const knotFill = isOnBrand ? '#E6C27A' : Palette.gold;

  const safeSize = Math.max(16, Math.round(size));
  const scale = safeSize / 32;
  const titleSize = Math.round(Math.min(34, Math.max(16, 19 * (stacked ? Math.max(1, scale * 0.56) : Math.min(1.5, scale)))));
  const titleLineHeight = Math.round(titleSize * 1.18);
  const subtitleSize = Math.round(Math.min(12, Math.max(8, 9 * (stacked ? Math.max(1, scale * 0.45) : Math.min(1.3, scale)))));

  return (
    <View
      testID={testID}
      style={[
        styles.container,
        stacked && styles.containerStacked,
        { gap: stacked ? Spacing.md : Spacing.sm },
      ]}
      accessible
      accessibilityRole="image"
      accessibilityLabel="ArtisanConnect Ethiopia logo">
      <View style={[styles.markWrapper, { width: safeSize + 2, height: safeSize + 2 }]}>
        <Svg width={safeSize} height={safeSize} viewBox="0 0 64 64" fill="none">
          {/* Outer woven diamond frame (Forest Green) */}
          <Polygon
            points="32,3 61,32 32,61 3,32"
            fill={outerFill}
            stroke={outerStroke}
            strokeWidth={2.2}
            strokeLinejoin="round"
          />
          {/* Subtle corner weave ticks */}
          <Path
            d="M32 9.5V12.5M32 51.5V54.5M9.5 32H12.5M51.5 32H54.5"
            stroke={outerStroke}
            strokeWidth={1.6}
            strokeLinecap="round"
          />
          {/* Inner stitched loom diamond (Warm Ivory) */}
          <Polygon
            points="32,13 51,32 32,51 13,32"
            fill="none"
            stroke={innerStroke}
            strokeWidth={2}
            strokeDasharray="4.5 3.2"
            strokeLinejoin="round"
          />
          {/* Interlocking connecting craft arches (Terracotta & Warm Ivory) */}
          <Path
            d="M20.5 32C20.5 25.65 25.65 20.5 32 20.5C35.9 20.5 39.35 22.45 41.45 25.4"
            stroke={arcPrimary}
            strokeWidth={4.2}
            strokeLinecap="round"
          />
          <Path
            d="M43.5 32C43.5 38.35 38.35 43.5 32 43.5C28.1 43.5 24.65 41.55 22.55 38.6"
            stroke={innerStroke}
            strokeWidth={3.8}
            strokeLinecap="round"
          />
          {/* Central artisan knot */}
          <Circle cx={32} cy={32} r={4.6} fill={knotFill} />
          <Circle cx={32} cy={32} r={2} fill={outerFill} opacity={0.4} />
        </Svg>
      </View>

      {!hideWordmark && (
        <View style={[styles.wordmarkGroup, stacked && styles.wordmarkGroupStacked]}>
          <Text
            style={[
              styles.brandTitle,
              {
                color: titleColor,
                fontSize: titleSize,
                lineHeight: titleLineHeight,
              },
              stacked && styles.textCentered,
            ]}
            numberOfLines={1}>
            Artisan<Text style={[styles.brandAccent, { color: accentColor }]}>Connect</Text>
          </Text>
          <Text
            style={[
              styles.brandSubtitle,
              {
                color: subtitleColor,
                fontSize: subtitleSize,
                lineHeight: subtitleSize + 3,
              },
              stacked && styles.textCentered,
            ]}
            numberOfLines={1}>
            ETHIOPIA
          </Text>
          {showTagline && (
            <Text
              style={[
                styles.brandTagline,
                { color: taglineColor },
                stacked && styles.textCentered,
              ]}>
              Connecting People, Supporting Artisans.
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  containerStacked: {
    flexDirection: 'column',
    alignItems: 'center',
  },
  markWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  wordmarkGroup: {
    justifyContent: 'center',
  },
  wordmarkGroupStacked: {
    alignItems: 'center',
  },
  brandTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 19,
    lineHeight: 22,
    color: Palette.charcoal,
    letterSpacing: -0.2,
  },
  brandAccent: {
    color: Palette.terracotta,
  },
  brandSubtitle: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 9,
    lineHeight: 11,
    letterSpacing: 2.2,
    color: Palette.forestGreen,
    marginTop: 1,
  },
  brandTagline: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    lineHeight: 16,
    marginTop: 6,
  },
  textCentered: {
    textAlign: 'center',
  },
});
