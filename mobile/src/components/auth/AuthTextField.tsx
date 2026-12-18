import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  View,
} from 'react-native';

import { FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';

interface AuthTextFieldProps extends Omit<TextInputProps, 'style'> {
  label: string;
  error?: string;
  helperText?: string;
  secure?: boolean;
}

export function AuthTextField({
  label,
  error,
  helperText,
  secure = false,
  ...inputProps
}: AuthTextFieldProps) {
  const [hidden, setHidden] = useState(true);
  const hasError = Boolean(error);

  return (
    <View style={styles.group}>
      <Text style={styles.label}>{label}</Text>

      <View style={[styles.inputRow, hasError && styles.inputError]}>
        <TextInput
          {...inputProps}
          style={styles.input}
          placeholderTextColor={Palette.textMuted}
          secureTextEntry={secure ? hidden : inputProps.secureTextEntry}
          accessibilityLabel={label}
        />

        {secure ? (
          <Pressable
            onPress={() => setHidden((prev) => !prev)}
            style={({ pressed }) => [styles.toggle, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={hidden ? 'Show password' : 'Hide password'}>
            <Ionicons
              name={hidden ? 'eye-outline' : 'eye-off-outline'}
              size={19}
              color={Palette.textSecondary}
            />
          </Pressable>
        ) : null}
      </View>

      {hasError ? (
        <Text style={styles.errorText}>{error}</Text>
      ) : helperText ? (
        <Text style={styles.helperText}>{helperText}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  group: {
    gap: 5,
  },
  label: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13,
    color: Palette.charcoal,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Palette.warmIvory,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.md,
    minHeight: 46,
    paddingRight: Spacing.sm,
  },
  input: {
    flex: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14.5,
    color: Palette.charcoal,
    minHeight: 44,
  },
  inputError: {
    borderColor: Palette.error,
    backgroundColor: '#FDF6F6',
  },
  toggle: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
  },
  pressed: {
    opacity: 0.7,
  },
  errorText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
    color: Palette.error,
  },
  helperText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    color: Palette.textSecondary,
  },
});
