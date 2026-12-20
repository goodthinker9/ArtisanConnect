import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  SavedAddressFormModal,
  SavedAddressSubmitPayload,
} from '@/components/addresses/SavedAddressFormModal';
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
import {
  createAddress,
  deleteAddress,
  formatAddressError,
  listAddresses,
  updateAddress,
} from '@/services/addressesApi';
import { AddressRecord } from '@/types/address';

interface BannerState {
  tone: 'success' | 'error';
  message: string;
}

export default function SavedAddressesScreen() {
  const { isAuthenticated, user, accessToken } = useAuth();
  const activeUserId = isAuthenticated && user && accessToken ? user.id : null;

  const [addresses, setAddresses] = useState<AddressRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<BannerState | null>(null);
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [editingAddress, setEditingAddress] = useState<AddressRecord | null>(null);

  const mountedRef = useRef(true);
  const epochRef = useRef(0);
  const ownerIdRef = useRef<string | null>(activeUserId);
  const accessTokenRef = useRef<string | null>(accessToken);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const mutatingRef = useRef(false);
  const hasLoadedRef = useRef(false);

  accessTokenRef.current = accessToken;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      fetchAbortRef.current?.abort();
    };
  }, []);

  const loadUserAddresses = useCallback(
    async (expectedUserId: string, options?: { isRefresh?: boolean; silent?: boolean }) => {
      const token = accessTokenRef.current;
      if (!token || ownerIdRef.current !== expectedUserId) return;

      fetchAbortRef.current?.abort();
      const controller = new AbortController();
      fetchAbortRef.current = controller;
      const capturedEpoch = epochRef.current;

      if (mountedRef.current && !options?.silent) {
        setLoadError(null);
        if (options?.isRefresh || hasLoadedRef.current) {
          setRefreshing(true);
        } else {
          setLoading(true);
        }
      }

      try {
        const list = await listAddresses(token, controller.signal);
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          epochRef.current !== capturedEpoch ||
          ownerIdRef.current !== expectedUserId
        ) {
          return;
        }
        hasLoadedRef.current = true;
        setAddresses(list);
        setLoadError(null);
      } catch (err) {
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          epochRef.current !== capturedEpoch ||
          ownerIdRef.current !== expectedUserId
        ) {
          return;
        }
        setLoadError(formatAddressError(err));
      } finally {
        if (fetchAbortRef.current === controller) {
          fetchAbortRef.current = null;
        }
        if (
          mountedRef.current &&
          epochRef.current === capturedEpoch &&
          ownerIdRef.current === expectedUserId
        ) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    []
  );

  // Scope address list exclusively to activeUserId; wipe immediately on logout/switch.
  useEffect(() => {
    ownerIdRef.current = activeUserId;
    epochRef.current += 1;
    fetchAbortRef.current?.abort();
    mutatingRef.current = false;
    hasLoadedRef.current = false;

    setAddresses([]);
    setLoadError(null);
    setFeedback(null);
    setMutatingId(null);
    setConfirmDeleteId(null);
    setModalVisible(false);
    setEditingAddress(null);

    if (!activeUserId) {
      setLoading(false);
      setRefreshing(false);
      return;
    }

    void loadUserAddresses(activeUserId, { isRefresh: false });
  }, [activeUserId, loadUserAddresses]);

  useFocusEffect(
    useCallback(() => {
      if (!activeUserId || !hasLoadedRef.current) return;
      void loadUserAddresses(activeUserId, { silent: true });
    }, [activeUserId, loadUserAddresses])
  );

  const handleGoBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/profile');
    }
  };

  const handleOpenCreate = () => {
    if (mutatingRef.current) return;
    setEditingAddress(null);
    setModalVisible(true);
  };

  const handleOpenEdit = (address: AddressRecord) => {
    if (mutatingRef.current) return;
    setEditingAddress(address);
    setModalVisible(true);
  };

  const handleSubmitModal = async (
    payload: SavedAddressSubmitPayload
  ): Promise<string | null> => {
    const token = accessTokenRef.current;
    const expectedUserId = ownerIdRef.current;
    if (!token || !expectedUserId) {
      return 'Your session is unavailable. Please sign in again.';
    }
    if (mutatingRef.current) {
      return 'Another address update is in progress.';
    }

    mutatingRef.current = true;
    const capturedEpoch = epochRef.current;
    try {
      if (editingAddress) {
        await updateAddress(token, editingAddress.id, payload);
      } else {
        await createAddress(token, payload);
      }

      if (
        !mountedRef.current ||
        epochRef.current !== capturedEpoch ||
        ownerIdRef.current !== expectedUserId
      ) {
        return null;
      }

      setModalVisible(false);
      setEditingAddress(null);
      setFeedback({
        tone: 'success',
        message: editingAddress ? 'Saved address updated.' : 'New saved address added.',
      });
      await loadUserAddresses(expectedUserId, { isRefresh: true });
      return null;
    } catch (err) {
      if (epochRef.current !== capturedEpoch) return null;
      return formatAddressError(err);
    } finally {
      mutatingRef.current = false;
    }
  };

  const handleSetDefault = async (address: AddressRecord) => {
    const token = accessTokenRef.current;
    const expectedUserId = ownerIdRef.current;
    if (!token || !expectedUserId || mutatingRef.current || address.is_default) return;

    mutatingRef.current = true;
    setMutatingId(address.id);
    setFeedback(null);
    const capturedEpoch = epochRef.current;

    try {
      await updateAddress(token, address.id, { is_default: true });
      if (
        mountedRef.current &&
        epochRef.current === capturedEpoch &&
        ownerIdRef.current === expectedUserId
      ) {
        setFeedback({ tone: 'success', message: 'Default delivery address updated.' });
        await loadUserAddresses(expectedUserId, { isRefresh: true });
      }
    } catch (err) {
      if (mountedRef.current && epochRef.current === capturedEpoch) {
        setFeedback({ tone: 'error', message: formatAddressError(err) });
      }
    } finally {
      mutatingRef.current = false;
      if (mountedRef.current && epochRef.current === capturedEpoch) {
        setMutatingId(null);
      }
    }
  };

  const executeDelete = async (address: AddressRecord) => {
    const token = accessTokenRef.current;
    const expectedUserId = ownerIdRef.current;
    if (!token || !expectedUserId || mutatingRef.current) return;

    mutatingRef.current = true;
    setMutatingId(address.id);
    setFeedback(null);
    setConfirmDeleteId(null);
    const capturedEpoch = epochRef.current;

    try {
      await deleteAddress(token, address.id);
      if (
        mountedRef.current &&
        epochRef.current === capturedEpoch &&
        ownerIdRef.current === expectedUserId
      ) {
        setFeedback({ tone: 'success', message: 'Saved address deleted.' });
        await loadUserAddresses(expectedUserId, { isRefresh: true });
      }
    } catch (err) {
      if (mountedRef.current && epochRef.current === capturedEpoch) {
        setFeedback({ tone: 'error', message: formatAddressError(err) });
      }
    } finally {
      mutatingRef.current = false;
      if (mountedRef.current && epochRef.current === capturedEpoch) {
        setMutatingId(null);
      }
    }
  };

  const handleRequestDelete = (address: AddressRecord) => {
    if (mutatingRef.current) return;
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
          onPress: () => {
            void executeDelete(address);
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.header}>
        <Pressable
          onPress={handleGoBack}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={21} color={Palette.charcoal} />
        </Pressable>

        <Text style={styles.headerTitle}>Saved Addresses</Text>

        <Pressable
          onPress={handleOpenCreate}
          style={({ pressed }) => [styles.addHeaderButton, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Add new address">
          <Ionicons name="add" size={20} color={Palette.surface} />
        </Pressable>
      </View>
      <TibebAccentStrip />

      {loading && addresses.length === 0 ? (
        <View style={styles.centerWrapper}>
          <View style={styles.stateCard}>
            <ActivityIndicator size="large" color={Palette.terracotta} />
            <Text style={styles.stateTitle}>Loading Saved Addresses</Text>
            <Text style={styles.stateText}>Syncing your delivery addresses...</Text>
          </View>
        </View>
      ) : loadError && addresses.length === 0 ? (
        <View style={styles.centerWrapper}>
          <View style={styles.stateCard}>
            <Ionicons name="cloud-offline-outline" size={32} color={Palette.error} />
            <Text style={styles.stateTitle}>Could Not Load Addresses</Text>
            <Text style={styles.stateText}>{loadError}</Text>
            <Pressable
              onPress={() => {
                if (activeUserId) void loadUserAddresses(activeUserId, { isRefresh: false });
              }}
              style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Retry loading addresses">
              <Text style={styles.primaryButtonText}>Retry</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                if (activeUserId) void loadUserAddresses(activeUserId, { isRefresh: true });
              }}
              tintColor={Palette.terracotta}
            />
          }
          showsVerticalScrollIndicator={false}>
          <View style={styles.innerColumn}>
            {feedback ? (
              <View
                style={[
                  styles.feedbackBanner,
                  feedback.tone === 'success'
                    ? styles.feedbackSuccess
                    : styles.feedbackError,
                ]}>
                <Ionicons
                  name={
                    feedback.tone === 'success'
                      ? 'checkmark-circle-outline'
                      : 'alert-circle-outline'
                  }
                  size={18}
                  color={feedback.tone === 'success' ? Palette.forestGreen : Palette.error}
                />
                <Text
                  style={[
                    styles.feedbackText,
                    feedback.tone === 'success'
                      ? styles.feedbackTextSuccess
                      : styles.feedbackTextError,
                  ]}>
                  {feedback.message}
                </Text>
              </View>
            ) : null}

            {loadError ? (
              <View style={[styles.feedbackBanner, styles.feedbackError]}>
                <Ionicons name="alert-circle-outline" size={18} color={Palette.error} />
                <Text style={[styles.feedbackText, styles.feedbackTextError]}>
                  {loadError}
                </Text>
              </View>
            ) : null}

            {addresses.length === 0 ? (
              <View style={styles.stateCard}>
                <Ionicons name="location-outline" size={34} color={Palette.forestGreen} />
                <Text style={styles.stateTitle}>No Saved Addresses</Text>
                <Text style={styles.stateText}>
                  Add a delivery address so you can select it quickly at checkout.
                </Text>
                <Pressable
                  onPress={handleOpenCreate}
                  style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel="Add saved address">
                  <Text style={styles.primaryButtonText}>Add Saved Address</Text>
                </Pressable>
              </View>
            ) : (
              addresses.map((address) => {
                const isMutatingThis = mutatingId === address.id;
                const isAnyMutating = mutatingId !== null;
                const showWebConfirm = confirmDeleteId === address.id;

                return (
                  <View key={address.id} style={styles.addressCard}>
                    <View style={styles.badgeRow}>
                      {address.label ? (
                        <View style={styles.labelPill}>
                          <Text style={styles.labelPillText}>{address.label}</Text>
                        </View>
                      ) : null}
                      {address.is_default ? (
                        <View style={styles.defaultPill}>
                          <Text style={styles.defaultPillText}>Default Address</Text>
                        </View>
                      ) : null}
                    </View>

                    <Text style={styles.recipient}>{address.recipient_name}</Text>
                    <Text style={styles.phone}>{address.phone_number}</Text>
                    <Text style={styles.street}>
                      {address.street_address}, {address.city}, {address.region}
                    </Text>
                    {address.delivery_instructions ? (
                      <Text style={styles.notes}>Note: {address.delivery_instructions}</Text>
                    ) : null}

                    <View style={styles.actionsRow}>
                      {!address.is_default ? (
                        <Pressable
                          onPress={() => void handleSetDefault(address)}
                          disabled={isAnyMutating}
                          style={({ pressed }) => [
                            styles.actionChip,
                            isAnyMutating && styles.disabled,
                            pressed && styles.pressed,
                          ]}
                          accessibilityRole="button"
                          accessibilityLabel="Set as default">
                          <Text style={styles.actionChipText}>Set Default</Text>
                        </Pressable>
                      ) : null}

                      <Pressable
                        onPress={() => handleOpenEdit(address)}
                        disabled={isAnyMutating}
                        style={({ pressed }) => [
                          styles.actionChip,
                          isAnyMutating && styles.disabled,
                          pressed && styles.pressed,
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel="Edit saved address">
                        <Text style={styles.actionChipText}>Edit</Text>
                      </Pressable>

                      <Pressable
                        onPress={() => handleRequestDelete(address)}
                        disabled={isAnyMutating}
                        style={({ pressed }) => [
                          styles.actionChipDanger,
                          isAnyMutating && styles.disabled,
                          pressed && styles.pressed,
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel="Delete saved address">
                        {isMutatingThis ? (
                          <ActivityIndicator size="small" color={Palette.error} />
                        ) : (
                          <Text style={styles.actionChipDangerText}>Delete</Text>
                        )}
                      </Pressable>
                    </View>

                    {showWebConfirm ? (
                      <View style={styles.confirmRow}>
                        <Text style={styles.confirmText}>Delete this address?</Text>
                        <View style={styles.confirmActions}>
                          <Pressable
                            onPress={() => setConfirmDeleteId(null)}
                            style={styles.confirmCancelBtn}>
                            <Text style={styles.confirmCancelText}>Cancel</Text>
                          </Pressable>
                          <Pressable
                            onPress={() => void executeDelete(address)}
                            style={styles.confirmDeleteBtn}>
                            <Text style={styles.confirmDeleteText}>Confirm</Text>
                          </Pressable>
                        </View>
                      </View>
                    ) : null}
                  </View>
                );
              })
            )}
          </View>
        </ScrollView>
      )}

      <SavedAddressFormModal
        visible={modalVisible}
        editingAddress={editingAddress}
        initialDefaultChecked={!editingAddress && addresses.length === 0}
        onClose={() => {
          setModalVisible(false);
          setEditingAddress(null);
        }}
        onSubmit={handleSubmitModal}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Palette.warmIvory,
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    gap: Spacing.sm,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    flex: 1,
    fontFamily: FontFamilies.headingBold,
    fontSize: 21,
    color: Palette.charcoal,
    textAlign: 'center',
  },
  addHeaderButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Palette.forestGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerWrapper: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  scrollContent: {
    alignItems: 'center',
    padding: Spacing.lg,
    paddingBottom: Spacing.xl,
  },
  innerColumn: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: Spacing.md,
  },
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    borderRadius: Radius.md,
    borderWidth: 1,
    padding: Spacing.md,
  },
  feedbackSuccess: {
    backgroundColor: Palette.forestGreenSoft,
    borderColor: Palette.forestGreen,
  },
  feedbackError: {
    backgroundColor: '#FBEAEA',
    borderColor: Palette.error,
  },
  feedbackText: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
  },
  feedbackTextSuccess: {
    color: Palette.forestGreenDark,
  },
  feedbackTextError: {
    color: Palette.error,
  },
  stateCard: {
    width: '100%',
    maxWidth: MaxContentWidth,
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.sm,
    ...CardShadow,
  },
  stateTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 19,
    color: Palette.charcoal,
    textAlign: 'center',
  },
  stateText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    lineHeight: 20,
    color: Palette.textSecondary,
    textAlign: 'center',
  },
  primaryButton: {
    marginTop: Spacing.xs,
    backgroundColor: Palette.terracotta,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.xl,
    paddingVertical: 11,
  },
  primaryButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.surface,
  },
  addressCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.lg,
    gap: 4,
    ...CardShadow,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 4,
  },
  labelPill: {
    backgroundColor: Palette.surfaceMuted,
    borderRadius: Radius.pill,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  labelPillText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11.5,
    color: Palette.charcoal,
  },
  defaultPill: {
    backgroundColor: Palette.forestGreenSoft,
    borderRadius: Radius.pill,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  defaultPillText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11.5,
    color: Palette.forestGreen,
  },
  recipient: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15.5,
    color: Palette.charcoal,
  },
  phone: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    color: Palette.textSecondary,
  },
  street: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    lineHeight: 19,
    color: Palette.charcoal,
  },
  notes: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
    color: Palette.textMuted,
    marginTop: 2,
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: Spacing.xs,
    borderTopWidth: 1,
    borderTopColor: Palette.border,
    marginTop: Spacing.sm,
    paddingTop: Spacing.sm,
  },
  actionChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.warmIvory,
  },
  actionChipText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12,
    color: Palette.charcoal,
  },
  actionChipDanger: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: '#E8B8B8',
    backgroundColor: '#FDF6F6',
  },
  actionChipDangerText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12,
    color: Palette.error,
  },
  confirmRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    backgroundColor: '#FBEAEA',
    borderRadius: Radius.md,
    padding: Spacing.sm,
    marginTop: Spacing.xs,
  },
  confirmText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    color: Palette.error,
  },
  confirmActions: {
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
  disabled: {
    opacity: 0.5,
  },
  pressed: {
    opacity: 0.85,
  },
});
