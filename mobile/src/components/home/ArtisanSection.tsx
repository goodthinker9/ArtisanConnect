import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
import { ArtisanItem } from '@/data/homeData';

import { ArtisanCard } from './ArtisanCard';

interface ArtisanSectionProps {
  artisans: ArtisanItem[];
  onPressArtisan: (artisan: ArtisanItem) => void;
}

export function ArtisanSection({ artisans, onPressArtisan }: ArtisanSectionProps) {
  if (artisans.length === 0) {
    return null;
  }

  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <View style={styles.titleBlock}>
          <Text style={styles.heading}>Meet Our Artisans</Text>
          <Text style={styles.subtitle}>Handloom weavers, potters, and makers</Text>
        </View>

        <View style={styles.samplePill}>
          <Text style={styles.samplePillText}>Sample Profiles</Text>
        </View>
      </View>

      <ScrollView
        horizontal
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
  samplePill: {
    backgroundColor: Palette.terracottaSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  samplePillText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11,
    color: Palette.terracotta,
  },
  scrollContent: {
    paddingHorizontal: Spacing.lg,
    gap: Spacing.md,
  },
});
