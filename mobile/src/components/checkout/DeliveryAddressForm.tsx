import React from 'react';
import { KeyboardTypeOptions, StyleSheet, Text, TextInput, View } from 'react-native';

import { CardShadow, FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';
import {
  DeliveryAddressErrors,
  DeliveryAddressField,
  DeliveryAddressValues,
} from '@/utils/checkoutValidation';

interface DeliveryAddressFormProps {
  values: DeliveryAddressValues;
  errors: DeliveryAddressErrors;
  touched: Partial<Record<DeliveryAddressField, boolean>>;
  onChangeField: (field: DeliveryAddressField, value: string) => void;
  onBlurField: (field: DeliveryAddressField) => void;
}

interface FormFieldProps {
  label: string;
  required?: boolean;
  value: string;
  placeholder: string;
  error?: string;
  showError: boolean;
  onChangeText: (text: string) => void;
  onBlur: () => void;
  keyboardType?: KeyboardTypeOptions;
  multiline?: boolean;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
}

function FormField({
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
}: FormFieldProps) {
  const colors = useThemeColors();
  const hasVisibleError = Boolean(showError && error);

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
          hasVisibleError && [styles.inputError, { borderColor: colors.accent, backgroundColor: colors.backgroundSelected }],
        ]}
        accessibilityLabel={label}
      />

      {hasVisibleError ? <Text style={[styles.errorText, { color: colors.accent }]}>{error}</Text> : null}
    </View>
  );
}

export function DeliveryAddressForm({
  values,
  errors,
  touched,
  onChangeField,
  onBlurField,
}: DeliveryAddressFormProps) {
  const colors = useThemeColors();
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: colors.text }]}>Delivery Address</Text>

      <View style={[styles.card, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
        <FormField
          label="Recipient Full Name"
          required
          value={values.fullName}
          placeholder="e.g. Abebe Bikila"
          error={errors.fullName}
          showError={Boolean(touched.fullName)}
          onChangeText={(text) => onChangeField('fullName', text)}
          onBlur={() => onBlurField('fullName')}
          autoCapitalize="words"
        />

        <FormField
          label="Phone Number"
          required
          value={values.phoneNumber}
          placeholder="e.g. 0912345678 or +251 91 234 5678"
          error={errors.phoneNumber}
          showError={Boolean(touched.phoneNumber)}
          onChangeText={(text) => onChangeField('phoneNumber', text)}
          onBlur={() => onBlurField('phoneNumber')}
          keyboardType="phone-pad"
          autoCapitalize="none"
        />

        <View style={styles.twoColRow}>
          <View style={styles.halfCol}>
            <FormField
              label="Region"
              required
              value={values.region}
              placeholder="e.g. Addis Ababa"
              error={errors.region}
              showError={Boolean(touched.region)}
              onChangeText={(text) => onChangeField('region', text)}
              onBlur={() => onBlurField('region')}
              autoCapitalize="words"
            />
          </View>

          <View style={styles.halfCol}>
            <FormField
              label="City"
              required
              value={values.city}
              placeholder="e.g. Bole"
              error={errors.city}
              showError={Boolean(touched.city)}
              onChangeText={(text) => onChangeField('city', text)}
              onBlur={() => onBlurField('city')}
              autoCapitalize="words"
            />
          </View>
        </View>

        <FormField
          label="Detailed Delivery Address"
          required
          value={values.streetAddress}
          placeholder="Sub-city, woreda, street, building, or nearby landmark"
          error={errors.streetAddress}
          showError={Boolean(touched.streetAddress)}
          onChangeText={(text) => onChangeField('streetAddress', text)}
          onBlur={() => onBlurField('streetAddress')}
          multiline
        />

        <FormField
          label="Delivery Instructions"
          value={values.deliveryInstructions}
          placeholder="Gate code, call upon arrival, or preferred drop-off note"
          error={errors.deliveryInstructions}
          showError={Boolean(touched.deliveryInstructions)}
          onChangeText={(text) => onChangeField('deliveryInstructions', text)}
          onBlur={() => onBlurField('deliveryInstructions')}
          multiline
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.sm,
  },
  sectionTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 18,
    color: Palette.charcoal,
  },
  card: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.lg,
    gap: Spacing.md,
    ...CardShadow,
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
    minHeight: 76,
    paddingTop: 10,
  },
  inputError: {
    borderColor: Palette.error,
    backgroundColor: '#FDF6F6',
  },
  errorText: {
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
});
