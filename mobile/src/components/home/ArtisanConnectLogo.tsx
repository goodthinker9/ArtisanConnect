import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path, Polygon } from 'react-native-svg';

import { FontFamilies, Palette, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';

interface ArtisanConnectLogoProps {
  compact?: boolean;
}

/**
 * Custom geometric ArtisanConnect brand mark combining a woven Ethiopian tibeb
 * diamond loom frame with interlocking craft threads.
 */
export function ArtisanConnectLogo({ compact = false }: ArtisanConnectLogoProps) {
  const colors = useThemeColors();
  return (
    <View
      style={styles.container}
      accessible
      accessibilityRole="image"
      accessibilityLabel="ArtisanConnect Ethiopia logo">
      <View style={styles.markWrapper}>
        <Svg width={32} height={32} viewBox="0 0 36 36" fill="none">
          {/* Outer woven diamond frame (Forest Green) */}
          <Polygon
            points="18,2 34,18 18,34 2,18"
            fill={Palette.forestGreen}
            stroke={Palette.gold}
            strokeWidth={1.2}
          />
          {/* Inner stitched loom diamond (Warm Ivory) */}
          <Polygon
            points="18,7 29,18 18,29 7,18"
            fill="none"
            stroke={Palette.warmIvory}
            strokeWidth={1.4}
            strokeDasharray="2.5 1.8"
          />
          {/* Interlocking connecting craft arches (Terracotta & Ivory) */}
          <Path
            d="M11.5 18C11.5 14.41 14.41 11.5 18 11.5C20.2 11.5 22.15 12.6 23.33 14.28"
            stroke={Palette.terracotta}
            strokeWidth={2.5}
            strokeLinecap="round"
          />
          <Path
            d="M24.5 18C24.5 21.59 21.59 24.5 18 24.5C15.8 24.5 13.85 23.4 12.67 21.72"
            stroke={Palette.warmIvory}
            strokeWidth={2.3}
            strokeLinecap="round"
          />
          {/* Central artisan knot */}
          <Circle cx={18} cy={18} r={2.4} fill={Palette.gold} />
        </Svg>
      </View>

      {!compact && (
        <View style={styles.wordmarkGroup}>
          <Text style={[styles.brandTitle, { color: colors.text }]} numberOfLines={1}>
            Artisan<Text style={[styles.brandAccent, { color: colors.accent }]}>Connect</Text>
          </Text>
          <Text style={[styles.brandSubtitle, { color: colors.secondaryAccent }]} numberOfLines={1}>
            ETHIOPIA
          </Text>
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
  markWrapper: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wordmarkGroup: {
    justifyContent: 'center',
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
});
