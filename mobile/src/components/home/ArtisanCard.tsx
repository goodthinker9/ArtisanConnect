import { Ionicons } from '@expo/vector-icons';
import { ImageSource } from 'expo-image';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { MotionPressable } from '@/components/ui/MotionPressable';
import { CardShadow, FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';

import { SafeImage } from './SafeImage';

export interface CatalogArtisanCardItem {
  id: string;
  name: string;
  specialty: string;
  location: string;
  portrait: ImageSource | string | null;
  portraitAlt: string;
}

interface ArtisanCardProps {
  artisan: CatalogArtisanCardItem;
  onPressArtisan: (artisan: CatalogArtisanCardItem) => void;
}

export function ArtisanCard({ artisan, onPressArtisan }: ArtisanCardProps) {
  const colors = useThemeColors();
  return (
    <MotionPressable
      onPress={() => onPressArtisan(artisan)}
      style={[styles.card, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}
      accessibilityRole="button"
      accessibilityLabel={`${artisan.name}, ${artisan.specialty}, ${artisan.location}`}>
      <View style={[styles.portraitContainer, { backgroundColor: colors.backgroundSelected }]}>
        <SafeImage
          source={artisan.portrait ?? ''}
          alt={artisan.portraitAlt}
          style={styles.portrait}
          fallbackLabel={artisan.name}
        />
      </View>

      <View style={styles.content}>
        <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>
          {artisan.name}
        </Text>
        <Text style={[styles.specialty, { color: colors.accent }]} numberOfLines={2}>
          {artisan.specialty}
        </Text>
        <View style={styles.locationRow}>
          <Ionicons name="location-outline" size={13} color={colors.textSecondary} />
          <Text style={[styles.location, { color: colors.textSecondary }]} numberOfLines={1}>
            {artisan.location}
          </Text>
        </View>
      </View>
    </MotionPressable>
  );
}

const styles = StyleSheet.create({
  card: {
    width: 170,
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    overflow: 'hidden',
    ...CardShadow,
  },
  portraitContainer: {
    width: '100%',
    height: 136,
    backgroundColor: Palette.surfaceMuted,
  },
  portrait: {
    width: '100%',
    height: '100%',
  },
  content: {
    padding: Spacing.md,
    gap: 4,
  },
  name: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.charcoal,
  },
  specialty: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
    lineHeight: 16,
    color: Palette.terracotta,
    minHeight: 32,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    marginTop: 2,
  },
  location: {
    flex: 1,
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 11.5,
    color: Palette.textSecondary,
  },
  pressed: {
    opacity: 0.85,
  },
});
