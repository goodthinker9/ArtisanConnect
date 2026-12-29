import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  SavedAddressFormModal,
  SavedAddressSubmitPayload,
} from '@/components/addresses/SavedAddressFormModal';
import { EmptyCartState } from '@/components/cart/EmptyCartState';
import { CheckoutDeliverySection } from '@/components/checkout/CheckoutDeliverySection';
import { CheckoutOrderSummary } from '@/components/checkout/CheckoutOrderSummary';
import {
  CheckoutPaymentSection,
  PaymentMethodPlaceholderId,
} from '@/components/checkout/CheckoutPaymentSection';
import { DeliveryAddressForm } from '@/components/checkout/DeliveryAddressForm';
import { SavedAddressSelector } from '@/components/checkout/SavedAddressSelector';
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
import { useCart } from '@/context/CartContext';
import { useThemeColors } from '@/context/ThemeContext';
import { formatEtbPrice } from '@/data/homeData';
import { ApiError, ApiNetworkError } from '@/lib/api';
import {
  createAddress,
  deleteAddress,
  formatAddressError,
  listAddresses,
  updateAddress,
} from '@/services/addressesApi';
import { createCustomerOrder, formatOrderError } from '@/services/ordersApi';
import { AddressRecord } from '@/types/address';
import { CreateCustomerOrderInput, CustomerOrderDetailResult } from '@/types/order';
import {
  DeliveryAddressField,
  DeliveryAddressValues,
  INITIAL_DELIVERY_ADDRESS,
  hasValidationErrors,
  toInlineDeliveryAddressInput,
  validateDeliveryAddress,
} from '@/utils/checkoutValidation';
import { generateCheckoutIdempotencyKey } from '@/utils/idempotency';

type AddressMode = 'saved' | 'inline';

const CART_CONFLICT_CODES = new Set([
  'CART_EMPTY',
  'INSUFFICIENT_STOCK',
  'ITEM_UNAVAILABLE',
  'ARTISAN_NOT_ACCEPTING_ORDERS',
]);

