import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AuthButton } from '@/components/auth/AuthButton';
import { GuestSignInPanel } from '@/components/auth/GuestSignInPanel';
import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';
import {
  CardShadow,
  FontFamilies,
  MaxContentWidth,
  Palette,
  Radius,
  Spacing,
} from '@/constants/theme';
import { Href, router } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { isEligibleArtisanShopUser } from '@/services/artisanProductsApi';
import { UserRole } from '@/types/auth';

const ROLE_LABELS: Record<UserRole, string> = {
  customer: 'Customer',
  artisan: 'Artisan',
  admin: 'Administrator',
};

const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  customer: 'Shop handcrafted products and manage your orders.',
  artisan: 'Manage your workshop profile and craft listings.',
  admin: 'Manage marketplace content and accounts.',
};

function getDisplayName(fullName: string | null, email: string): string {
  if (fullName && fullName.trim()) return fullName.trim();
  return email;
}

function getInitials(fullName: string | null, email: string): string {
  const source = (fullName && fullName.trim()) || email;
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  if (parts.length === 0) return 'AC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function formatMemberSince(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Not available';
  try {
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return date.toDateString();
  }
}

function humanizeStatus(value: string): string {
  return value
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export default function ProfileScreen() {
  const { isAuthenticated, user, artisanProfile, signOut } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  };

  if (!isAuthenticated || !user) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Profile</Text>
          <View style={styles.guestBadge}>
            <Text style={styles.guestBadgeText}>Guest</Text>
          </View>
        </View>
        <TibebAccentStrip />

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}>
          <View style={styles.innerColumn}>
            <GuestSignInPanel
              icon="person-outline"
              title="Sign In to Your Account"
              description="Sign in to see your profile, role, and account status. Checkout and order details need a signed-in account."
            />
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const displayName = getDisplayName(user.full_name, user.email);
  const roleLabel = ROLE_LABELS[user.role] ?? user.role;
  const canManageShop = isEligibleArtisanShopUser(user, artisanProfile);

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Profile</Text>
        <View style={styles.roleBadge}>
          <Text style={styles.roleBadgeText}>{roleLabel}</Text>
        </View>
      </View>
      <TibebAccentStrip />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.innerColumn}>
          <View style={styles.card}>
            <View style={styles.identityRow}>
              <View style={styles.avatarCircle}>
                <Text style={styles.avatarText}>{getInitials(user.full_name, user.email)}</Text>
              </View>
              <View style={styles.identityText}>
                <Text style={styles.name}>{displayName}</Text>
                <Text style={styles.email}>{user.email}</Text>
                <View style={styles.statusRow}>
                  <View style={styles.activeDot} />
                  <Text style={styles.activeText}>Active account</Text>
                </View>
              </View>
            </View>

            <View style={styles.divider} />

            <Text style={styles.roleDescription}>{ROLE_DESCRIPTIONS[user.role]}</Text>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Account Details</Text>
            <View style={styles.card}>
              <DetailRow label="Role" value={roleLabel} />
              <View style={styles.divider} />
              <DetailRow label="Account Status" value={humanizeStatus(user.account_status)} />
              <View style={styles.divider} />
              <DetailRow label="Phone Number" value={user.phone_number || 'Not provided'} />
              <View style={styles.divider} />
              <DetailRow label="Member Since" value={formatMemberSince(user.created_at)} />
            </View>
          </View>

          {artisanProfile ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Artisan Profile</Text>
              <View style={styles.card}>
                <DetailRow label="Business Name" value={artisanProfile.business_name} />
                <View style={styles.divider} />
                <DetailRow label="Craft Specialty" value={artisanProfile.craft_specialty} />
                <View style={styles.divider} />
                <DetailRow
                  label="Verification"
                  value={humanizeStatus(artisanProfile.verification_status)}
                />
                <View style={styles.divider} />
                <DetailRow
                  label="Accepting Orders"
                  value={artisanProfile.is_accepting_orders ? 'Yes' : 'No'}
                />
              </View>
            </View>
          ) : null}

          {!artisanProfile && user.role === 'customer' ? (
            <AuthButton
              label="Become an Artisan"
              onPress={() => router.push('/artisan/apply')}
              icon="construct-outline"
              accessibilityLabel="Become an artisan"
            />
          ) : null}

          {canManageShop ? (
            <AuthButton
              label="Manage Shop & Products"
              onPress={() => router.push('/artisan/products' as Href)}
              icon="storefront-outline"
              accessibilityLabel="Manage shop and products"
            />
          ) : null}

          {canManageShop ? (
            <AuthButton
              label="Artisan Orders"
              onPress={() => router.push('/artisan/orders' as Href)}
              icon="receipt-outline"
              accessibilityLabel="View artisan orders"
            />
          ) : null}

          {artisanProfile ? (
            <AuthButton
              label="Manage Artisan Profile"
              variant="secondary"
              onPress={() => router.push('/artisan/profile')}
              icon="create-outline"
              accessibilityLabel="Manage artisan profile"
            />
          ) : null}

          {artisanProfile ? (
            <AuthButton
              label="Verification Status"
              variant="secondary"
              onPress={() => router.push('/artisan/verification')}
              icon="shield-checkmark-outline"
              accessibilityLabel="View verification status"
            />
          ) : null}

          <AuthButton
            label="Saved Delivery Addresses"
            variant="secondary"
            onPress={() => router.push('/addresses')}
            icon="location-outline"
            accessibilityLabel="Manage saved delivery addresses"
          />

          <AuthButton
            label="Sign Out"
            variant="secondary"
            onPress={handleSignOut}
            loading={signingOut}
            icon="log-out-outline"
            accessibilityLabel="Sign out of your account"
          />

          <Text style={styles.footnote}>
            Your role and account status come from the ArtisanConnect server.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value}</Text>
    </View>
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
  guestBadge: {
    backgroundColor: Palette.surfaceMuted,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  guestBadgeText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11,
    color: Palette.textSecondary,
  },
  roleBadge: {
    backgroundColor: Palette.forestGreenSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  roleBadgeText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11,
    color: Palette.forestGreen,
  },
  scrollContent: {
    alignItems: 'center',
    padding: Spacing.lg,
    paddingBottom: Spacing.xl,
  },
  innerColumn: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: Spacing.lg,
  },
  card: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.lg,
    gap: Spacing.md,
    ...CardShadow,
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  avatarCircle: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: Palette.forestGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 23,
    color: Palette.surface,
  },
  identityText: {
    flex: 1,
    gap: 3,
  },
  name: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 20,
    color: Palette.charcoal,
  },
  email: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    color: Palette.textSecondary,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  activeDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: Palette.forestGreen,
  },
  activeText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
    color: Palette.forestGreen,
  },
  divider: {
    height: 1,
    backgroundColor: Palette.border,
  },
  roleDescription: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    lineHeight: 20,
    color: Palette.textSecondary,
  },
  section: {
    gap: Spacing.sm,
  },
  sectionTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 18,
    color: Palette.charcoal,
    paddingHorizontal: Spacing.xs,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  detailLabel: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    color: Palette.textSecondary,
  },
  detailValue: {
    flex: 1,
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.charcoal,
    textAlign: 'right',
  },
  footnote: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    lineHeight: 17,
    color: Palette.textMuted,
    textAlign: 'center',
  },
});
