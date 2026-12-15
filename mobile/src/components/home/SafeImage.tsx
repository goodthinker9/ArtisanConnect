import { Ionicons } from '@expo/vector-icons';
import { Image, ImageContentFit, ImageSource } from 'expo-image';
import React, { useState } from 'react';
import { ImageStyle, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';

import { FontFamilies, Palette, Spacing } from '@/constants/theme';

interface SafeImageProps {
  source: ImageSource | number | string;
  alt: string;
  style?: StyleProp<ImageStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  contentFit?: ImageContentFit;
  fallbackLabel?: string;
}

/**
 * Displays a local or remote image with a warm-ivory Ethiopian craft fallback
 * if loading fails.
 */
export function SafeImage({
  source,
  alt,
  style,
  containerStyle,
  contentFit = 'cover',
  fallbackLabel,
}: SafeImageProps) {
  const [hasError, setHasError] = useState(false);

  if (hasError || !source) {
    return (
      <View
        style={[styles.fallback, containerStyle, style as StyleProp<ViewStyle>]}
        accessible
        accessibilityRole="image"
        accessibilityLabel={alt}>
        <Ionicons name="image-outline" size={24} color={Palette.terracotta} />
        {fallbackLabel ? (
          <Text style={styles.fallbackText} numberOfLines={2}>
            {fallbackLabel}
          </Text>
        ) : null}
      </View>
    );
  }

  return (
    <Image
      source={source}
      style={style}
      contentFit={contentFit}
      accessibilityLabel={alt}
      transition={200}
      onError={() => setHasError(true)}
    />
  );
}

const styles = StyleSheet.create({
  fallback: {
    backgroundColor: Palette.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.sm,
    gap: Spacing.xs,
  },
  fallbackText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 11,
    color: Palette.textSecondary,
    textAlign: 'center',
  },
});
