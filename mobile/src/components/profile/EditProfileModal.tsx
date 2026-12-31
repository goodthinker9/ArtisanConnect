import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FontFamilies, MaxContentWidth, Palette, Radius, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';
import { isValidProfilePhone } from '@/services/usersApi';
import { AppUser } from '@/types/auth';

const MIN_FULL_NAME_LENGTH = 2;
const MAX_FULL_NAME_LENGTH = 120;

export interface EditProfileValues {
  full_name: string;
  phone_number: string | null;
}

interface EditProfileModalProps {
  visible: boolean;
  user: AppUser;
  onClose: () => void;
  onSubmit: (values: EditProfileValues) => Promise<string | null>;
}

function humanizeStatus(value: string): string {
  return value
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function EditProfileModal({
  visible,
  user,
  onClose,
  onSubmit,
}: EditProfileModalProps) {
  const colors = useThemeColors();
  const errorColor = (colors as { error?: string }).error ?? Palette.error;

  const [fullName, setFullName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setFullName(user.full_name ?? '');
    setPhoneNumber(user.phone_number ?? '');
    setValidationError(null);
    setSubmitError(null);
    setSubmitting(false);
  }, [user.full_name, user.id, user.phone_number, visible]);

  const handleSave = async () => {
    if (submitting) return;
    setValidationError(null);
    setSubmitError(null);

    const trimmedName = fullName.trim();
    if (trimmedName.length < MIN_FULL_NAME_LENGTH) {
      setValidationError(
        `Full name must be at least ${MIN_FULL_NAME_LENGTH} characters.`
      );
      return;
    }
    if (trimmedName.length > MAX_FULL_NAME_LENGTH) {
      setValidationError(
        `Full name cannot exceed ${MAX_FULL_NAME_LENGTH} characters.`
      );
      return;
    }

    const trimmedPhone = phoneNumber.trim();
    if (trimmedPhone.length > 0 && !isValidProfilePhone(trimmedPhone)) {
      setValidationError(
        'Phone number must contain 9–20 digits or valid phone characters.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const errorMessage = await onSubmit({
        full_name: trimmedName,
        phone_number: trimmedPhone.length === 0 ? null : trimmedPhone,
      });
      if (errorMessage) {
        setSubmitError(errorMessage);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={() => {
        if (!submitting) onClose();
      }}>
      <SafeAreaView
        testID="edit-profile-modal"
        style={[styles.safeArea, { backgroundColor: colors.background }]}
        edges={['top', 'bottom']}>
        <View style={[styles.header, { borderBottomColor: colors.border }]}>
          <Text style={[styles.headerTitle, { color: colors.text }]}>
            Edit Profile
          </Text>
          <Pressable
            onPress={onClose}
            disabled={submitting}
            style={({ pressed }) => [
              styles.closeButton,
              {
                backgroundColor: colors.backgroundElement,
                borderColor: colors.border,
              },
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Close edit profile">
            <Ionicons name="close" size={20} color={colors.text} />
          </Pressable>
        </View>

        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled">
            <View style={styles.innerColumn}>
              <View style={styles.fieldGroup}>
                <View style={styles.labelRow}>
                  <Text style={[styles.label, { color: colors.text }]}>
                    Full Name *
                  </Text>
                  <Text style={[styles.counter, { color: colors.textSecondary }]}>
                    {fullName.trim().length}/{MAX_FULL_NAME_LENGTH}
                  </Text>
                </View>
                <TextInput
                  testID="edit-profile-name-input"
                  value={fullName}
                  onChangeText={(text) => {
                    setFullName(text);
                    if (validationError) setValidationError(null);
                  }}
                  placeholder="Enter your full name"
                  placeholderTextColor={colors.textSecondary}
                  maxLength={MAX_FULL_NAME_LENGTH + 1}
                  autoCapitalize="words"
                  editable={!submitting}
                  style={[
                    styles.input,
                    {
                      backgroundColor: colors.backgroundElement,
                      borderColor: colors.border,
                      color: colors.text,
                    },
                  ]}
                  accessibilityLabel="Full name"
                />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: colors.text }]}>
                  Phone Number (optional)
                </Text>
                <TextInput
                  testID="edit-profile-phone-input"
                  value={phoneNumber}
                  onChangeText={(text) => {
                    setPhoneNumber(text);
                    if (validationError) setValidationError(null);
                  }}
                  placeholder="+251 911 234 567"
                  placeholderTextColor={colors.textSecondary}
                  keyboardType="phone-pad"
                  maxLength={25}
                  editable={!submitting}
                  style={[
                    styles.input,
                    {
                      backgroundColor: colors.backgroundElement,
                      borderColor: colors.border,
                      color: colors.text,
                    },
                  ]}
                  accessibilityLabel="Phone number"
                />
                <Text style={[styles.helperText, { color: colors.textSecondary }]}>
                  Leave blank to remove your phone number.
                </Text>
              </View>

              <View
                style={[
                  styles.readOnlyCard,
                  {
                    backgroundColor: colors.backgroundElement,
                    borderColor: colors.border,
                  },
                ]}>
                <Text style={[styles.readOnlyTitle, { color: colors.textSecondary }]}>
                  Account Details (Read-only)
                </Text>
                <ReadOnlyRow label="Email" value={user.email} />
                <ReadOnlyRow label="Role" value={humanizeStatus(user.role)} />
                <ReadOnlyRow
                  label="Status"
                  value={humanizeStatus(user.account_status)}
                />
              </View>

              {validationError ? (
                <View
                  testID="edit-profile-validation-error"
                  style={[
                    styles.errorBanner,
                    {
                      backgroundColor: colors.backgroundSelected,
                      borderColor: errorColor,
                    },
                  ]}>
                  <Ionicons
                    name="alert-circle-outline"
                    size={18}
                    color={errorColor}
                  />
                  <Text style={[styles.errorText, { color: errorColor }]}>
                    {validationError}
                  </Text>
                </View>
              ) : null}

              {submitError ? (
                <View
                  testID="edit-profile-submit-error"
                  style={[
                    styles.errorBanner,
                    {
                      backgroundColor: colors.backgroundSelected,
                      borderColor: errorColor,
                    },
                  ]}>
                  <Ionicons
                    name="alert-circle-outline"
                    size={18}
                    color={errorColor}
                  />
                  <Text style={[styles.errorText, { color: errorColor }]}>
                    {submitError}
                  </Text>
                </View>
              ) : null}

              <View style={styles.actions}>
                <Pressable
                  testID="edit-profile-save-button"
                  onPress={() => void handleSave()}
                  disabled={submitting}
                  style={({ pressed }) => [
                    styles.submitButton,
                    { backgroundColor: colors.accent },
                    submitting && styles.disabled,
                    pressed && !submitting && styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Save profile changes"
                  accessibilityState={{ disabled: submitting, busy: submitting }}>
                  {submitting ? (
                    <ActivityIndicator size="small" color={Palette.surface} />
                  ) : (
                    <Text style={styles.submitButtonText}>Save Changes</Text>
                  )}
                </Pressable>

                <Pressable
                  testID="edit-profile-cancel-button"
                  onPress={onClose}
                  disabled={submitting}
                  style={({ pressed }) => [
                    styles.cancelButton,
                    {
                      backgroundColor: colors.backgroundElement,
                      borderColor: colors.border,
                    },
                    pressed && styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel editing profile">
                  <Text style={[styles.cancelButtonText, { color: colors.text }]}>
                    Cancel
                  </Text>
                </Pressable>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

function ReadOnlyRow({ label, value }: { label: string; value: string }) {
  const colors = useThemeColors();
  return (
    <View style={styles.readOnlyRow}>
      <Text style={[styles.readOnlyLabel, { color: colors.textSecondary }]}>
        {label}
      </Text>
      <Text
        style={[styles.readOnlyValue, { color: colors.text }]}
        numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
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
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 20,
  },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    alignItems: 'center',
    padding: Spacing.lg,
  },
  innerColumn: {
    width: '100%',
    maxWidth: Math.min(MaxContentWidth, 520),
    gap: Spacing.md,
  },
  fieldGroup: {
    gap: 6,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  label: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
  },
  counter: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
  },
  input: {
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 11,
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
  },
  helperText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
  },
  readOnlyCard: {
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: Spacing.md,
    gap: 8,
  },
  readOnlyTitle: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12,
  },
  readOnlyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  readOnlyLabel: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
  },
  readOnlyValue: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    textAlign: 'right',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: Spacing.md,
  },
  errorText: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    lineHeight: 18,
  },
  actions: {
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  submitButton: {
    minHeight: 48,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.xl,
  },
  submitButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15,
    color: Palette.surface,
  },
  cancelButton: {
    minHeight: 44,
    borderRadius: Radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.xl,
  },
  cancelButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
  },
  pressed: {
    opacity: 0.8,
  },
  disabled: {
    opacity: 0.55,
  },
});
