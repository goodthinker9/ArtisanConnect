import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { CardShadow, FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
import { formatEtbPrice, ProductItem } from '@/data/homeData';

import { SafeImage } from './SafeImage';

interface ProductCardProps {
  product: ProductItem;
  isFavorite: boolean;
  onToggleFavorite: (productId: string) => void;
  onPressProduct: (product: ProductItem) => void;
}

export function ProductCard({
  product,
  isFavorite,
  onToggleFavorite,
  onPressProduct,
}: ProductCardProps) {
  return (
    <View style={styles.card}>
      <View style={styles.imageWrapper}>
        <Pressable
          onPress={() => onPressProduct(product)}
          style={({ pressed }) => [styles.imagePressable, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`View ${product.name}`}>
          <SafeImage
            source={product.image}
            alt={product.imageAlt}
            style={styles.image}
            fallbackLabel={product.name}
          />
        </Pressable>

        <Pressable
          onPress={() => onToggleFavorite(product.id)}
          style={({ pressed }) => [styles.favoriteButton, pressed && styles.pressed]}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityState={{ selected: isFavorite }}
          accessibilityLabel={
            isFavorite
              ? `Remove ${product.name} from wishlist`
              : `Add ${product.name} to wishlist`
          }>
          <Ionicons
            name={isFavorite ? 'heart' : 'heart-outline'}
            size={18}
            color={isFavorite ? Palette.terracotta : Palette.charcoal}
          />
        </Pressable>
      </View>

      <Pressable
        onPress={() => onPressProduct(product)}
        style={({ pressed }) => [styles.body, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`${product.name}, ${formatEtbPrice(product.priceEtb)}, by ${product.artisanName}`}>
        <Text style={styles.title} numberOfLines={2}>
          {product.name}
        </Text>
        <Text style={styles.artisan} numberOfLines={1}>
          {product.artisanName}
        </Text>
        <Text style={styles.price}>{formatEtbPrice(product.priceEtb)}</Text>
      </Pressable>
    </View>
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
