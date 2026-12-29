import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { CardShadow, FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';
import { AddressRecord } from '@/types/address';

interface SavedAddressSelectorProps {
  addresses: AddressRecord[];
  selectedAddressId: string | null;
  loading: boolean;
  error: string | null;
  mutatingAddressId: string | null;
  disabled?: boolean;
  onSelectAddress: (addressId: string) => void;
  onRetryLoad: () => void;
  onPressAdd: () => void;
  onPressEdit: (address: AddressRecord) => void;
  onPressSetDefault: (address: AddressRecord) => void;
  onPressDelete: (address: AddressRecord) => void;
  onPressManageAll: () => void;
}

export function SavedAddressSelector({
  addresses,
  selectedAddressId,
  loading,
  error,
  mutatingAddressId,
  disabled = false,
  onSelectAddress,
  onRetryLoad,
  onPressAdd,
  onPressEdit,
  onPressSetDefault,
  onPressDelete,
  onPressManageAll,
}: SavedAddressSelectorProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const colors = useThemeColors();

  const handleRequestDelete = (address: AddressRecord) => {
    if (disabled || mutatingAddressId) return;

    if (Platform.OS === 'web') {
      setConfirmDeleteId(address.id);
      return;
    }

    Alert.alert(
      'Delete Saved Address?',
      `Remove "${address.label || address.recipient_name}" from your saved addresses?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => onPressDelete(address),
        },
      ]
    );
  };

  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Saved Addresses</Text>
        <View style={styles.headerActions}>
          <Pressable
            onPress={onPressManageAll}
            disabled={disabled}
            style={({ pressed }) => [styles.linkButton, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Manage all saved addresses">
            <Text style={[styles.linkText, { color: colors.secondaryAccent }]}>Manage</Text>
          </Pressable>

          <Pressable
            onPress={onPressAdd}
            disabled={disabled}
            style={({ pressed }) => [styles.addPill, { backgroundColor: colors.secondaryAccent }, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Add new saved address">
            <Ionicons name="add" size={15} color={colors.background} />
            <Text style={[styles.addPillText, { color: colors.background }]}>Add New</Text>
          </Pressable>
        </View>
      </View>

      {loading && addresses.length === 0 ? (
        <View style={[styles.stateCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
          <ActivityIndicator size="small" color={colors.accent} />
          <Text style={[styles.stateTitle, { color: colors.text }]}>Loading Saved Addresses</Text>
          <Text style={[styles.stateText, { color: colors.textSecondary }]}>Fetching your saved delivery addresses...</Text>
        </View>
      ) : error && addresses.length === 0 ? (
        <View style={[styles.stateCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
          <Ionicons name="cloud-offline-outline" size={26} color={colors.accent} />
          <Text style={[styles.stateTitle, { color: colors.text }]}>Could Not Load Addresses</Text>
          <Text style={[styles.stateText, { color: colors.textSecondary }]}>{error}</Text>
          <Pressable
            onPress={onRetryLoad}
            style={({ pressed }) => [styles.retryButton, { backgroundColor: colors.accent }, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Retry loading saved addresses">
            <Text style={[styles.retryText, { color: colors.background }]}>Retry</Text>
          </Pressable>
        </View>
      ) : addresses.length === 0 ? (
        <View style={[styles.stateCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
          <Ionicons name="location-outline" size={28} color={colors.secondaryAccent} />
          <Text style={[styles.stateTitle, { color: colors.text }]}>No Saved Addresses Yet</Text>
          <Text style={styles.stateText}>
            Save an address for faster checkout, or switch to One-time Address above.
          </Text>
          <Pressable
            onPress={onPressAdd}
            disabled={disabled}
            style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Create your first saved address">
            <Text style={[styles.retryText, { color: colors.background }]}>Add Saved Address</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.list}>
          {error ? (
            <View style={[styles.inlineErrorBanner, { backgroundColor: colors.backgroundSelected, borderColor: colors.accent }]}>
              <Ionicons name="alert-circle-outline" size={16} color={colors.accent} />
              <Text style={[styles.inlineErrorText, { color: colors.accent }]}>{error}</Text>
            </View>
          ) : null}

          {addresses.map((address) => {
            const isSelected = address.id === selectedAddressId;
            const isMutatingThis = mutatingAddressId === address.id;
            const isAnyMutating = mutatingAddressId !== null;
            const showWebConfirm = confirmDeleteId === address.id;

            return (
              <View
                key={address.id}
                style={[
                  styles.addressCard,
                  { backgroundColor: colors.backgroundElement, borderColor: colors.border },
                  isSelected && [styles.addressCardSelected, { borderColor: colors.accent, backgroundColor: colors.backgroundSelected }],
                ]}>
                <Pressable
                  onPress={() => onSelectAddress(address.id)}
                  disabled={disabled}
                  style={styles.selectArea}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: isSelected }}
                  accessibilityLabel={`Select ${address.label || address.recipient_name}`}>
                  <View
                    style={[styles.radioOuter, { borderColor: colors.textSecondary }, isSelected && [styles.radioOuterSelected, { borderColor: colors.accent }] ]}>
                    {isSelected ? <View style={[styles.radioInner, { backgroundColor: colors.accent }]} /> : null}
                  </View>

                  <View style={styles.addressBody}>
                    <View style={styles.badgeRow}>
                      {address.label ? (
                        <View style={[styles.labelPill, { backgroundColor: colors.backgroundSelected }]}>
                          <Text style={[styles.labelPillText, { color: colors.text }]}>{address.label}</Text>
                        </View>
                      ) : null}
                      {address.is_default ? (
                        <View style={[styles.defaultPill, { backgroundColor: colors.backgroundSelected }]}>
                          <Text style={[styles.defaultPillText, { color: colors.secondaryAccent }]}>Default</Text>
                        </View>
                      ) : null}
                    </View>

                    <Text style={[styles.recipient, { color: colors.text }]}>{address.recipient_name}</Text>
                    <Text style={[styles.metaText, { color: colors.textSecondary }]}>{address.phone_number}</Text>
                    <Text style={[styles.streetText, { color: colors.text }]}>
                      {address.street_address}, {address.city}, {address.region}
                    </Text>
                    {address.delivery_instructions ? (
                      <Text style={[styles.instructionsText, { color: colors.textSecondary }]}>
                        Note: {address.delivery_instructions}
                      </Text>
                    ) : null}
                  </View>
                </Pressable>

                <View style={styles.actionsRow}>
                  {!address.is_default ? (
                    <Pressable
                      onPress={() => onPressSetDefault(address)}
                      disabled={disabled || isAnyMutating}
                      style={({ pressed }) => [
                        styles.actionChip,
                        (disabled || isAnyMutating) && styles.disabledAction,
                        pressed && styles.pressed,
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Set address as default">
                      <Text style={[styles.actionChipText, { color: colors.text }]}>Set Default</Text>
                    </Pressable>
                  ) : null}

                  <Pressable
                    onPress={() => onPressEdit(address)}
                    disabled={disabled || isAnyMutating}
                    style={({ pressed }) => [
                      styles.actionChip,
                      (disabled || isAnyMutating) && styles.disabledAction,
                      pressed && styles.pressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Edit address">
                    <Text style={[styles.actionChipText, { color: colors.text }]}>Edit</Text>
                  </Pressable>

                  <Pressable
                    onPress={() => handleRequestDelete(address)}
                    disabled={disabled || isAnyMutating}
                    style={({ pressed }) => [
                      styles.actionChipDanger,
                      (disabled || isAnyMutating) && styles.disabledAction,
                      pressed && styles.pressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Delete address">
                    {isMutatingThis ? (
                      <ActivityIndicator size="small" color={colors.accent} />
                    ) : (
                      <Text style={[styles.actionChipDangerText, { color: colors.accent }]}>Delete</Text>
                    )}
                  </Pressable>
                </View>

                {showWebConfirm ? (
                  <View style={[styles.confirmRow, { backgroundColor: colors.backgroundSelected }]}>
                    <Text style={[styles.confirmLabel, { color: colors.accent }]}>Delete this address?</Text>
                    <View style={styles.confirmButtons}>
                      <Pressable
                        onPress={() => setConfirmDeleteId(null)}
                        style={[styles.confirmCancelBtn, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
                        <Text style={[styles.confirmCancelText, { color: colors.text }]}>Cancel</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => {
                          setConfirmDeleteId(null);
                          onPressDelete(address);
                        }}
                        style={[styles.confirmDeleteBtn, { backgroundColor: colors.accent }]}>
                        <Text style={[styles.confirmDeleteText, { color: colors.background }]}>Confirm</Text>
                      </Pressable>
                    </View>
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  sectionTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 18,
    color: Palette.charcoal,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  linkButton: {
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  linkText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13,
    color: Palette.forestGreen,
  },
  addPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Palette.forestGreen,
    borderRadius: Radius.pill,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  addPillText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12,
    color: Palette.surface,
  },
  stateCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.lg,
    alignItems: 'center',
    gap: Spacing.xs,
    ...CardShadow,
  },
  stateTitle: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15,
    color: Palette.charcoal,
    marginTop: 2,
  },
  stateText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 19,
    color: Palette.textSecondary,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: Spacing.xs,
    backgroundColor: Palette.terracotta,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.lg,
    paddingVertical: 8,
  },
  retryText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13,
    color: Palette.surface,
  },
  list: {
    gap: Spacing.sm,
  },
  inlineErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    backgroundColor: '#FBEAEA',
    borderWidth: 1,
    borderColor: Palette.error,
    borderRadius: Radius.md,
    padding: Spacing.sm,
  },
  inlineErrorText: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    color: Palette.error,
  },
  addressCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.md,
    gap: Spacing.sm,
    ...CardShadow,
  },
  addressCardSelected: {
    borderColor: Palette.terracotta,
    backgroundColor: '#FFFDF9',
  },
  selectArea: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  radioOuter: {
    marginTop: 2,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.8,
    borderColor: Palette.textMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOuterSelected: {
    borderColor: Palette.terracotta,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Palette.terracotta,
  },
  addressBody: {
    flex: 1,
    gap: 3,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 2,
  },
  labelPill: {
    backgroundColor: Palette.surfaceMuted,
    borderRadius: Radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  labelPillText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11,
    color: Palette.charcoal,
  },
  defaultPill: {
    backgroundColor: Palette.forestGreenSoft,
    borderRadius: Radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  defaultPillText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11,
    color: Palette.forestGreen,
  },
  recipient: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14.5,
    color: Palette.charcoal,
  },
  metaText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    color: Palette.textSecondary,
  },
  streetText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 18,
    color: Palette.charcoal,
  },
  instructionsText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    color: Palette.textMuted,
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: Spacing.xs,
    borderTopWidth: 1,
    borderTopColor: Palette.border,
    paddingTop: Spacing.sm,
  },
  actionChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.warmIvory,
  },
  actionChipText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11.5,
    color: Palette.charcoal,
  },
  actionChipDanger: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: '#E8B8B8',
    backgroundColor: '#FDF6F6',
  },
  actionChipDangerText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11.5,
    color: Palette.error,
  },
  disabledAction: {
    opacity: 0.5,
  },
  confirmRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    backgroundColor: '#FBEAEA',
    borderRadius: Radius.md,
    padding: Spacing.sm,
  },
  confirmLabel: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    color: Palette.error,
  },
  confirmButtons: {
    flexDirection: 'row',
    gap: Spacing.xs,
  },
  confirmCancelBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  confirmCancelText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12,
    color: Palette.charcoal,
  },
  confirmDeleteBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
    backgroundColor: Palette.error,
  },
  confirmDeleteText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12,
    color: Palette.surface,
  },
  pressed: {
    opacity: 0.82,
  },
});
