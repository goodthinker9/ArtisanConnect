import { Ionicons } from '@expo/vector-icons';
import { useThemeColors } from '@/context/ThemeContext';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AuthButton } from '@/components/auth/AuthButton';
import { GuestSignInPanel } from '@/components/auth/GuestSignInPanel';
import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';
import {
  EditProfileModal,
  EditProfileValues,
} from '@/components/profile/EditProfileModal';
import {
  CardShadow,
  Colors,
  FontFamilies,
  MaxContentWidth,
  Palette,
  Radius,
  Spacing,
} from '@/constants/theme';
import { Href, router } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { useNotifications } from '@/context/NotificationsContext';
import { isEligibleArtisanShopUser } from '@/services/artisanProductsApi';
import { formatUserProfileError, updateMyProfile } from '@/services/usersApi';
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
  const {
    isAuthenticated,
    user,
    artisanProfile,
    accessToken,
    signOut,
    updateUserProfile,
  } = useAuth();
  const { unreadCount } = useNotifications();
  const [signingOut, setSigningOut] = useState(false);
  const [editProfileVisible, setEditProfileVisible] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<string | null>(null);
  const colors = useThemeColors();

  const currentUserIdRef = useRef<string | null>(user?.id ?? null);
  const mountedRef = useRef(true);

  currentUserIdRef.current = isAuthenticated && user ? user.id : null;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setEditProfileVisible(false);
    setProfileFeedback(null);
  }, [user?.id, isAuthenticated]);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  };

  const handleSaveProfile = useCallback(
    async (values: EditProfileValues): Promise<string | null> => {
      if (!accessToken || !user) {
        return 'Please sign in again to update your profile.';
      }
      const expectedUserId = user.id;
      try {
        const updated = await updateMyProfile(accessToken, {
          full_name: values.full_name,
          phone_number: values.phone_number,
        });
        if (!mountedRef.current || currentUserIdRef.current !== expectedUserId) {
          return null;
        }
        updateUserProfile(updated);
        setEditProfileVisible(false);
        setProfileFeedback('Your profile was updated.');
        return null;
      } catch (err) {
        if (!mountedRef.current || currentUserIdRef.current !== expectedUserId) {
          return null;
        }
        return formatUserProfileError(err);
      }
    },
    [accessToken, updateUserProfile, user]
  );

  if (!isAuthenticated || !user) {
    return (
      <SafeAreaView
        testID="profile-screen"
        style={[styles.safeArea, { backgroundColor: colors.background }]}
        edges={['top']}>
        <View style={styles.header}>
          <Text style={[styles.headerTitle, { color: colors.text }]}>Profile</Text>
          <View
            style={[
              styles.guestBadge,
              { backgroundColor: colors.backgroundElement },
            ]}>
            <Text style={[styles.guestBadgeText, { color: colors.textSecondary }]}>
              Guest
            </Text>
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
  const unreadBadgeLabel = unreadCount > 99 ? '99+' : String(unreadCount);
  const notificationsAccessibilityLabel =
    unreadCount > 0 ? `Notifications, ${unreadBadgeLabel} unread` : 'Notifications';

  return (
    <SafeAreaView
      testID="profile-screen"
      style={[styles.safeArea, { backgroundColor: colors.background }]}
      edges={['top']}>
      <View style={styles.header}>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Profile</Text>
        <View
          style={[
            styles.roleBadge,
            { backgroundColor: colors.backgroundElement },
          ]}>
          <Text style={[styles.roleBadgeText, { color: colors.secondaryAccent }]}>
            {roleLabel}
          </Text>
        </View>
      </View>
      <TibebAccentStrip />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.innerColumn}>
          <View
            style={[
              styles.card,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            ]}>
            <View style={styles.identityRow}>
              <View
                style={[
                  styles.avatarCircle,
                  { backgroundColor: colors.secondaryAccent },
                ]}>
                <Text style={styles.avatarText}>{getInitials(user.full_name, user.email)}</Text>
              </View>
              <View style={styles.identityText}>
                <Text style={[styles.name, { color: colors.text }]}>{displayName}</Text>
                <Text style={[styles.email, { color: colors.textSecondary }]}>
                  {user.email}
                </Text>
                <View style={styles.statusRow}>
                  <View
                    style={[styles.activeDot, { backgroundColor: colors.secondaryAccent }]}
                  />
                  <Text style={[styles.activeText, { color: colors.secondaryAccent }]}>
                    Active account
                  </Text>
                </View>
              </View>
            </View>

            <View style={[styles.divider, { backgroundColor: colors.border }]} />

            <Text style={[styles.roleDescription, { color: colors.textSecondary }]}>
              {ROLE_DESCRIPTIONS[user.role]}
            </Text>
          </View>

          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Account
            </Text>
            <View
              style={[
                styles.card,
                { backgroundColor: colors.backgroundElement, borderColor: colors.border },
              ]}>
              <DetailRow label="Role" value={roleLabel} />
              <View style={[styles.divider, { backgroundColor: colors.border }]} />
              <DetailRow label="Account Status" value={humanizeStatus(user.account_status)} />
              <View style={[styles.divider, { backgroundColor: colors.border }]} />
              <DetailRow label="Phone Number" value={user.phone_number || 'Not provided'} />
              <View style={[styles.divider, { backgroundColor: colors.border }]} />
              <DetailRow label="Member Since" value={formatMemberSince(user.created_at)} />
            </View>

            <View
              style={[
                styles.cardGroup,
                { borderColor: colors.border, backgroundColor: colors.backgroundElement },
              ]}>
              <ActionRow
                testID="profile-edit-button"
                icon="create-outline"
                label="Edit Profile"
                accessibilityLabel="Edit Profile"
                onPress={() => {
                  setProfileFeedback(null);
                  setEditProfileVisible(true);
                }}
              />
              <ActionRow
                testID="profile-notifications-row"
                icon="notifications-outline"
                label="Notifications"
                accessibilityLabel={notificationsAccessibilityLabel}
                badge={unreadCount > 0 ? unreadBadgeLabel : undefined}
                badgeTestID="profile-notifications-badge"
                onPress={() => router.push('/notifications')}
              />
            </View>

            {profileFeedback ? (
              <View
                testID="profile-update-feedback"
                style={[
                  styles.feedbackBanner,
                  {
                    backgroundColor: colors.backgroundSelected,
                    borderColor: colors.secondaryAccent,
                  },
                ]}>
                <Ionicons
                  name="checkmark-circle-outline"
                  size={16}
                  color={colors.secondaryAccent}
                />
                <Text style={[styles.feedbackText, { color: colors.secondaryAccent }]}>
                  {profileFeedback}
                </Text>
              </View>
            ) : null}

          </View>

          <View style={styles.section} testID="account-actions-section">
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Account Actions
            </Text>
            <Pressable
              testID="sign-out-button"
              onPress={handleSignOut}
              disabled={signingOut}
              accessibilityRole="button"
              accessibilityLabel="Sign out of your account"
              style={({ pressed }) => [
                styles.signOutRow,
                { borderColor: colors.accent, backgroundColor: colors.backgroundElement },
                pressed && !signingOut && styles.actionRowPressed,
              ]}>
              <View
                style={[
                  styles.actionIconCircle,
                  { backgroundColor: colors.backgroundSelected },
                ]}>
                {signingOut ? (
                  <ActivityIndicator size="small" color={colors.accent} />
                ) : (
                  <Ionicons name="log-out-outline" size={18} color={colors.accent} />
                )}
              </View>
              <Text style={[styles.signOutLabel, { color: colors.accent }]}>
                Sign Out
              </Text>
            </Pressable>
          </View>

          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Shopping
            </Text>
            <View style={[styles.cardGroup, { borderColor: colors.border, backgroundColor: colors.backgroundElement }]}>

              <ActionRow
                icon="location-outline"
                label="Saved Delivery Addresses"
                onPress={() => router.push('/addresses')}
              />
            </View>
          </View>

          {user.role === 'customer' || artisanProfile || canManageShop ? (
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>
                Artisan Workspace
              </Text>
              <View style={[styles.cardGroup, { borderColor: colors.border, backgroundColor: colors.backgroundElement }]}>

              {!artisanProfile && user.role === 'customer' ? (
                <ActionRow
                  icon="construct-outline"
                  label="Become an Artisan"
                  onPress={() => router.push('/artisan/apply')}
                />
              ) : null}

              {canManageShop ? (
                <ActionRow
                  icon="storefront-outline"
                  label="Manage Shop & Products"
                  onPress={() => router.push('/artisan/products' as Href)}
                />
              ) : null}

              {canManageShop ? (
                <ActionRow
                  icon="receipt-outline"
                  label="Artisan Orders"
                  onPress={() => router.push('/artisan/orders' as Href)}
                />
              ) : null}

              {artisanProfile ? (
                <ActionRow
                  icon="create-outline"
                  label="Manage Artisan Profile"
                  onPress={() => router.push('/artisan/profile')}
                />
              ) : null}

              {artisanProfile ? (
                <ActionRow
                  icon="shield-checkmark-outline"
                  label="Verification Status"
                  onPress={() => router.push('/artisan/verification')}
                />
              ) : null}
              </View>
            </View>
          ) : null}

          {artisanProfile ? (
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>
                Artisan Profile
              </Text>
              <View
                style={[
                  styles.card,
                  { backgroundColor: colors.backgroundElement, borderColor: colors.border },
                ]}>
                <DetailRow label="Business Name" value={artisanProfile.business_name} />
                <View style={[styles.divider, { backgroundColor: colors.border }]} />
                <DetailRow label="Craft Specialty" value={artisanProfile.craft_specialty} />
                <View style={[styles.divider, { backgroundColor: colors.border }]} />
                <DetailRow
                  label="Verification"
                  value={humanizeStatus(artisanProfile.verification_status)}
                />
                <View style={[styles.divider, { backgroundColor: colors.border }]} />
                <DetailRow
                  label="Accepting Orders"
                  value={artisanProfile.is_accepting_orders ? 'Yes' : 'No'}
                />
              </View>
            </View>
          ) : null}

          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Support & Information
            </Text>
            <View
              style={[
                styles.card,
                { backgroundColor: colors.backgroundElement, borderColor: colors.border },
              ]}>
              <Text style={[styles.footnote, { color: colors.textSecondary }]}>
                Your role and account status come from the ArtisanConnect server.
              </Text>
            </View>
          </View>
        </View>
      </ScrollView>

      <EditProfileModal
        visible={editProfileVisible}
        user={user}
        onClose={() => setEditProfileVisible(false)}
        onSubmit={handleSaveProfile}
      />
    </SafeAreaView>
  );
}

