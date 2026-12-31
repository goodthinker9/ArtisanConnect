import { Ionicons } from '@expo/vector-icons';
import { ImageSource } from 'expo-image';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { SafeImage } from '@/components/home/SafeImage';
import { MotionPressable } from '@/components/ui/MotionPressable';
import { CardShadow, FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';

export interface ProductArtisanCardData {
  id: string;
  businessName: string;
  craftSpecialty: string;
  location: string;
  bio?: string | null;
  portrait: ImageSource | string | null;
  isAcceptingOrders?: boolean;
}

interface ProductArtisanCardProps {
  artisan: ProductArtisanCardData;
  onPressViewProfile?: (artisan: ProductArtisanCardData) => void;
}

export function ProductArtisanCard({
  artisan,
  onPressViewProfile,
}: ProductArtisanCardProps) {
  const colors = useThemeColors();
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: colors.text }]}>Meet the Artisan</Text>

      <View style={[styles.card, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
        <SafeImage
          source={artisan.portrait ?? ''}
          alt={artisan.businessName}
          style={[styles.portrait, { backgroundColor: colors.backgroundSelected }]}
          fallbackLabel={artisan.businessName}
        />

        <View style={styles.info}>
          <View style={styles.topRow}>
            <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>
              {artisan.businessName}
            </Text>
            {artisan.isAcceptingOrders !== undefined ? (
              <View
                style={[
                  styles.statusBadge,
                  artisan.isAcceptingOrders
                    ? [styles.statusBadgeActive, { backgroundColor: colors.backgroundSelected }]
                    : [styles.statusBadgePaused, { backgroundColor: colors.backgroundSelected }],
                ]}>
                <Text
                  style={[
                    styles.statusBadgeText,
                    artisan.isAcceptingOrders
                      ? [styles.statusBadgeTextActive, { color: colors.secondaryAccent }]
                      : [styles.statusBadgeTextPaused, { color: colors.accent }],
                  ]}>
                  {artisan.isAcceptingOrders ? 'Accepting Orders' : 'Paused Orders'}
                </Text>
              </View>
            ) : null}
          </View>

          <Text style={[styles.specialty, { color: colors.accent }]} numberOfLines={1}>
            {artisan.craftSpecialty}
          </Text>

          <View style={styles.locationRow}>
            <Ionicons name="location-outline" size={14} color={colors.textSecondary} />
            <Text style={[styles.location, { color: colors.textSecondary }]} numberOfLines={1}>
              {artisan.location}
            </Text>
          </View>

          {onPressViewProfile ? (
            <MotionPressable
              onPress={() => onPressViewProfile(artisan)}
              style={[styles.profileButton, { backgroundColor: colors.backgroundSelected }]}
              accessibilityRole="button"
              accessibilityLabel={`View artisan details for ${artisan.businessName}`}>
              <Text style={[styles.profileButtonText, { color: colors.secondaryAccent }]}>About This Workshop</Text>
              <Ionicons name="arrow-forward" size={14} color={colors.secondaryAccent} />
            </MotionPressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
  },
  sectionTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 18,
    color: Palette.charcoal,
    marginBottom: Spacing.md,
  },
  card: {
    flexDirection: 'row',
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.md,
    gap: Spacing.md,
    alignItems: 'center',
    ...CardShadow,
  },
  portrait: {
    width: 78,
    height: 78,
    borderRadius: Radius.md,
    backgroundColor: Palette.surfaceMuted,
  },
  info: {
    flex: 1,
    gap: 4,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.xs,
  },
  name: {
    flex: 1,
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15,
    color: Palette.charcoal,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: Radius.pill,
  },
  statusBadgeActive: {
    backgroundColor: Palette.forestGreenSoft,
  },
  statusBadgePaused: {
    backgroundColor: Palette.terracottaSoft,
  },
  statusBadgeText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 10,
  },
  statusBadgeTextActive: {
    color: Palette.forestGreen,
  },
  statusBadgeTextPaused: {
    color: Palette.terracotta,
  },
  specialty: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    color: Palette.terracotta,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  location: {
    flex: 1,
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
    color: Palette.textSecondary,
  },
  profileButton: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    backgroundColor: Palette.forestGreenSoft,
  },
  profileButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12,
    color: Palette.forestGreen,
  },
  pressed: {
    opacity: 0.78,
  },
});
