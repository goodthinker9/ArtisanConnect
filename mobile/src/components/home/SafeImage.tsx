import { Ionicons } from '@expo/vector-icons';
import { Image, ImageContentFit, ImageSource } from 'expo-image';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ImageStyle,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { SkeletonBlock } from '@/components/ui/SkeletonBlock';
import { FontFamilies, Palette, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';

const SUPPORTED_URI_PREFIX_REGEX = /^(https?:\/\/|file:\/\/|content:\/\/|data:image\/)/i;
const REMOTE_HTTP_URI_REGEX = /^https?:\/\//i;
const TRANSIENT_RETRY_DELAY_MS = 600;

export interface SafeImageProps {
  source: ImageSource | number | string | null;
  alt: string;
  style?: StyleProp<ImageStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  contentFit?: ImageContentFit;
  fallbackLabel?: string;
  showLoadingIndicator?: boolean;
  cachePolicy?: 'none' | 'disk' | 'memory' | 'memory-disk';
  recyclingKey?: string;
  maxRetries?: number;
}

function normalizeImageSource(
  rawSource: ImageSource | number | string | null
): ImageSource | number | string | null {
  if (rawSource === null || rawSource === undefined) {
    return null;
  }
  if (typeof rawSource === 'number') {
    return rawSource;
  }
  if (typeof rawSource === 'string') {
    const trimmed = rawSource.trim();
    if (!trimmed || !SUPPORTED_URI_PREFIX_REGEX.test(trimmed)) {
      return null;
    }
    return trimmed;
  }
  if (typeof rawSource === 'object' && typeof rawSource.uri === 'string') {
    const trimmedUri = rawSource.uri.trim();
    if (!trimmedUri || !SUPPORTED_URI_PREFIX_REGEX.test(trimmedUri)) {
      return null;
    }
    return { ...rawSource, uri: trimmedUri };
  }
  return rawSource;
}

function extractUriString(source: ImageSource | number | string | null): string | null {
  if (typeof source === 'string') {
    return source;
  }
  if (source && typeof source === 'object' && typeof source.uri === 'string') {
    return source.uri;
  }
  return null;
}

/**
 * Displays a local or remote image with `expo-image` memory-disk caching, a
 * theme-aware SkeletonBlock loading placeholder, optional transient retry for
 * remote HTTP(S) URLs, and a warm Ethiopian craft fallback.
 */
export function SafeImage({
  source,
  alt,
  style,
  containerStyle,
  contentFit = 'cover',
  fallbackLabel,
  showLoadingIndicator = false,
  cachePolicy = 'memory-disk',
  recyclingKey,
  maxRetries = 0,
}: SafeImageProps) {
  const colors = useThemeColors();
  const reducedMotion = useReducedMotion();
  const normalizedSource = useMemo(() => normalizeImageSource(source), [source]);
  const uriString = useMemo(() => extractUriString(normalizedSource), [normalizedSource]);
  const isRemoteHttp = Boolean(uriString && REMOTE_HTTP_URI_REGEX.test(uriString));

  const [hasError, setHasError] = useState(false);
  const [isLoading, setIsLoading] = useState(showLoadingIndicator && Boolean(normalizedSource));
  const [retryCount, setRetryCount] = useState(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    setHasError(false);
    setRetryCount(0);
    setIsLoading(showLoadingIndicator && Boolean(normalizedSource));
  }, [normalizedSource, showLoadingIndicator]);

  useEffect(() => {
    return () => {
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
      }
    };
  }, []);

  if (hasError || !normalizedSource) {
    const isLoadFailure = hasError && Boolean(normalizedSource);
    return (
      <View
        testID="safe-image-fallback"
        style={[
          styles.fallback,
          { backgroundColor: colors.backgroundSelected },
          containerStyle,
          style as StyleProp<ViewStyle>,
        ]}
        accessible
        accessibilityRole="image"
        accessibilityLabel={alt}>
        <View style={[styles.fallbackIconCircle, { borderColor: colors.border }]}>
          <Ionicons
            name={isLoadFailure ? 'cloud-offline-outline' : 'image-outline'}
            size={22}
            color={colors.accent}
          />
        </View>
        {fallbackLabel ? (
          <Text
            style={[styles.fallbackText, { color: colors.textSecondary }]}
            numberOfLines={2}>
            {fallbackLabel}
          </Text>
        ) : null}
      </View>
    );
  }

  return (
    <View
      testID="safe-image"
      style={[
        styles.wrapper,
        { backgroundColor: colors.backgroundSelected },
        containerStyle,
        style as StyleProp<ViewStyle>,
      ]}>
      <Image
        key={retryCount > 0 ? `${uriString ?? 'img'}-retry-${retryCount}` : undefined}
        source={normalizedSource}
        style={styles.fillImage}
        contentFit={contentFit}
        cachePolicy={cachePolicy}
        recyclingKey={recyclingKey ?? uriString ?? undefined}
        accessibilityLabel={alt}
        transition={reducedMotion ? 0 : 200}
        onLoadStart={() => {
          if (showLoadingIndicator) {
            setIsLoading(true);
          }
        }}
        onLoadEnd={() => setIsLoading(false)}
        onError={() => {
          if (isRemoteHttp && retryCount < maxRetries) {
            if (retryTimerRef.current) {
              clearTimeout(retryTimerRef.current);
            }
            setIsLoading(showLoadingIndicator);
            retryTimerRef.current = setTimeout(() => {
              retryTimerRef.current = null;
              setRetryCount((prev) => prev + 1);
            }, TRANSIENT_RETRY_DELAY_MS);
            return;
          }

          setIsLoading(false);
          setHasError(true);
          if (__DEV__) {
            console.warn(
              'SafeImage failed to load image:',
              typeof normalizedSource === 'string' ? normalizedSource : 'non-string source'
            );
          }
        }}
      />
      {showLoadingIndicator && isLoading ? (
        <View
          testID="safe-image-loading"
          style={[styles.loadingOverlay, { backgroundColor: colors.backgroundSelected }]}
          pointerEvents="none">
          <SkeletonBlock
            width="100%"
            height={400}
            borderRadius={0}
            style={styles.skeletonFill}
          />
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
    overflow: 'hidden',
  },
  skeletonFill: {
    width: '100%',
    height: '100%',
  },
  fallback: {
    backgroundColor: Palette.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.sm,
    gap: Spacing.xs,
  },
  fallbackIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallbackText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 11,
    color: Palette.textSecondary,
    textAlign: 'center',
  },
});