export default function CheckoutScreen() {
  const {
    cart,
    items,
    totalQuantity,
    availableItemCount,
    unavailableItemCount,
    hasUnavailableItems,
    subtotalEtb,
    loading,
    error,
    refreshCart,
  } = useCart();
  const { isAuthenticated, user, accessToken } = useAuth();
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();

  const isCustomer =
    isAuthenticated && user?.role === 'customer' && user?.account_status === 'active';
  const activeCustomerId = isCustomer && user && accessToken ? user.id : null;

  const [addressMode, setAddressMode] = useState<AddressMode>('saved');
  const [savedAddresses, setSavedAddresses] = useState<AddressRecord[]>([]);
  const [addressesLoading, setAddressesLoading] = useState(false);
  const [addressesError, setAddressesError] = useState<string | null>(null);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [mutatingAddressId, setMutatingAddressId] = useState<string | null>(null);
  const [addressModalVisible, setAddressModalVisible] = useState(false);
  const [editingAddress, setEditingAddress] = useState<AddressRecord | null>(null);

  const [values, setValues] = useState<DeliveryAddressValues>(INITIAL_DELIVERY_ADDRESS);
  const [touched, setTouched] = useState<Partial<Record<DeliveryAddressField, boolean>>>({});
  const [saveInlineAddress, setSaveInlineAddress] = useState(false);
  const [inlineAddressLabel, setInlineAddressLabel] = useState('');
  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethodPlaceholderId>('chapa');

  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [ambiguousRetryPending, setAmbiguousRetryPending] = useState(false);
  const [idempotencyConflict, setIdempotencyConflict] = useState(false);
  const [placedOrder, setPlacedOrder] = useState<CustomerOrderDetailResult | null>(null);
  const [postOrderCartWarning, setPostOrderCartWarning] = useState<string | null>(null);
  const [refreshingPostOrderCart, setRefreshingPostOrderCart] = useState(false);

  const mountedRef = useRef(true);
  const customerEpochRef = useRef(0);
  const ownerCustomerIdRef = useRef<string | null>(activeCustomerId);
  const accessTokenRef = useRef<string | null>(accessToken);
  const initialUserNameRef = useRef(user?.full_name ?? '');
  const initialUserPhoneRef = useRef(user?.phone_number ?? '');
  const cartErrorRef = useRef<string | null>(error);
  const addressAbortRef = useRef<AbortController | null>(null);
  const orderAbortRef = useRef<AbortController | null>(null);
  const submittingRef = useRef(false);
  const addressMutatingRef = useRef(false);
  const modeManuallyChosenRef = useRef(false);
  const hasLoadedAddressesRef = useRef(false);
  const idempotencyRef = useRef<{ fingerprint: string; key: string } | null>(null);

  accessTokenRef.current = accessToken;
  initialUserNameRef.current = user?.full_name ?? '';
  initialUserPhoneRef.current = user?.phone_number ?? '';
  cartErrorRef.current = error;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      addressAbortRef.current?.abort();
      orderAbortRef.current?.abort();
    };
  }, []);

  const loadSavedAddresses = useCallback(
    async (
      expectedCustomerId: string,
      options?: { silent?: boolean; preferredAddressId?: string | null }
    ) => {
      const token = accessTokenRef.current;
      if (!token || ownerCustomerIdRef.current !== expectedCustomerId) return;

      addressAbortRef.current?.abort();
      const controller = new AbortController();
      addressAbortRef.current = controller;
      const capturedEpoch = customerEpochRef.current;

      if (mountedRef.current && !options?.silent) {
        setAddressesLoading(true);
        setAddressesError(null);
      }

      try {
        const list = await listAddresses(token, controller.signal);
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          customerEpochRef.current !== capturedEpoch ||
          ownerCustomerIdRef.current !== expectedCustomerId
        ) {
          return;
        }

        hasLoadedAddressesRef.current = true;
        setSavedAddresses(list);
        setAddressesError(null);

        setSelectedAddressId((prevSelected) => {
          if (
            options?.preferredAddressId &&
            list.some((addr) => addr.id === options.preferredAddressId)
          ) {
            return options.preferredAddressId;
          }
          if (prevSelected && list.some((addr) => addr.id === prevSelected)) {
            return prevSelected;
          }
          const defaultAddr = list.find((addr) => addr.is_default) ?? list[0] ?? null;
          return defaultAddr?.id ?? null;
        });

        if (!modeManuallyChosenRef.current) {
          setAddressMode(list.length > 0 ? 'saved' : 'inline');
        }
      } catch (err) {
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          customerEpochRef.current !== capturedEpoch ||
          ownerCustomerIdRef.current !== expectedCustomerId
        ) {
          return;
        }
        setAddressesError(formatAddressError(err));
      } finally {
        if (addressAbortRef.current === controller) {
          addressAbortRef.current = null;
        }
        if (
          mountedRef.current &&
          customerEpochRef.current === capturedEpoch &&
          ownerCustomerIdRef.current === expectedCustomerId
        ) {
          setAddressesLoading(false);
        }
      }
    },
    []
  );

  // Reset all checkout, address, and idempotency state cleanly whenever customer changes or signs out.
  useEffect(() => {
    ownerCustomerIdRef.current = activeCustomerId;
    customerEpochRef.current += 1;
    addressAbortRef.current?.abort();
    orderAbortRef.current?.abort();
    submittingRef.current = false;
    addressMutatingRef.current = false;
    modeManuallyChosenRef.current = false;
    hasLoadedAddressesRef.current = false;
    idempotencyRef.current = null;

    setSavedAddresses([]);
    setAddressesLoading(false);
    setAddressesError(null);
    setSelectedAddressId(null);
    setMutatingAddressId(null);
    setAddressModalVisible(false);
    setEditingAddress(null);
    setAddressMode('saved');
    setValues({
      ...INITIAL_DELIVERY_ADDRESS,
      fullName: initialUserNameRef.current,
      phoneNumber: initialUserPhoneRef.current,
    });
    setTouched({});
    setSaveInlineAddress(false);
    setInlineAddressLabel('');
    setSubmitAttempted(false);
    setSubmitting(false);
    setSubmitError(null);
    setAmbiguousRetryPending(false);
    setIdempotencyConflict(false);
    setPlacedOrder(null);
    setPostOrderCartWarning(null);

    if (!activeCustomerId) {
      return;
    }

    void refreshCart();
    void loadSavedAddresses(activeCustomerId);
  }, [activeCustomerId, loadSavedAddresses, refreshCart]);

  useFocusEffect(
    useCallback(() => {
      if (!activeCustomerId || !hasLoadedAddressesRef.current || placedOrder) {
        return;
      }
      void loadSavedAddresses(activeCustomerId, { silent: true });
    }, [activeCustomerId, loadSavedAddresses, placedOrder])
  );

  const inlineErrors = useMemo(() => validateDeliveryAddress(values), [values]);
  const isInlineValid = !hasValidationErrors(inlineErrors);
  const inlineLabelError = useMemo(() => {
    if (saveInlineAddress && inlineAddressLabel.trim().length > 60) {
      return 'Address label cannot exceed 60 characters.';
    }
    return undefined;
  }, [inlineAddressLabel, saveInlineAddress]);

  const selectedSavedAddress = useMemo(
    () => savedAddresses.find((addr) => addr.id === selectedAddressId) ?? null,
    [savedAddresses, selectedAddressId]
  );

  const attemptFingerprint = useMemo(
    () =>
      JSON.stringify({
        customerId: activeCustomerId,
        cartId: cart.id,
        mode: addressMode,
        addressId: addressMode === 'saved' ? selectedAddressId : null,
        inline: addressMode === 'inline' ? toInlineDeliveryAddressInput(values) : null,
      }),
    [activeCustomerId, addressMode, cart.id, selectedAddressId, values]
  );

  // Rotate/clear any prior idempotency key and retry state whenever customer, cart,
  // address mode, or address payload changes.
  useEffect(() => {
    if (
      idempotencyRef.current &&
      idempotencyRef.current.fingerprint !== attemptFingerprint
    ) {
      idempotencyRef.current = null;
      setAmbiguousRetryPending(false);
      setIdempotencyConflict(false);
      setSubmitError(null);
    }
  }, [attemptFingerprint]);

  const handleGoBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/cart');
    }
  };

  const handleSelectMode = (nextMode: AddressMode) => {
    if (submitting) return;
    modeManuallyChosenRef.current = true;
    setAddressMode(nextMode);
    setSubmitError(null);
    setSubmitAttempted(false);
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

  const handleSubmitAddressModal = async (
    payload: SavedAddressSubmitPayload
  ): Promise<string | null> => {
    const token = accessTokenRef.current;
    const customerId = ownerCustomerIdRef.current;
    if (!token || !customerId) {
      return 'Your session is unavailable. Please sign in again.';
    }
    if (addressMutatingRef.current) {
      return 'Another address update is in progress.';
    }

    addressMutatingRef.current = true;
    const capturedEpoch = customerEpochRef.current;
    try {
      const saved = editingAddress
        ? await updateAddress(token, editingAddress.id, payload)
        : await createAddress(token, payload);

      if (
        !mountedRef.current ||
        customerEpochRef.current !== capturedEpoch ||
        ownerCustomerIdRef.current !== customerId
      ) {
        return null;
      }

      setAddressModalVisible(false);
      setEditingAddress(null);
      setAddressMode('saved');
      modeManuallyChosenRef.current = true;
      await loadSavedAddresses(customerId, {
        silent: true,
        preferredAddressId: saved.id,
      });
      return null;
    } catch (err) {
      if (customerEpochRef.current !== capturedEpoch) return null;
      return formatAddressError(err);
    } finally {
      addressMutatingRef.current = false;
    }
  };

  const handleSetDefaultAddress = async (address: AddressRecord) => {
    const token = accessTokenRef.current;
    const customerId = ownerCustomerIdRef.current;
    if (!token || !customerId || addressMutatingRef.current || address.is_default) return;

    addressMutatingRef.current = true;
    setMutatingAddressId(address.id);
    const capturedEpoch = customerEpochRef.current;
    try {
      await updateAddress(token, address.id, { is_default: true });
      if (
        mountedRef.current &&
        customerEpochRef.current === capturedEpoch &&
        ownerCustomerIdRef.current === customerId
      ) {
        await loadSavedAddresses(customerId, {
          silent: true,
          preferredAddressId: address.id,
        });
      }
    } catch (err) {
      if (mountedRef.current && customerEpochRef.current === capturedEpoch) {
        setAddressesError(formatAddressError(err));
      }
    } finally {
      addressMutatingRef.current = false;
      if (mountedRef.current && customerEpochRef.current === capturedEpoch) {
        setMutatingAddressId(null);
      }
    }
  };

  const handleDeleteAddress = async (address: AddressRecord) => {
    const token = accessTokenRef.current;
    const customerId = ownerCustomerIdRef.current;
    if (!token || !customerId || addressMutatingRef.current) return;

    addressMutatingRef.current = true;
    setMutatingAddressId(address.id);
    const capturedEpoch = customerEpochRef.current;
    try {
      await deleteAddress(token, address.id);
      if (
        mountedRef.current &&
        customerEpochRef.current === capturedEpoch &&
        ownerCustomerIdRef.current === customerId
      ) {
        await loadSavedAddresses(customerId, { silent: true });
      }
    } catch (err) {
      if (mountedRef.current && customerEpochRef.current === capturedEpoch) {
        setAddressesError(formatAddressError(err));
      }
    } finally {
      addressMutatingRef.current = false;
      if (mountedRef.current && customerEpochRef.current === capturedEpoch) {
        setMutatingAddressId(null);
      }
    }
  };

  const handlePlaceOrder = async () => {
    if (submittingRef.current || submitting || placedOrder) {
      return;
    }

    const customerId = ownerCustomerIdRef.current;
    const initialToken = accessTokenRef.current;
    if (!isCustomer || !customerId || !initialToken) {
      setSubmitError('Please sign in with an active customer account to place an order.');
      return;
    }

    setSubmitAttempted(true);
    setSubmitError(null);
    setIdempotencyConflict(false);

    if (addressMode === 'saved') {
      if (!selectedSavedAddress) {
        setSubmitError(
          'Select a saved delivery address or switch to One-time Address.'
        );
        return;
      }
    } else {
      setTouched({
        fullName: true,
        phoneNumber: true,
        region: true,
        city: true,
        streetAddress: true,
        deliveryInstructions: true,
      });
      if (!isInlineValid || inlineLabelError) {
        return;
      }
    }

    submittingRef.current = true;
    setSubmitting(true);
    const capturedEpoch = customerEpochRef.current;

    try {
      // 1. Refresh backend cart before submission so stock/availability/prices are current.
      const latestCart = await refreshCart({ silent: true });
      if (!mountedRef.current || customerEpochRef.current !== capturedEpoch) {
        return;
      }
      if (!latestCart) {
        setSubmitError(
          cartErrorRef.current ||
            'Could not verify your cart with the server. Please check your connection and try again.'
        );
        return;
      }
      if (
        latestCart.items.length === 0 ||
        latestCart.has_unavailable_items ||
        latestCart.available_item_count <= 0
      ) {
        return;
      }

      const token = accessTokenRef.current;
      if (!token || ownerCustomerIdRef.current !== customerId) {
        setSubmitError('Your session changed. Please review your checkout and try again.');
        return;
      }

      // 2. Determine checkout mode; if customer explicitly chose to save inline address,
      //    create it first via addressesApi and switch to saved mode before placing order.
      let effectiveMode: AddressMode = addressMode;
      let effectiveSavedId = selectedSavedAddress?.id ?? null;

      if (effectiveMode === 'inline' && saveInlineAddress) {
        const inlinePayload = toInlineDeliveryAddressInput(values);
        const trimmedLabel = inlineAddressLabel.trim();
        let savedNewAddress: AddressRecord;
        try {
          savedNewAddress = await createAddress(token, {
            label: trimmedLabel.length > 0 ? trimmedLabel : null,
            ...inlinePayload,
            is_default: savedAddresses.length === 0,
          });
        } catch (addrErr) {
          if (mountedRef.current && customerEpochRef.current === capturedEpoch) {
            setSubmitError(formatAddressError(addrErr));
          }
          return;
        }

        if (!mountedRef.current || customerEpochRef.current !== capturedEpoch) {
          return;
        }

        effectiveMode = 'saved';
        effectiveSavedId = savedNewAddress.id;
        modeManuallyChosenRef.current = true;
        setSavedAddresses((prev) => [
          savedNewAddress,
          ...prev.map((a) =>
            savedNewAddress.is_default ? { ...a, is_default: false } : a
          ),
        ]);
        setSelectedAddressId(savedNewAddress.id);
        setAddressMode('saved');
        setSaveInlineAddress(false);
        setInlineAddressLabel('');
      }

      // 3. Build strict XOR request body + preserve/generate attempt idempotency key.
      const effectiveFingerprint = JSON.stringify({
        customerId,
        cartId: latestCart.id,
        mode: effectiveMode,
        addressId: effectiveMode === 'saved' ? effectiveSavedId : null,
        inline:
          effectiveMode === 'inline' ? toInlineDeliveryAddressInput(values) : null,
      });

      let idempotencyKey: string;
      if (
        idempotencyRef.current &&
        idempotencyRef.current.fingerprint === effectiveFingerprint
      ) {
        idempotencyKey = idempotencyRef.current.key;
      } else {
        idempotencyKey = generateCheckoutIdempotencyKey(customerId, latestCart.id);
        idempotencyRef.current = {
          fingerprint: effectiveFingerprint,
          key: idempotencyKey,
        };
      }

      const orderInput: CreateCustomerOrderInput =
        effectiveMode === 'saved' && effectiveSavedId
          ? { address_id: effectiveSavedId, idempotency_key: idempotencyKey }
          : {
              delivery_address: toInlineDeliveryAddressInput(values),
              idempotency_key: idempotencyKey,
            };

      const latestToken = accessTokenRef.current;
      if (!latestToken || ownerCustomerIdRef.current !== customerId) {
        setSubmitError('Your session expired. Please sign in again.');
        return;
      }

      orderAbortRef.current?.abort();
      const orderController = new AbortController();
      orderAbortRef.current = orderController;

      const createdOrder = await createCustomerOrder(
        latestToken,
        orderInput,
        orderController.signal
      );

      if (
        !mountedRef.current ||
        customerEpochRef.current !== capturedEpoch ||
        ownerCustomerIdRef.current !== customerId
      ) {
        return;
      }

      idempotencyRef.current = null;
      setAmbiguousRetryPending(false);
      setIdempotencyConflict(false);
      setSubmitError(null);
      setPlacedOrder(createdOrder);

      // 4. Refresh cart from backend (cart has already been converted by the order RPC;
      //    never call DELETE /api/v1/cart).
      const refreshedCart = await refreshCart({ silent: true });
      if (!mountedRef.current || customerEpochRef.current !== capturedEpoch) {
        return;
      }

      if (!refreshedCart) {
        setPostOrderCartWarning(
          'Your order has been placed, but we could not refresh your cart summary right now.'
        );
        return;
      }

      router.replace({
        pathname: '/payment',
        params: {
          orderId: createdOrder.order.id,
          created: '1',
          ref: createdOrder.order.order_reference,
          total: String(createdOrder.order.total_etb),
        },
      });
    } catch (err) {
      if (
        !mountedRef.current ||
        customerEpochRef.current !== capturedEpoch ||
        ownerCustomerIdRef.current !== customerId
      ) {
        return;
      }

      if (err instanceof ApiNetworkError) {
        // Keep idempotencyRef.current so Retry safely uses the exact same key.
        setAmbiguousRetryPending(true);
        setSubmitError(
          'Connection timed out or could not reach the server. Tap Retry safely — your request key is preserved so no duplicate order will be created.'
        );
        return;
      }

      if (err instanceof ApiError) {
        if (err.code === 'IDEMPOTENCY_CONFLICT') {
          setAmbiguousRetryPending(false);
          setIdempotencyConflict(true);
          setSubmitError(
            'Your checkout details changed after an earlier submission or an order for this key already completed. Check My Orders before placing another order.'
          );
          return;
        }

        if (CART_CONFLICT_CODES.has(err.code)) {
          setAmbiguousRetryPending(false);
          setSubmitError(formatOrderError(err));
          void refreshCart({ silent: true });
          return;
        }

        if (err.code === 'ADDRESS_NOT_FOUND') {
          setAmbiguousRetryPending(false);
          setSubmitError(formatOrderError(err));
          void loadSavedAddresses(customerId, { silent: true });
          return;
        }
      }

      setSubmitError(formatOrderError(err));
    } finally {
      if (orderAbortRef.current) {
        orderAbortRef.current = null;
      }
      if (mountedRef.current && customerEpochRef.current === capturedEpoch) {
        submittingRef.current = false;
        setSubmitting(false);
      }
    }
  };

  const handleRetryPostOrderCartRefresh = async () => {
    if (refreshingPostOrderCart) return;
    setRefreshingPostOrderCart(true);
    try {
      const refreshed = await refreshCart({ silent: true });
      if (refreshed) {
        setPostOrderCartWarning(null);
      }
    } finally {
      if (mountedRef.current) {
        setRefreshingPostOrderCart(false);
      }
    }
  };

  const bottomPadding = Math.max(insets.bottom, Platform.OS === 'android' ? 14 : 12);

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top']}>
      <View style={styles.header}>
        <Pressable
          onPress={handleGoBack}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={21} color={colors.text} />
        </Pressable>

        <Text style={[styles.headerTitle, { color: colors.text }]}>Checkout</Text>

        <View style={[styles.countBadge, { backgroundColor: colors.backgroundSelected }]}>
          <Text style={[styles.countText, { color: colors.secondaryAccent }]}>
            {totalQuantity} {totalQuantity === 1 ? 'item' : 'items'}
          </Text>
        </View>
      </View>
      <TibebAccentStrip />

      {!isCustomer ? (
        <View style={styles.blockedWrapper}>
          <View style={[styles.blockedCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
            <Ionicons name="person-circle-outline" size={34} color={colors.secondaryAccent} />
            <Text style={[styles.blockedTitle, { color: colors.text }]}>Customer Account Required</Text>
            <Text style={[styles.blockedText, { color: colors.textSecondary }]}>
              Checkout is available for active customer accounts only.
            </Text>
            <Pressable
              onPress={() => router.replace('/explore')}
              style={({ pressed }) => [styles.blockedButton, { backgroundColor: colors.accent }, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Browse catalog">
              <Text style={[styles.blockedButtonText, { color: colors.background }]}>Browse Catalog</Text>
            </Pressable>
          </View>
        </View>
      ) : placedOrder ? (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}>
          <View style={styles.innerColumn}>
            <View style={[styles.blockedCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
              <Ionicons
                name="checkmark-circle-outline"
                size={42}
                color={colors.secondaryAccent}
              />
              <Text style={[styles.blockedTitle, { color: colors.text }]}>Order Placed</Text>
              <Text style={[styles.orderRefText, { color: colors.secondaryAccent }]}>{placedOrder.order.order_reference}</Text>
              <Text style={[styles.blockedText, { color: colors.textSecondary }]}>
                Your order has been placed ({formatEtbPrice(placedOrder.order.total_etb)})
                and is awaiting Chapa payment.
              </Text>

              {postOrderCartWarning ? (
                <View style={[styles.warningCard, { backgroundColor: colors.backgroundSelected, borderColor: colors.border }]}>
                  <Text style={[styles.warningCardText, { color: colors.text }]}>{postOrderCartWarning}</Text>
                  <Pressable
                    onPress={() => void handleRetryPostOrderCartRefresh()}
                    disabled={refreshingPostOrderCart}
                    style={({ pressed }) => [
                      styles.secondaryActionBtn,
                      { borderColor: colors.secondaryAccent },
                      pressed && styles.pressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Refresh Cart">
                    {refreshingPostOrderCart ? (
                      <ActivityIndicator size="small" color={colors.secondaryAccent} />
                    ) : (
                      <Text style={[styles.secondaryActionBtnText, { color: colors.secondaryAccent }]}>Refresh Cart</Text>
                    )}
                  </Pressable>
                </View>
              ) : null}

              <Pressable
                onPress={() =>
                  router.replace({
                    pathname: '/payment',
                    params: {
                      orderId: placedOrder.order.id,
                      created: '1',
                      ref: placedOrder.order.order_reference,
                      total: String(placedOrder.order.total_etb),
                    },
                  })
                }
                style={({ pressed }) => [styles.blockedButton, { backgroundColor: colors.accent }, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Proceed to Chapa Payment">
                <Text style={[styles.blockedButtonText, { color: colors.background }]}>Proceed to Chapa Payment</Text>
              </Pressable>

              <Pressable
                onPress={() =>
                  router.replace({
                    pathname: '/order/[id]',
                    params: {
                      id: placedOrder.order.id,
                      created: '1',
                      ref: placedOrder.order.order_reference,
                      total: String(placedOrder.order.total_etb),
                    },
                  })
                }
                style={({ pressed }) => [styles.secondaryActionBtn, { borderColor: colors.secondaryAccent }, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel="View Order Details">
                <Text style={[styles.secondaryActionBtnText, { color: colors.secondaryAccent }]}>View Order Details</Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      ) : loading && items.length === 0 ? (
        <View style={styles.blockedWrapper}>
          <View style={[styles.blockedCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
            <ActivityIndicator size="large" color={colors.accent} />
            <Text style={[styles.blockedTitle, { color: colors.text }]}>Verifying Your Cart</Text>
            <Text style={[styles.blockedText, { color: colors.textSecondary }]}>
              Checking live stock, product availability, and server pricing...
            </Text>
          </View>
        </View>
      ) : error && items.length === 0 ? (
        <View style={styles.blockedWrapper}>
          <View style={[styles.blockedCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
            <Ionicons name="cloud-offline-outline" size={34} color={colors.accent} />
            <Text style={[styles.blockedTitle, { color: colors.text }]}>Could Not Verify Cart</Text>
            <Text style={[styles.blockedText, { color: colors.textSecondary }]}>{error}</Text>
            <Pressable
              onPress={() => void refreshCart()}
              style={({ pressed }) => [styles.blockedButton, { backgroundColor: colors.accent }, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Retry loading cart">
              <Text style={[styles.blockedButtonText, { color: colors.background }]}>Retry</Text>
            </Pressable>
          </View>
        </View>
      ) : items.length === 0 ? (
        <EmptyCartState onPressExplore={() => router.replace('/explore')} />
      ) : hasUnavailableItems || availableItemCount <= 0 ? (
        <View style={styles.blockedWrapper}>
          <View style={[styles.blockedCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
            <Ionicons name="warning-outline" size={34} color={colors.accent} />
            <Text style={[styles.blockedTitle, { color: colors.text }]}>Unavailable Items in Cart</Text>
            <Text style={[styles.blockedText, { color: colors.textSecondary }]}>
              {unavailableItemCount} {unavailableItemCount === 1 ? 'item' : 'items'} in your
              cart cannot be purchased right now. Return to your cart and remove unavailable
              items before continuing to checkout.
            </Text>
            <Pressable
              onPress={() => router.replace('/cart')}
              style={({ pressed }) => [styles.blockedButton, { backgroundColor: colors.accent }, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Return to Shopping Cart">
              <Text style={[styles.blockedButtonText, { color: colors.background }]}>Return to Cart</Text>
            </Pressable>
          </View>
        </View>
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
              {error ? (
                <View style={[styles.validationBanner, { backgroundColor: colors.backgroundSelected, borderColor: colors.accent }]}>
                  <Ionicons name="alert-circle-outline" size={17} color={colors.accent} />
                  <Text style={[styles.validationBannerText, { color: colors.accent }]}>{error}</Text>
                </View>
              ) : null}

              <View style={[styles.modeCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
                <Text style={[styles.modeHeading, { color: colors.text }]}>Delivery Method</Text>
                <View style={styles.modeToggleRow}>
                  <Pressable
                    onPress={() => handleSelectMode('saved')}
                    disabled={submitting}
                    style={[
                      styles.modeOption,
                      { backgroundColor: colors.backgroundSelected, borderColor: colors.border },
                      addressMode === 'saved' && [styles.modeOptionSelected, { backgroundColor: colors.secondaryAccent, borderColor: colors.secondaryAccent }],
                    ]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: addressMode === 'saved' }}
                    accessibilityLabel="Use a saved address">
                    <Ionicons
                      name="bookmark-outline"
                      size={16}
                      color={
                        addressMode === 'saved'
                          ? colors.background
                          : colors.text
                      }
                    />
                    <Text
                      style={[
                        styles.modeOptionText,
                        { color: colors.text },
                        addressMode === 'saved' && [styles.modeOptionTextSelected, { color: colors.background }],
                      ]}>
                      Saved Address
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => handleSelectMode('inline')}
                    disabled={submitting}
                    style={[
                      styles.modeOption,
                      { backgroundColor: colors.backgroundSelected, borderColor: colors.border },
                      addressMode === 'inline' && [styles.modeOptionSelected, { backgroundColor: colors.secondaryAccent, borderColor: colors.secondaryAccent }],
                    ]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: addressMode === 'inline' }}
                    accessibilityLabel="Enter a one-time delivery address">
                    <Ionicons
                      name="create-outline"
                      size={16}
                      color={
                        addressMode === 'inline'
                          ? colors.background
                          : colors.text
                      }
                    />
                    <Text
                      style={[
                        styles.modeOptionText,
                        { color: colors.text },
                        addressMode === 'inline' && [styles.modeOptionTextSelected, { color: colors.background }],
                      ]}>
                      One-time Address
                    </Text>
                  </Pressable>
                </View>
              </View>

              {addressMode === 'saved' ? (
                <SavedAddressSelector
                  addresses={savedAddresses}
                  selectedAddressId={selectedAddressId}
                  loading={addressesLoading}
                  error={addressesError}
                  mutatingAddressId={mutatingAddressId}
                  disabled={submitting}
                  onSelectAddress={(id) => {
                    setSelectedAddressId(id);
                    setSubmitError(null);
                  }}
                  onRetryLoad={() => {
                    if (activeCustomerId) void loadSavedAddresses(activeCustomerId);
                  }}
                  onPressAdd={() => {
                    setEditingAddress(null);
                    setAddressModalVisible(true);
                  }}
                  onPressEdit={(addr) => {
                    setEditingAddress(addr);
                    setAddressModalVisible(true);
                  }}
                  onPressSetDefault={(addr) => void handleSetDefaultAddress(addr)}
                  onPressDelete={(addr) => void handleDeleteAddress(addr)}
                  onPressManageAll={() => router.push('/addresses')}
                />
              ) : (
                <View style={styles.inlineWrapper}>
                  <DeliveryAddressForm
                    values={values}
                    errors={inlineErrors}
                    touched={touched}
                    onChangeField={handleChangeField}
                    onBlurField={handleBlurField}
                  />

                  <View style={[styles.saveAddressCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
                    <View style={styles.saveAddressRow}>
                      <View style={styles.saveAddressCopy}>
                        <Text style={[styles.saveAddressTitle, { color: colors.text }]}>
                          Save this address for future orders
                        </Text>
                        <Text style={[styles.saveAddressHint, { color: colors.textSecondary }]}>
                          Optional: explicitly saves this address to your account before
                          placing your order.
                        </Text>
                      </View>
                      <Switch
                        value={saveInlineAddress}
                        onValueChange={setSaveInlineAddress}
                        disabled={submitting}
                        trackColor={{ false: colors.border, true: colors.secondaryAccent }}
                        thumbColor={colors.background}
                        accessibilityLabel="Save this address for future orders"
                      />
                    </View>

                    {saveInlineAddress ? (
                      <View style={[styles.labelInputGroup, { borderTopColor: colors.border }]}>
                        <Text style={[styles.labelInputCaption, { color: colors.text }]}>
                          Address Label (Optional)
                        </Text>
                        <TextInput
                          value={inlineAddressLabel}
                          onChangeText={setInlineAddressLabel}
                          placeholder="e.g. Home, Work"
                          placeholderTextColor={colors.textSecondary}
                          editable={!submitting}
                          style={[styles.labelInput, { backgroundColor: colors.backgroundSelected, borderColor: colors.border, color: colors.text }]}
                          accessibilityLabel="Address Label"
                        />
                        {inlineLabelError ? (
                          <Text style={[styles.labelErrorText, { color: colors.accent }]}>{inlineLabelError}</Text>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                </View>
              )}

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

          <View style={[styles.bottomBarWrapper, { backgroundColor: colors.backgroundElement, borderTopColor: colors.border, paddingBottom: bottomPadding }]}>
            <View style={styles.bottomBarInner}>
              {submitAttempted &&
              addressMode === 'inline' &&
              (!isInlineValid || Boolean(inlineLabelError)) ? (
                <View style={[styles.validationBanner, { backgroundColor: colors.backgroundSelected, borderColor: colors.accent }]}>
                  <Ionicons name="alert-circle-outline" size={17} color={colors.accent} />
                  <Text style={[styles.validationBannerText, { color: colors.accent }]}>
                    Please complete all required delivery details above before placing your
                    order.
                  </Text>
                </View>
              ) : null}

              {submitError ? (
                <View style={[styles.validationBanner, { backgroundColor: colors.backgroundSelected, borderColor: colors.accent }]}>
                  <Ionicons name="alert-circle-outline" size={17} color={colors.accent} />
                  <Text style={[styles.validationBannerText, { color: colors.accent }]}>{submitError}</Text>
                </View>
              ) : null}

              {idempotencyConflict || ambiguousRetryPending ? (
                <View style={styles.conflictLinksRow}>
                  <Pressable
                    onPress={() => router.push('/orders')}
                    style={({ pressed }) => [styles.conflictLinkBtn, { borderColor: colors.secondaryAccent, backgroundColor: colors.backgroundSelected }, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel="Check My Orders">
                    <Text style={[styles.conflictLinkText, { color: colors.secondaryAccent }]}>Check My Orders</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => void refreshCart({ silent: false })}
                    style={({ pressed }) => [styles.conflictLinkBtn, { borderColor: colors.secondaryAccent, backgroundColor: colors.backgroundSelected }, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel="Refresh Cart">
                    <Text style={[styles.conflictLinkText, { color: colors.secondaryAccent }]}>Refresh Cart</Text>
                  </Pressable>
                </View>
              ) : null}

              <Pressable
                onPress={() => void handlePlaceOrder()}
                disabled={submitting || loading}
                style={({ pressed }) => [
                  styles.continueButton,
                  { backgroundColor: colors.accent },
                  (submitting || loading) && [styles.continueButtonDisabled, { backgroundColor: colors.textSecondary }],
                  pressed && !submitting && !loading && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityState={{ disabled: submitting || loading, busy: submitting }}
                accessibilityLabel={
                  ambiguousRetryPending ? 'Retry Place Order' : 'Place Order'
                }>
                {submitting ? (
                  <ActivityIndicator size="small" color={colors.background} />
                ) : (
                  <>
                    <Text style={[styles.continueText, { color: colors.background }]}>
                      {ambiguousRetryPending ? 'Retry Place Order' : 'Place Order'}
                    </Text>
                    <Ionicons name="checkmark-circle-outline" size={18} color={colors.background} />
                  </>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      )}

      <SavedAddressFormModal
        visible={addressModalVisible}
        editingAddress={editingAddress}
        initialDefaultChecked={!editingAddress && savedAddresses.length === 0}
        onClose={() => {
          setAddressModalVisible(false);
          setEditingAddress(null);
        }}
        onSubmit={handleSubmitAddressModal}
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
  modeCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.md,
    gap: Spacing.sm,
    ...CardShadow,
  },
  modeHeading: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 17,
    color: Palette.charcoal,
  },
  modeToggleRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  modeOption: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: Spacing.sm,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.warmIvory,
  },
  modeOptionSelected: {
    backgroundColor: Palette.forestGreen,
    borderColor: Palette.forestGreen,
  },
  modeOptionText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13,
    color: Palette.charcoal,
  },
  modeOptionTextSelected: {
    color: Palette.surface,
  },
  inlineWrapper: {
    gap: Spacing.sm,
  },
  saveAddressCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.md,
    gap: Spacing.sm,
    ...CardShadow,
  },
  saveAddressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  saveAddressCopy: {
    flex: 1,
    gap: 2,
  },
  saveAddressTitle: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.charcoal,
  },
  saveAddressHint: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    lineHeight: 17,
    color: Palette.textSecondary,
  },
  labelInputGroup: {
    gap: 5,
    borderTopWidth: 1,
    borderTopColor: Palette.border,
    paddingTop: Spacing.sm,
  },
  labelInputCaption: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12.5,
    color: Palette.charcoal,
  },
  labelInput: {
    backgroundColor: Palette.warmIvory,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 9,
    minHeight: 42,
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    color: Palette.charcoal,
  },
  labelErrorText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
    color: Palette.error,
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
  conflictLinksRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  conflictLinkBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.forestGreen,
    backgroundColor: Palette.forestGreenSoft,
  },
  conflictLinkText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12.5,
    color: Palette.forestGreen,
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
  continueButtonDisabled: {
    opacity: 0.6,
  },
  continueText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15.5,
    color: Palette.surface,
  },
  pressed: {
    opacity: 0.85,
  },
  blockedWrapper: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  blockedCard: {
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
  blockedTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 20,
    color: Palette.charcoal,
    textAlign: 'center',
  },
  orderRefText: {
    fontFamily: FontFamilies.bodyBold,
    fontSize: 14,
    color: Palette.forestGreen,
  },
  blockedText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    lineHeight: 20,
    color: Palette.textSecondary,
    textAlign: 'center',
    marginBottom: Spacing.xs,
  },
  warningCard: {
    width: '100%',
    backgroundColor: Palette.warmIvory,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.md,
    alignItems: 'center',
    gap: Spacing.sm,
  },
  warningCardText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    color: Palette.charcoal,
    textAlign: 'center',
  },
  secondaryActionBtn: {
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.forestGreen,
    paddingHorizontal: Spacing.lg,
    paddingVertical: 8,
  },
  secondaryActionBtnText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13,
    color: Palette.forestGreen,
  },
  blockedButton: {
    backgroundColor: Palette.terracotta,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.xl,
    paddingVertical: 12,
    minWidth: 170,
    alignItems: 'center',
  },
  blockedButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14.5,
    color: Palette.surface,
  },
});
