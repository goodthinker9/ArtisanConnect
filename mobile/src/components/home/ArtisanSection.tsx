import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { FontFamilies, Palette, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';

import { ArtisanCard, CatalogArtisanCardItem } from './ArtisanCard';

interface ArtisanSectionProps {
  artisans: CatalogArtisanCardItem[];
  onPressArtisan: (artisan: CatalogArtisanCardItem) => void;
}

export function ArtisanSection({ artisans, onPressArtisan }: ArtisanSectionProps) {
  const colors = useThemeColors();
  if (artisans.length === 0) {
    return null;
  }

  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <View style={styles.titleBlock}>
          <Text style={[styles.heading, { color: colors.text }]}>Verified Ethiopian Artisans</Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>Handloom weavers, potters, and makers</Text>
        </View>
      </View>

      <ScrollView
        testID="artisan-horizontal-scroll"
        horizontal
        nestedScrollEnabled
        directionalLockEnabled
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}>
        {artisans.map((artisan) => (
          <ArtisanCard
            key={artisan.id}
            artisan={artisan}
            onPressArtisan={onPressArtisan}
          />
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    marginBottom: Spacing.md,
    gap: Spacing.sm,
  },
  titleBlock: {
    flex: 1,
  },
  heading: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 20,
    lineHeight: 26,
    color: Palette.charcoal,
  },
  subtitle: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    color: Palette.textSecondary,
    marginTop: 2,
  },
  scrollContent: {
    paddingHorizontal: Spacing.lg,
    gap: Spacing.md,
  },
});
