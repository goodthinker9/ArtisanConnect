import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useEffect } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AuthButton } from '@/components/auth/AuthButton';
import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';
import {
  CardShadow,
  FontFamilies,
  MaxContentWidth,
  Palette,
  Radius,
  Spacing,
} from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';

export default function ArtisanApplyScreen() {
  const { isAuthenticated, artisanProfile } = useAuth();

  useEffect(() => {
    if (!isAuthenticated) {
      router.replace('/login');
    }
  }, [isAuthenticated]);

  const handleStart = () => {
    router.push('/artisan/profile');
  };

  if (!isAuthenticated) {
    return null;
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        <View style={styles.innerColumn}>
          <View style={styles.header}>
            <Text style={styles.title}>Become an Artisan</Text>
            <Text style={styles.subtitle}>
              Share your craft with buyers across Ethiopia through ArtisanConnect.
            </Text>
          </View>
          <TibebAccentStrip />

          <View style={styles.card}>
            <Text style={styles.cardTitle}>What to expect</Text>
            <View style={styles.pointRow}>
              <Ionicons name="storefront-outline" size={20} color={Palette.forestGreen} />
              <Text style={styles.pointText}>
                Create an artisan profile with your workshop, craft specialty, and location.
              </Text>
            </View>
            <View style={styles.pointRow}>
              <Ionicons name="document-text-outline" size={20} color={Palette.forestGreen} />
              <Text style={styles.pointText}>
                You can upload verification documents as part of your application.
              </Text>
            </View>
            <View style={styles.pointRow}>
              <Ionicons name="shield-checkmark-outline" size={20} color={Palette.forestGreen} />
              <Text style={styles.pointText}>
                An administrator reviews applications. Approval is required before artisan selling
                features become available.
              </Text>
            </View>
            <View style={styles.pointRow}>
              <Ionicons name="person-outline" size={20} color={Palette.forestGreen} />
              <Text style={styles.pointText}>
                Your account stays a customer account until an administrator approves your
                application.
              </Text>
            </View>
          </View>

          {artisanProfile ? (
            <View style={styles.existingCard}>
              <Text style={styles.existingTitle}>You already have an artisan profile.</Text>
              <Text style={styles.existingText}>
                You can review or update your profile details below.
              </Text>
              <AuthButton
                label="Edit Artisan Profile"
                onPress={() => router.push('/artisan/profile')}
                icon="create-outline"
                accessibilityLabel="Edit artisan profile"
              />
              <AuthButton
                label="Verification Status"
                variant="secondary"
                onPress={() => router.push('/artisan/verification')}
                icon="shield-checkmark-outline"
                accessibilityLabel="View verification status"
              />
            </View>
          ) : (
            <AuthButton
              label="Start Application"
              onPress={handleStart}
              icon="arrow-forward"
              accessibilityLabel="Start artisan application"
            />
          )}

          <Text style={styles.footnote}>
            ArtisanConnect supports Ethiopian weavers, potters, jewelers, and other makers.
          </Text>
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
  scrollContent: {
    alignItems: 'center',
    padding: Spacing.lg,
    paddingBottom: Spacing.xl,
  },
  innerColumn: {
    width: '100%',
    maxWidth: Math.min(MaxContentWidth, 520),
    gap: Spacing.lg,
  },
  header: {
    gap: 6,
  },
  title: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 26,
    color: Palette.charcoal,
  },
  subtitle: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    lineHeight: 21,
    color: Palette.textSecondary,
  },
  card: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.xl,
    gap: Spacing.md,
    ...CardShadow,
  },
  cardTitle: {
    fontFamily: FontFamilies.headingSemiBold,
    fontSize: 18,
    color: Palette.charcoal,
  },
  pointRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.md,
  },
  pointText: {
    flex: 1,
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    lineHeight: 20,
    color: Palette.textSecondary,
  },
  existingCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.xl,
    gap: Spacing.md,
    ...CardShadow,
  },
  existingTitle: {
    fontFamily: FontFamilies.headingSemiBold,
    fontSize: 17,
    color: Palette.charcoal,
  },
  existingText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    lineHeight: 20,
    color: Palette.textSecondary,
  },
  footnote: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    lineHeight: 17,
    color: Palette.textMuted,
    textAlign: 'center',
  },
});