function ActionRow({
  icon,
  label,
  description,
  onPress,
  destructive = false,
  testID,
  accessibilityLabel,
  badge,
  badgeTestID,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  description?: string;
  onPress: () => void;
  destructive?: boolean;
  testID?: string;
  accessibilityLabel?: string;
  badge?: string;
  badgeTestID?: string;
}) {
  const colors = useThemeColors();
  const color = destructive ? colors.accent : colors.text;
  const iconColor = destructive ? colors.accent : colors.secondaryAccent;
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      style={({ pressed }) => [
        styles.actionRow,
        { backgroundColor: colors.backgroundElement, borderBottomColor: colors.border },
        pressed && styles.actionRowPressed,
      ]}>
      <View
        style={[
          styles.actionIconCircle,
          { backgroundColor: colors.backgroundSelected },
        ]}>
        <Ionicons name={icon} size={18} color={iconColor} />
      </View>
      <View style={styles.actionRowCopy}>
        <Text style={[styles.actionRowLabel, { color }]}>{label}</Text>
        {description ? (
          <Text style={[styles.actionRowDescription, { color: colors.textSecondary }]}>
            {description}
          </Text>
        ) : null}
      </View>
      {badge ? (
        <View
          testID={badgeTestID}
          style={[styles.unreadBadge, { backgroundColor: colors.accent }]}>
          <Text style={styles.unreadBadgeText}>{badge}</Text>
        </View>
      ) : null}
      <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
    </Pressable>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  const colors = useThemeColors();
  return (
    <View style={styles.detailRow}>
      <Text style={[styles.detailLabel, { color: colors.textSecondary }]}>
        {label}
      </Text>
      <Text style={[styles.detailValue, { color: colors.text }]}>{value}</Text>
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
  preferenceTitle: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15,
    color: Palette.charcoal,
  },
  preferenceDescription: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 18,
    color: Palette.textSecondary,
  },
  appearanceOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.lg,
    backgroundColor: Palette.surface,
    padding: Spacing.md,
  },
  appearanceOptionSelected: {
    borderColor: Palette.terracotta,
    backgroundColor: Palette.terracottaSoft,
  },
  appearanceOptionPressed: {
    opacity: 0.85,
  },
  appearanceOptionCopy: {
    flex: 1,
    gap: 2,
  },
  appearanceOptionLabel: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.charcoal,
  },
  appearanceOptionLabelSelected: {
    color: Palette.terracottaDark,
  },
  appearanceOptionDescription: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    lineHeight: 17,
    color: Palette.textSecondary,
  },
  fieldError: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
    color: Palette.error,
  },
  appearanceRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    justifyContent: 'space-between',
  },
  appearanceIconButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: Radius.lg,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.xs,
  },
  appearanceIconButtonSelected: {
    borderWidth: 2,
  },
  appearanceIconLabel: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 11,
  },
  cardGroup: {
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    overflow: 'hidden',
    gap: 0,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: Palette.border,
  },
  actionRowPressed: {
    opacity: 0.85,
  },
  actionIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionRowCopy: {
    flex: 1,
    gap: 2,
  },
  actionRowLabel: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
  },
  actionRowDescription: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    lineHeight: 16,
  },
  signOutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.md,
    borderRadius: Radius.lg,
    borderWidth: 1,
  },
  signOutLabel: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
  },
  unreadBadge: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 6,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadBadgeText: {
    fontFamily: FontFamilies.bodyBold,
    fontSize: 11,
    color: Palette.surface,
  },
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  feedbackText: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
  },
});
