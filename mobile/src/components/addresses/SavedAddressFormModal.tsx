import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FontFamilies, MaxContentWidth, Palette, Radius, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';
import { AddressRecord, CreateAddressInput } from '@/types/address';
import {
  DeliveryAddressField,
  DeliveryAddressValues,
  INITIAL_DELIVERY_ADDRESS,
  hasValidationErrors,
  validateDeliveryAddress,
} from '@/utils/checkoutValidation';

export interface SavedAddressSubmitPayload extends CreateAddressInput {
  label: string | null;
  delivery_instructions: string | null;
  is_default: boolean;
}

interface SavedAddressFormModalProps {
  visible: boolean;
  editingAddress: AddressRecord | null;
  initialDefaultChecked?: boolean;
  onClose: () => void;
  onSubmit: (payload: SavedAddressSubmitPayload) => Promise<string | null>;
}

const MAX_LABEL_LENGTH = 60;

export function SavedAddressFormModal({
  visible,
  editingAddress,
  initialDefaultChecked = false,
  onClose,
  onSubmit,
}: SavedAddressFormModalProps) {
  const colors = useThemeColors();
  const [label, setLabel] = useState('');
  const [values, setValues] = useState<DeliveryAddressValues>(INITIAL_DELIVERY_ADDRESS);
  const [isDefault, setIsDefault] = useState(false);
  const [touched, setTouched] = useState<
    Partial<Record<DeliveryAddressField | 'label', boolean>>
  >({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (!visible) {
      return;
    }
    submittingRef.current = false;
    setSubmitting(false);
    setSubmitError(null);
    setTouched({});
    if (editingAddress) {
      setLabel(editingAddress.label ?? '');
      setValues({
        fullName: editingAddress.recipient_name,
        phoneNumber: editingAddress.phone_number,
        region: editingAddress.region,
        city: editingAddress.city,
        streetAddress: editingAddress.street_address,
        deliveryInstructions: editingAddress.delivery_instructions ?? '',
      });
      setIsDefault(editingAddress.is_default);
    } else {
      setLabel('');
      setValues(INITIAL_DELIVERY_ADDRESS);
      setIsDefault(initialDefaultChecked);
    }
  }, [editingAddress, initialDefaultChecked, visible]);

  const errors = useMemo(() => validateDeliveryAddress(values), [values]);
  const labelError = useMemo(() => {
    const trimmed = label.trim();
    if (trimmed.length > MAX_LABEL_LENGTH) {
      return `Label cannot exceed ${MAX_LABEL_LENGTH} characters.`;
    }
    return undefined;
  }, [label]);

  const handleFieldChange = (field: DeliveryAddressField, text: string) => {
    setValues((prev) => ({ ...prev, [field]: text }));
  };

  const handleBlur = (field: DeliveryAddressField | 'label') => {
    setTouched((prev) => ({ ...prev, [field]: true }));
  };

  const handleSave = async () => {
    if (submittingRef.current || submitting) {
      return;
    }

    setTouched({
      label: true,
      fullName: true,
      phoneNumber: true,
      region: true,
      city: true,
      streetAddress: true,
      deliveryInstructions: true,
    });
    setSubmitError(null);

    if (labelError || hasValidationErrors(errors)) {
      return;
    }

    const trimmedLabel = label.trim();
    const trimmedInstructions = values.deliveryInstructions.trim();

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const errorMessage = await onSubmit({
        label: trimmedLabel.length > 0 ? trimmedLabel : null,
        recipient_name: values.fullName.trim(),
        phone_number: values.phoneNumber.trim(),
        region: values.region.trim(),
        city: values.city.trim(),
        street_address: values.streetAddress.trim(),
        delivery_instructions:
          trimmedInstructions.length > 0 ? trimmedInstructions : null,
        is_default: isDefault,
      });
      if (errorMessage) {
        setSubmitError(errorMessage);
      }
    } finally {
      submittingRef.current = false;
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
      <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
        <View style={[styles.header, { backgroundColor: colors.backgroundElement, borderBottomColor: colors.border }]}>
          <Pressable
            onPress={() => {
              if (!submitting) onClose();
            }}
            disabled={submitting}
            style={({ pressed }) => [styles.iconButton, { backgroundColor: colors.backgroundSelected, borderColor: colors.border }, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Close address form">
            <Ionicons name="close" size={21} color={colors.text} />
          </Pressable>

          <Text style={[styles.headerTitle, { color: colors.text }]}>
            {editingAddress ? 'Edit Saved Address' : 'New Saved Address'}
          </Text>

          <View style={styles.headerSpacer} />
        </View>

        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            style={styles.flex}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            <View style={styles.innerColumn}>
              {submitError ? (
                <View style={[styles.errorBanner, { backgroundColor: colors.backgroundSelected, borderColor: colors.accent }]}>
                  <Ionicons name="alert-circle-outline" size={18} color={colors.accent} />
                  <Text style={[styles.errorBannerText, { color: colors.textSecondary }]}>{submitError}</Text>
                </View>
              ) : null}

              <View style={[styles.card, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
                <ModalInputField
                  label="Address Label"
                  value={label}
                  placeholder="e.g. Home, Office, Family"
                  error={labelError}
                  showError={Boolean(touched.label)}
                  onChangeText={setLabel}
                  onBlur={() => handleBlur('label')}
                  autoCapitalize="words"
                />

                <ModalInputField
                  label="Recipient Full Name"
                  required
                  value={values.fullName}
                  placeholder="e.g. Abebe Bikila"
                  error={errors.fullName}
                  showError={Boolean(touched.fullName)}
                  onChangeText={(text) => handleFieldChange('fullName', text)}
                  onBlur={() => handleBlur('fullName')}
                  autoCapitalize="words"
                />

                <ModalInputField
                  label="Phone Number"
                  required
                  value={values.phoneNumber}
                  placeholder="e.g. +251911223344 or 0911223344"
                  error={errors.phoneNumber}
                  showError={Boolean(touched.phoneNumber)}
                  onChangeText={(text) => handleFieldChange('phoneNumber', text)}
                  onBlur={() => handleBlur('phoneNumber')}
                  keyboardType="phone-pad"
                  autoCapitalize="none"
                />

                <View style={styles.twoColRow}>
                  <View style={styles.halfCol}>
                    <ModalInputField
                      label="Region"
                      required
                      value={values.region}
                      placeholder="e.g. Addis Ababa"
                      error={errors.region}
                      showError={Boolean(touched.region)}
                      onChangeText={(text) => handleFieldChange('region', text)}
                      onBlur={() => handleBlur('region')}
                      autoCapitalize="words"
                    />
                  </View>

                  <View style={styles.halfCol}>
                    <ModalInputField
                      label="City"
                      required
                      value={values.city}
                      placeholder="e.g. Bole"
                      error={errors.city}
                      showError={Boolean(touched.city)}
                      onChangeText={(text) => handleFieldChange('city', text)}
                      onBlur={() => handleBlur('city')}
                      autoCapitalize="words"
                    />
                  </View>
                </View>

                <ModalInputField
                  label="Detailed Delivery Address"
                  required
                  value={values.streetAddress}
                  placeholder="Sub-city, woreda, street, building, or nearby landmark"
                  error={errors.streetAddress}
                  showError={Boolean(touched.streetAddress)}
                  onChangeText={(text) => handleFieldChange('streetAddress', text)}
                  onBlur={() => handleBlur('streetAddress')}
                  multiline
                />

                <ModalInputField
                  label="Delivery Instructions"
                  value={values.deliveryInstructions}
                  placeholder="Gate code, call upon arrival, or drop-off note"
                  error={errors.deliveryInstructions}
                  showError={Boolean(touched.deliveryInstructions)}
                  onChangeText={(text) => handleFieldChange('deliveryInstructions', text)}
                  onBlur={() => handleBlur('deliveryInstructions')}
                  multiline
                />

                <View style={styles.switchRow}>
                  <View style={styles.switchCopy}>
                    <Text style={[styles.switchLabel, { color: colors.text }]}>Set as default address</Text>
                    <Text style={[styles.switchHint, { color: colors.textSecondary }]}>
                      Selected automatically when you start checkout.
                    </Text>
                  </View>
                  <Switch
                    value={isDefault}
                    onValueChange={setIsDefault}
                    trackColor={{ false: colors.border, true: colors.secondaryAccent }}
                    thumbColor={colors.background}
                    disabled={submitting}
                    accessibilityLabel="Set as default delivery address"
                  />
                </View>
              </View>
            </View>
          </ScrollView>

          <View style={[styles.footer, { backgroundColor: colors.backgroundElement, borderTopColor: colors.border }]}>
            <View style={styles.footerInner}>
              <Pressable
                onPress={handleSave}
                disabled={submitting}
                style={({ pressed }) => [
                  styles.saveButton,
                  { backgroundColor: colors.accent },
                  submitting && styles.disabled,
                  pressed && !submitting && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel={
                  editingAddress ? 'Save address changes' : 'Save new address'
                }>
                {submitting ? (
                  <ActivityIndicator size="small" color={colors.background} />
                ) : (
                  <Text style={[styles.saveButtonText, { color: colors.background }]}>
                    {editingAddress ? 'Save Changes' : 'Save Address'}
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

interface ModalInputFieldProps {
  label: string;
  required?: boolean;
  value: string;
  placeholder: string;
  error?: string;
  showError: boolean;
  onChangeText: (text: string) => void;
  onBlur: () => void;
  keyboardType?: 'default' | 'phone-pad';
  multiline?: boolean;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
}

function ModalInputField({
  label,
  required = false,
  value,
  placeholder,
  error,
  showError,
  onChangeText,
  onBlur,
  keyboardType = 'default',
  multiline = false,
  autoCapitalize = 'sentences',
}: ModalInputFieldProps) {
  const colors = useThemeColors();
  const hasError = Boolean(showError && error);

  return (
    <View style={styles.fieldGroup}>
      <View style={styles.labelRow}>
        <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
        {required ? (
          <Text style={[styles.requiredMark, { color: colors.accent }]}>*</Text>
        ) : (
          <Text style={[styles.optionalTag, { color: colors.textSecondary }]}>Optional</Text>
        )}
      </View>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        onBlur={onBlur}
        placeholder={placeholder}
        placeholderTextColor={colors.textSecondary}
        keyboardType={keyboardType}
        multiline={multiline}
        numberOfLines={multiline ? 3 : 1}
        autoCapitalize={autoCapitalize}
        textAlignVertical={multiline ? 'top' : 'center'}
        style={[
          styles.input,
          { backgroundColor: colors.backgroundSelected, borderColor: colors.border, color: colors.text },
          multiline && styles.multilineInput,
          hasError && [styles.inputError, { borderColor: colors.accent, backgroundColor: colors.backgroundSelected }],
        ]}
        accessibilityLabel={label}
      />
      {hasError ? <Text style={[styles.fieldError, { color: colors.accent }]}>{error}</Text> : null}
    </View>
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
    borderBottomWidth: 1,
    borderBottomColor: Palette.border,
    backgroundColor: Palette.surface,
  },
  iconButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.warmIvory,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    flex: 1,
    fontFamily: FontFamilies.headingBold,
    fontSize: 19,
    color: Palette.charcoal,
    textAlign: 'center',
  },
  headerSpacer: {
    width: 38,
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
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: '#FBEAEA',
    borderWidth: 1,
    borderColor: Palette.error,
    borderRadius: Radius.md,
    padding: Spacing.md,
  },
  errorBannerText: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    color: Palette.error,
  },
  card: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  fieldGroup: {
    gap: 5,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  label: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13,
    color: Palette.charcoal,
  },
  requiredMark: {
    fontFamily: FontFamilies.bodyBold,
    fontSize: 13,
    color: Palette.terracotta,
  },
  optionalTag: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 11.5,
    color: Palette.textMuted,
  },
  input: {
    backgroundColor: Palette.warmIvory,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    minHeight: 44,
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    color: Palette.charcoal,
  },
  multilineInput: {
    minHeight: 74,
    paddingTop: 10,
  },
  inputError: {
    borderColor: Palette.error,
    backgroundColor: '#FDF6F6',
  },
  fieldError: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
    color: Palette.error,
  },
  twoColRow: {
    flexDirection: 'row',
    gap: Spacing.md,
  },
  halfCol: {
    flex: 1,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
    paddingTop: Spacing.xs,
    borderTopWidth: 1,
    borderTopColor: Palette.border,
  },
  switchCopy: {
    flex: 1,
    gap: 2,
  },
  switchLabel: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.charcoal,
  },
  switchHint: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    color: Palette.textSecondary,
  },
  footer: {
    backgroundColor: Palette.surface,
    borderTopWidth: 1,
    borderTopColor: Palette.border,
    padding: Spacing.lg,
    alignItems: 'center',
  },
  footerInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  saveButton: {
    backgroundColor: Palette.terracotta,
    borderRadius: Radius.pill,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.xl,
  },
  saveButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15,
    color: Palette.surface,
  },
  disabled: {
    opacity: 0.6,
  },
  pressed: {
    opacity: 0.85,
  },
});
