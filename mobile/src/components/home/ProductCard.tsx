import { Ionicons } from '@expo/vector-icons';
import { ImageSource } from 'expo-image';
import React, { useEffect, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
} from 'react-native-reanimated';

import { AnimatedEntrance } from '@/components/ui/AnimatedEntrance';
import { CardShadow, FontFamilies, Motion, Palette, Radius, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';
import { formatEtbPrice } from '@/data/homeData';

import { SafeImage } from './SafeImage';

export interface CatalogProductCardItem {
  id: string;
  name: string;
  artisanName: string;
  priceEtb: number;
  image: ImageSource | string | null;
  imageAlt: string;
  inStock?: boolean;
}

interface ProductCardProps {
  product: CatalogProductCardItem;
  isFavorite: boolean;
  onToggleFavorite: (productId: string) => void;
  onPressProduct: (product: CatalogProductCardItem) => void;
  index?: number;
}

export function ProductCard({
  product,
  isFavorite,
  onToggleFavorite,
  onPressProduct,
  index = 0,
}: ProductCardProps) {
  const isOutOfStock = product.inStock === false;
  const colors = useThemeColors();
  const reducedMotion = useReducedMotion();
  const heartScale = useSharedValue(1);
  const didMountRef = useRef(false);

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    if (reducedMotion) {
      heartScale.value = 1;
      return;
    }
    heartScale.value = withSequence(
      withSpring(1.26, Motion.popSpring),
      withSpring(1, Motion.pressSpring)
    );
  }, [heartScale, isFavorite, reducedMotion]);

  const heartAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: heartScale.value }],
  }));

  return (
    <AnimatedEntrance
      index={index}
      distance={8}
      style={[styles.card, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
      <View style={[styles.imageWrapper, { backgroundColor: colors.backgroundSelected }]}>
        <Pressable
          onPress={() => onPressProduct(product)}
          style={({ pressed }) => [styles.imagePressable, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`View ${product.name}`}>
          <SafeImage
            source={product.image ?? null}
            alt={product.imageAlt}
            style={styles.image}
            fallbackLabel={product.name}
            showLoadingIndicator
            cachePolicy="memory-disk"
            recyclingKey={product.id}
            maxRetries={1}
          />
        </Pressable>

        {isOutOfStock ? (
          <View style={styles.stockBadge} pointerEvents="none">
            <Text style={styles.stockBadgeText}>Out of Stock</Text>
          </View>
        ) : null}

        <Pressable
          onPress={() => onToggleFavorite(product.id)}
          style={({ pressed }) => [styles.favoriteButton, { backgroundColor: colors.background, borderColor: colors.border }, pressed && styles.pressed]}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityState={{ selected: isFavorite }}
          accessibilityLabel={
            isFavorite
              ? `Remove ${product.name} from wishlist`
              : `Add ${product.name} to wishlist`
          }>
          <Animated.View style={heartAnimatedStyle}>
            <Ionicons
              name={isFavorite ? 'heart' : 'heart-outline'}
              size={18}
              color={isFavorite ? colors.accent : colors.text}
            />
          </Animated.View>
        </Pressable>
      </View>

      <Pressable
        onPress={() => onPressProduct(product)}
        style={({ pressed }) => [styles.body, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`${product.name}, ${formatEtbPrice(product.priceEtb)}, by ${product.artisanName}`}>
        <Text style={[styles.title, { color: colors.text }]} numberOfLines={2}>
          {product.name}
        </Text>
        <Text style={[styles.artisan, { color: colors.textSecondary }]} numberOfLines={1}>
          {product.artisanName}
        </Text>
        <Text style={[styles.price, { color: colors.secondaryAccent }]}>{formatEtbPrice(product.priceEtb)}</Text>
      </Pressable>
    </AnimatedEntrance>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '48.2%',
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    overflow: 'hidden',
    ...CardShadow,
  },
  imageWrapper: {
    width: '100%',
    aspectRatio: 1,
    backgroundColor: Palette.surfaceMuted,
  },
  imagePressable: {
    width: '100%',
    height: '100%',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  stockBadge: {
    position: 'absolute',
    bottom: Spacing.sm,
    left: Spacing.sm,
    backgroundColor: 'rgba(41, 40, 36, 0.82)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.pill,
  },
  stockBadgeText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 10,
    color: Palette.surface,
  },
  favoriteButton: {
    position: 'absolute',
    top: Spacing.sm,
    right: Spacing.sm,
    zIndex: 1,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(247, 243, 234, 0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(228, 221, 208, 0.9)',
  },
  body: {
    padding: Spacing.md,
    gap: 3,
  },
  title: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    lineHeight: 18,
    color: Palette.charcoal,
    minHeight: 36,
  },
  artisan: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    color: Palette.textSecondary,
  },
  price: {
    fontFamily: FontFamilies.bodyBold,
    fontSize: 14,
    color: Palette.forestGreen,
    marginTop: 2,
  },
  pressed: {
    opacity: 0.85,
  },
});
