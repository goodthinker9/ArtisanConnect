import { Ionicons } from '@expo/vector-icons';
import { Image, ImageContentFit, ImageSource } from 'expo-image';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ImageStyle,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';

import { FontFamilies, Palette, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';

interface SafeImageProps {
  source: ImageSource | number | string | null;
  alt: string;
  style?: StyleProp<ImageStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  contentFit?: ImageContentFit;
  fallbackLabel?: string;
  showLoadingIndicator?: boolean;
}

/**
 * Displays a local or remote image with an optional loading indicator and a
 * warm-ivory Ethiopian craft fallback if loading fails.
 */
export function SafeImage({
  source,
  alt,
  style,
  containerStyle,
  contentFit = 'cover',
  fallbackLabel,
  showLoadingIndicator = false,
}: SafeImageProps) {
  const colors = useThemeColors();
  const [hasError, setHasError] = useState(false);
  const [isLoading, setIsLoading] = useState(showLoadingIndicator);

  useEffect(() => {
    setHasError(false);
    setIsLoading(showLoadingIndicator);
  }, [source, showLoadingIndicator]);

  if (hasError || !source) {
    return (
      <View
        testID="safe-image-fallback"
        style={[styles.fallback, { backgroundColor: colors.backgroundSelected }, containerStyle, style as StyleProp<ViewStyle>]}
        accessible
        accessibilityRole="image"
        accessibilityLabel={alt}>
        <Ionicons name="image-outline" size={24} color={colors.accent} />
        {fallbackLabel ? (
          <Text style={[styles.fallbackText, { color: colors.textSecondary }]} numberOfLines={2}>
            {fallbackLabel}
          </Text>
        ) : null}
      </View>
    );
  }

  return (
    <View
      testID="safe-image"
      style={[styles.wrapper, { backgroundColor: colors.backgroundSelected }, containerStyle, style as StyleProp<ViewStyle>]}>
      <Image
        source={source}
        style={styles.fillImage}
        contentFit={contentFit}
        accessibilityLabel={alt}
        transition={200}
        onLoadStart={() => {
          if (showLoadingIndicator) {
            setIsLoading(true);
          }
        }}
        onLoadEnd={() => setIsLoading(false)}
        onError={() => {
          setIsLoading(false);
          setHasError(true);
          if (__DEV__) {
            console.warn(
              'SafeImage failed to load image:',
              typeof source === 'string' ? source : 'non-string source'
            );
          }
        }}
      />
      {showLoadingIndicator && isLoading ? (
        <View
          testID="safe-image-loading"
          style={[styles.loadingOverlay, { backgroundColor: colors.backgroundSelected }]}
          pointerEvents="none">
          <ActivityIndicator size="small" color={colors.accent} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    overflow: 'hidden',
    backgroundColor: Palette.surfaceMuted,
  },
  fillImage: {
    width: '100%',
    height: '100%',
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: Palette.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
