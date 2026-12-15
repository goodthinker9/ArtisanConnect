import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useMemo } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ProductGrid } from '@/components/home/ProductGrid';
import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';
import { FontFamilies, MaxContentWidth, Palette, Radius, Spacing } from '@/constants/theme';
import { useFavorites } from '@/context/FavoritesContext';
import { ALL_SAMPLE_PRODUCTS, ProductItem } from '@/data/homeData';

export default function WishlistScreen() {
  const { favoriteIds, isFavorite, toggleFavorite } = useFavorites();

  const savedProducts = useMemo(
    () => ALL_SAMPLE_PRODUCTS.filter((item) => favoriteIds.includes(item.id)),
    [favoriteIds]
  );

  const handlePressProduct = (product: ProductItem) => {
    Alert.alert(
      product.name,
      `${product.artisanName} • ${product.region}\n\nProduct detail view is planned for an upcoming phase.`
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Wishlist</Text>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>Local Preview</Text>
        </View>
      </View>
      <TibebAccentStrip />

      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.innerColumn}>
          {savedProducts.length > 0 ? (
            <ProductGrid
              title="Saved Crafts"
              subtitle="Stored locally on this device during preview"
              products={savedProducts}
              isFavorite={isFavorite}
              onToggleFavorite={toggleFavorite}
              onPressProduct={handlePressProduct}
            />
          ) : (
            <View style={styles.emptyCard}>
              <Ionicons name="heart-outline" size={32} color={Palette.terracotta} />
              <Text style={styles.emptyTitle}>No saved crafts yet</Text>
              <Text style={styles.emptyBody}>
                Tap the heart icon on any sample product on the Home screen to preview it here.
              </Text>
              <Pressable
                onPress={() => router.navigate('/')}
                style={({ pressed }) => [styles.ctaButton, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Browse Home screen">
                <Text style={styles.ctaText}>Browse Home</Text>
              </Pressable>
            </View>
          )}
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
  scrollContent: {
    alignItems: 'center',
    paddingBottom: Spacing.xl,
  },
  innerColumn: {
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  emptyCard: {
    margin: Spacing.lg,
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.sm,
  },
  emptyTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 18,
    color: Palette.charcoal,
    marginTop: Spacing.xs,
  },
  emptyBody: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    lineHeight: 20,
    color: Palette.textSecondary,
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  ctaButton: {
    backgroundColor: Palette.terracotta,
    paddingHorizontal: Spacing.lg,
    paddingVertical: 10,
    borderRadius: Radius.pill,
  },
  ctaText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.surface,
  },
  pressed: {
    opacity: 0.85,
  },
});
