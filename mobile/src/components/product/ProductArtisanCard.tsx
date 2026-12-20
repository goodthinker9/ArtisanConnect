import { Ionicons } from '@expo/vector-icons';
import { ImageSource } from 'expo-image';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { SafeImage } from '@/components/home/SafeImage';
import { CardShadow, FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';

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
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Meet the Artisan</Text>

      <View style={styles.card}>
        <SafeImage
          source={artisan.portrait ?? ''}
          alt={artisan.businessName}
          style={styles.portrait}
          fallbackLabel={artisan.businessName}
        />

        <View style={styles.info}>
          <View style={styles.topRow}>
            <Text style={styles.name} numberOfLines={1}>
              {artisan.businessName}
            </Text>
            {artisan.isAcceptingOrders !== undefined ? (
              <View
                style={[
                  styles.statusBadge,
                  artisan.isAcceptingOrders
                    ? styles.statusBadgeActive
                    : styles.statusBadgePaused,
                ]}>
                <Text
                  style={[
                    styles.statusBadgeText,
                    artisan.isAcceptingOrders
                      ? styles.statusBadgeTextActive
                      : styles.statusBadgeTextPaused,
                  ]}>
                  {artisan.isAcceptingOrders ? 'Accepting Orders' : 'Paused Orders'}
                </Text>
              </View>
            ) : null}
          </View>

          <Text style={styles.specialty} numberOfLines={1}>
            {artisan.craftSpecialty}
          </Text>

          <View style={styles.locationRow}>
            <Ionicons name="location-outline" size={14} color={Palette.textSecondary} />
            <Text style={styles.location} numberOfLines={1}>
              {artisan.location}
            </Text>
          </View>

          {onPressViewProfile ? (
            <Pressable
              onPress={() => onPressViewProfile(artisan)}
              style={({ pressed }) => [styles.profileButton, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={`View artisan details for ${artisan.businessName}`}>
              <Text style={styles.profileButtonText}>About This Workshop</Text>
              <Ionicons name="arrow-forward" size={14} color={Palette.forestGreen} />
            </Pressable>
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
