import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GuestSignInPanel } from '@/components/auth/GuestSignInPanel';
import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';
import { FontFamilies, MaxContentWidth, Palette, Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';

export default function OrdersScreen() {
  const { isAuthenticated } = useAuth();

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>My Orders</Text>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{isAuthenticated ? 'Coming Soon' : 'Account'}</Text>
        </View>
      </View>
      <TibebAccentStrip />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        <View style={styles.innerColumn}>
          {isAuthenticated ? (
            <View style={styles.emptyCard}>
              <View style={styles.iconCircle}>
                <Ionicons name="receipt-outline" size={30} color={Palette.terracotta} />
              </View>
              <Text style={styles.emptyTitle}>Order History Coming Soon</Text>
              <Text style={styles.emptyBody}>
                Ordering and order tracking are not connected yet. Your real orders will appear
                here after the Orders API is added. No sample orders are shown for your account.
              </Text>
              <Pressable
                onPress={() => router.navigate('/')}
                style={({ pressed }) => [styles.ctaButton, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Browse products on Home">
                <Text style={styles.ctaText}>Browse Products</Text>
              </Pressable>
            </View>
          ) : (
            <GuestSignInPanel
              icon="receipt-outline"
              title="Sign In to View Orders"
              description="Order history is available for signed-in accounts. Sign in to see your orders when ordering is connected."
            />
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
    backgroundColor: Palette.forestGreenSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  badgeText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11,
    color: Palette.forestGreen,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    alignItems: 'center',
    padding: Spacing.lg,
    paddingBottom: Spacing.xl,
  },
  innerColumn: {
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  emptyCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.sm,
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Palette.terracottaSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.xs,
  },
  emptyTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 19,
    color: Palette.charcoal,
    textAlign: 'center',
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
