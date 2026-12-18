import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { CheckoutDeliverySection } from '@/components/checkout/CheckoutDeliverySection';
import { CheckoutOrderSummary } from '@/components/checkout/CheckoutOrderSummary';
import {
  CheckoutPaymentSection,
  PAYMENT_PLACEHOLDER_OPTIONS,
  PaymentMethodPlaceholderId,
} from '@/components/checkout/CheckoutPaymentSection';
import { DeliveryAddressForm } from '@/components/checkout/DeliveryAddressForm';
import { EmptyCartState } from '@/components/cart/EmptyCartState';
import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';
import { FontFamilies, MaxContentWidth, Palette, Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';
import { useCart } from '@/context/CartContext';
import {
  DeliveryAddressField,
  DeliveryAddressValues,
  INITIAL_DELIVERY_ADDRESS,
  hasValidationErrors,
  validateDeliveryAddress,
} from '@/utils/checkoutValidation';

export default function CheckoutScreen() {
  const { items, totalQuantity, subtotalEtb } = useCart();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();

  const [values, setValues] = useState<DeliveryAddressValues>(() => ({
    ...INITIAL_DELIVERY_ADDRESS,
    fullName: user?.full_name ?? '',
    phoneNumber: user?.phone_number ?? '',
  }));
  const [touched, setTouched] = useState<Partial<Record<DeliveryAddressField, boolean>>>({});
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethodPlaceholderId>('chapa');

  const errors = useMemo(() => validateDeliveryAddress(values), [values]);
  const isFormValid = !hasValidationErrors(errors);

  const handleGoBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/cart');
    }
  };

  const handleChangeField = (field: DeliveryAddressField, nextValue: string) => {
    setValues((prev) => ({
      ...prev,
      [field]: nextValue,
    }));
  };

  const handleBlurField = (field: DeliveryAddressField) => {
    setTouched((prev) => ({
      ...prev,
      [field]: true,
    }));
  };

  const handleContinueToPayment = () => {
    setSubmitAttempted(true);
    setTouched({
      fullName: true,
      phoneNumber: true,
      region: true,
      city: true,
      streetAddress: true,
    });

    if (!isFormValid) {
      return;
    }

    const selectedOption = PAYMENT_PLACEHOLDER_OPTIONS.find(
      (opt) => opt.id === paymentMethod
    );

    router.push({
      pathname: '/payment',
      params: {
        recipient: values.fullName.trim(),
        city: values.city.trim(),
        region: values.region.trim(),
        method: selectedOption?.title ?? 'Chapa Payment (Planned)',
      },
    });
  };

  const bottomPadding = Math.max(insets.bottom, Platform.OS === 'android' ? 14 : 12);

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

        <Text style={styles.headerTitle}>Checkout</Text>

        <View style={styles.countBadge}>
          <Text style={styles.countText}>
            {totalQuantity} {totalQuantity === 1 ? 'item' : 'items'}
          </Text>
        </View>
      </View>
      <TibebAccentStrip />

      {items.length === 0 ? (
        <EmptyCartState onPressExplore={() => router.replace('/explore')} />
      ) : (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            style={styles.flex}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            <View style={styles.innerColumn}>
              <DeliveryAddressForm
                values={values}
                errors={errors}
                touched={touched}
                onChangeField={handleChangeField}
                onBlurField={handleBlurField}
              />

              <CheckoutOrderSummary
                items={items}
                totalQuantity={totalQuantity}
                subtotalEtb={subtotalEtb}
              />

              <CheckoutDeliverySection />

              <CheckoutPaymentSection
                selectedMethod={paymentMethod}
                onSelectMethod={setPaymentMethod}
              />
            </View>
          </ScrollView>

          <View style={[styles.bottomBarWrapper, { paddingBottom: bottomPadding }]}>
            <View style={styles.bottomBarInner}>
              {submitAttempted && !isFormValid ? (
                <View style={styles.validationBanner}>
                  <Ionicons
                    name="alert-circle-outline"
                    size={17}
                    color={Palette.error}
                  />
                  <Text style={styles.validationBannerText}>
                    Please complete all required delivery details above before continuing.
                  </Text>
                </View>
              ) : null}

              <Pressable
                onPress={handleContinueToPayment}
                style={({ pressed }) => [styles.continueButton, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Continue to Payment">
                <Text style={styles.continueText}>Continue to Payment</Text>
                <Ionicons name="arrow-forward" size={18} color={Palette.surface} />
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      )}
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
  countBadge: {
    minWidth: 64,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
    backgroundColor: Palette.forestGreenSoft,
    alignItems: 'center',
  },
  countText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11.5,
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
  bottomBarWrapper: {
    backgroundColor: Palette.surface,
    borderTopWidth: 1,
    borderTopColor: Palette.border,
    paddingTop: Spacing.md,
    paddingHorizontal: Spacing.lg,
    alignItems: 'center',
  },
  bottomBarInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: Spacing.sm,
  },
  validationBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: '#FBEAEA',
    borderWidth: 1,
    borderColor: Palette.error,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  validationBannerText: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    color: Palette.error,
  },
  continueButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    backgroundColor: Palette.terracotta,
    borderRadius: Radius.pill,
    minHeight: 50,
    width: '100%',
    paddingHorizontal: Spacing.xl,
  },
  continueText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15.5,
    color: Palette.surface,
  },
  pressed: {
    opacity: 0.85,
  },
});
