import { Ionicons } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import { useFocusEffect } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  CardShadow,
  FontFamilies,
  Palette,
  Radius,
  Spacing,
} from '@/constants/theme';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';
import { formatEtbPrice } from '@/data/homeData';
import { ApiError, ApiNetworkError, ApiTimeoutError } from '@/lib/api';
import {
  formatPaymentError,
  initiateOrderPayment,
  isValidPaymentTxRef,
  verifyOrderPayment,
} from '@/services/paymentsApi';
import { CustomerOrderDetailResult, CustomerOrderPayment } from '@/types/order';
import { VerifyPaymentResult } from '@/types/payment';
import { generatePaymentIdempotencyKey } from '@/utils/idempotency';
import {
  formatOrderDate,
  getPaymentStatusMeta,
  humanizeCodeLabel,
} from '@/utils/orderFormatting';
import {
  clearStoredPaymentAttempt,
  CONFIRMED_ORDER_STATUSES,
  isMatchingPaymentDeepLink,
  isValidHttpsCheckoutUrl,
  readStoredPaymentAttempt,
  resolveConfiguredHttpsReturnUrl,
  saveStoredPaymentAttempt,
  StoredPaymentAttempt,
} from '@/utils/paymentAttemptStorage';

interface SessionCheckoutState {
  customerId: string;
  orderId: string;
  txRef: string;
  checkoutUrl: string;
}

interface OrderPaymentSectionProps {
  detail: CustomerOrderDetailResult;
  customerId: string | null;
  accessToken: string | null;
  isActiveCustomer: boolean;
  onRefreshOrder: (options?: { silent?: boolean }) => Promise<void>;
  onApplyVerifyResult: (result: VerifyPaymentResult) => void;
}

function PaymentDetailRow({
  label,
  value,
  bold,
}: {
  label: string;
  value: string;
  bold?: boolean;
}) {
  const colors = useThemeColors();
  return (
    <View style={styles.detailRow}>
      <Text style={[styles.detailLabel, { color: colors.textSecondary }]}>{label}</Text>
      <Text style={[styles.detailValue, { color: colors.text }, bold && [styles.detailValueBold, { color: colors.text }]]} selectable>
        {value}
      </Text>
    </View>
  );
}

export function OrderPaymentSection({
  detail,
  customerId,
  accessToken,
  isActiveCustomer,
  onRefreshOrder,
  onApplyVerifyResult,
}: OrderPaymentSectionProps) {
  const colors = useThemeColors();
  const { resolvedTheme } = useThemeContext();
  const isDark = resolvedTheme === 'dark';
  const errorColor = (colors as { error?: string }).error ?? Palette.error;
  const orderId = detail.order.id;

  const getDarkPaymentToneColor = (tone: 'paid' | 'pending' | 'error' | 'neutral') => {
    switch (tone) {
      case 'paid':
        return colors.secondaryAccent;
      case 'pending':
        return colors.accent;
      case 'error':
        return errorColor;
      default:
        return colors.textSecondary;
    }
  };

  const [storedAttempt, setStoredAttempt] = useState<StoredPaymentAttempt | null>(null);
  const [sessionCheckout, setSessionCheckout] = useState<SessionCheckoutState | null>(
    null
  );
  const [verifyResult, setVerifyResult] = useState<VerifyPaymentResult | null>(null);
  const [initiating, setInitiating] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const epochRef = useRef(0);
  const ownerCustomerIdRef = useRef<string | null>(customerId);
  const accessTokenRef = useRef<string | null>(accessToken);
  const paymentAbortRef = useRef<AbortController | null>(null);

  const initiatingRef = useRef(false);
  const verifyingRef = useRef(false);
  const browserOpenRef = useRef(false);
  const awaitingReturnVerifyTxRef = useRef<string | null>(null);
  const storedAttemptRef = useRef<StoredPaymentAttempt | null>(null);
  const sessionCheckoutRef = useRef<SessionCheckoutState | null>(null);
  const appStateRef = useRef<string>(AppState.currentState ?? 'active');

  accessTokenRef.current = accessToken;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      paymentAbortRef.current?.abort();
    };
  }, []);

  const updateStoredAttemptState = useCallback(
    (next: StoredPaymentAttempt | null) => {
      storedAttemptRef.current = next;
      setStoredAttempt(next);
    },
    []
  );

  const updateSessionCheckoutState = useCallback(
    (next: SessionCheckoutState | null) => {
      sessionCheckoutRef.current = next;
      setSessionCheckout(next);
    },
    []
  );

  // Reset component payment state on customer or order identity change and load stored attempt.
  useEffect(() => {
    ownerCustomerIdRef.current = customerId;
    epochRef.current += 1;
    const capturedEpoch = epochRef.current;

    paymentAbortRef.current?.abort();
    paymentAbortRef.current = null;
    initiatingRef.current = false;
    verifyingRef.current = false;
    browserOpenRef.current = false;
    awaitingReturnVerifyTxRef.current = null;
    storedAttemptRef.current = null;
    sessionCheckoutRef.current = null;

    setStoredAttempt(null);
    setSessionCheckout(null);
    setVerifyResult(null);
    setInitiating(false);
    setVerifying(false);
    setActionError(null);
    setInfoNotice(null);

    if (!customerId || !orderId || !isActiveCustomer) {
      return;
    }

    void readStoredPaymentAttempt(customerId, orderId).then((loaded) => {
      if (
        !mountedRef.current ||
        epochRef.current !== capturedEpoch ||
        ownerCustomerIdRef.current !== customerId ||
        !loaded
      ) {
        return;
      }
      updateStoredAttemptState(loaded);
    });
  }, [
    customerId,
    isActiveCustomer,
    orderId,
    updateStoredAttemptState,
    updateSessionCheckoutState,
  ]);

  const activeDbPayment = useMemo<CustomerOrderPayment | null>(() => {
    return (
      detail.payments.find(
        (payment) =>
          payment.payment_status === 'initiated' || payment.payment_status === 'pending'
      ) ?? null
    );
  }, [detail.payments]);

  const succeededDbPayment = useMemo<CustomerOrderPayment | null>(() => {
    return (
      detail.payments.find((payment) => payment.payment_status === 'succeeded') ?? null
    );
  }, [detail.payments]);

  const latestDbPayment = detail.payments[0] ?? null;

  // Clean up persisted correlation keys once backend confirms terminal state.
  useEffect(() => {
    if (!customerId || !storedAttempt) return;

    const orderIsPaidOrFinal =
      succeededDbPayment !== null ||
      detail.order.order_status === 'cancelled' ||
      CONFIRMED_ORDER_STATUSES.has(detail.order.order_status);

    const storedBelongsToTerminalDbPayment = Boolean(
      storedAttempt.txRef &&
        detail.payments.some(
          (payment) =>
            payment.tx_ref === storedAttempt.txRef &&
            (payment.payment_status === 'failed' ||
              payment.payment_status === 'cancelled' ||
              payment.payment_status === 'refunded' ||
              payment.payment_status === 'succeeded')
        )
    );

    if (orderIsPaidOrFinal || storedBelongsToTerminalDbPayment) {
      updateStoredAttemptState(null);
      updateSessionCheckoutState(null);
      void clearStoredPaymentAttempt(customerId, orderId);
    }
  }, [
    customerId,
    detail.order.order_status,
    detail.payments,
    orderId,
    storedAttempt,
    succeededDbPayment,
    updateSessionCheckoutState,
    updateStoredAttemptState,
  ]);

  const requiresRefundReview = useMemo(() => {
    if (verifyResult?.requires_refund_review) {
      return true;
    }
    if (detail.payments.some((payment) => payment.requires_refund_review === true)) {
      return true;
    }
    if (succeededDbPayment && detail.order.order_status === 'cancelled') {
      return true;
    }
    return false;
  }, [detail.order.order_status, detail.payments, succeededDbPayment, verifyResult]);

  const refundReviewReason = useMemo(() => {
    if (verifyResult?.refund_review_reason) {
      return verifyResult.refund_review_reason;
    }
    const flagged = detail.payments.find((payment) => payment.refund_review_reason);
    if (flagged?.refund_review_reason) {
      return flagged.refund_review_reason;
    }
    if (requiresRefundReview) {
      return 'Payment succeeded after this order was cancelled. Cancelled status is preserved and admin refund review is required.';
    }
    return null;
  }, [detail.payments, requiresRefundReview, verifyResult]);

  const isPaymentConfirmed = useMemo(() => {
    if (requiresRefundReview) {
      return false;
    }
    if (succeededDbPayment && succeededDbPayment.is_server_verified) {
      return true;
    }
    return (
      verifyResult?.payment_status === 'succeeded' &&
      verifyResult.is_server_verified &&
      CONFIRMED_ORDER_STATUSES.has(verifyResult.order_status)
    );
  }, [requiresRefundReview, succeededDbPayment, verifyResult]);

  const canPayNow =
    isActiveCustomer &&
    detail.order.order_status === 'pending' &&
    detail.payments.length === 0 &&
    !isPaymentConfirmed &&
    !requiresRefundReview;

  const hasInMemoryCheckoutForActive = Boolean(
    activeDbPayment &&
      sessionCheckout &&
      sessionCheckout.customerId === customerId &&
      sessionCheckout.orderId === orderId &&
      sessionCheckout.txRef === activeDbPayment.tx_ref &&
      isValidHttpsCheckoutUrl(sessionCheckout.checkoutUrl)
  );

  const hasRecoverableKeyForActive = Boolean(
    activeDbPayment &&
      storedAttempt &&
      storedAttempt.customerId === customerId &&
      storedAttempt.orderId === orderId &&
      (!storedAttempt.txRef || storedAttempt.txRef === activeDbPayment.tx_ref)
  );

  const canContinueActivePayment =
    isActiveCustomer &&
    detail.order.order_status === 'pending' &&
    Boolean(activeDbPayment) &&
    !isPaymentConfirmed &&
    !requiresRefundReview &&
    (hasInMemoryCheckoutForActive || hasRecoverableKeyForActive);

  const canRetryFailedPayment =
    isActiveCustomer &&
    detail.order.order_status === 'pending' &&
    !activeDbPayment &&
    !succeededDbPayment &&
    !requiresRefundReview &&
    Boolean(latestDbPayment) &&
    (latestDbPayment?.payment_status === 'failed' ||
      latestDbPayment?.payment_status === 'cancelled');

  const verifiableTxRef = useMemo<string | null>(() => {
    if (activeDbPayment && isValidPaymentTxRef(activeDbPayment.tx_ref)) {
      return activeDbPayment.tx_ref;
    }
    if (
      storedAttempt &&
      storedAttempt.orderId === orderId &&
      storedAttempt.txRef &&
      isValidPaymentTxRef(storedAttempt.txRef) &&
      !succeededDbPayment
    ) {
      return storedAttempt.txRef;
    }
    return null;
  }, [activeDbPayment, orderId, storedAttempt, succeededDbPayment]);

  const verifiableTxRefMutable = useRef<string | null>(null);
  verifiableTxRefMutable.current = verifiableTxRef;

  const verifyTxRef = useCallback(
    async (targetTxRef: string, options?: { auto?: boolean }) => {
      const activeCid = ownerCustomerIdRef.current;
      const token = accessTokenRef.current;
      if (
        !activeCid ||
        !token ||
        !isValidPaymentTxRef(targetTxRef) ||
        verifyingRef.current
      ) {
        return;
      }

      verifyingRef.current = true;
      awaitingReturnVerifyTxRef.current = null;
      const capturedEpoch = epochRef.current;
      const controller = new AbortController();
      paymentAbortRef.current?.abort();
      paymentAbortRef.current = controller;

      if (mountedRef.current) {
        setVerifying(true);
        setActionError(null);
        setInfoNotice(
          options?.auto ? 'Checking payment confirmation with Chapa...' : null
        );
      }

      try {
        const result = await verifyOrderPayment(token, targetTxRef, controller.signal);
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          epochRef.current !== capturedEpoch ||
          ownerCustomerIdRef.current !== activeCid
        ) {
          return;
        }

        setVerifyResult(result);
        onApplyVerifyResult(result);

        if (result.payment_status === 'succeeded' && result.is_server_verified) {
          updateStoredAttemptState(null);
          updateSessionCheckoutState(null);
          void clearStoredPaymentAttempt(activeCid, orderId);
          setInfoNotice(
            result.requires_refund_review
              ? 'Payment was verified after order cancellation and flagged for refund review.'
              : 'Payment verified and order confirmed.'
          );
          await onRefreshOrder({ silent: true });
          return;
        }

        if (
          result.payment_status === 'failed' ||
          result.payment_status === 'cancelled'
        ) {
          updateStoredAttemptState(null);
          updateSessionCheckoutState(null);
          void clearStoredPaymentAttempt(activeCid, orderId);
          setInfoNotice(
            result.payment_status === 'cancelled'
              ? 'This payment attempt was cancelled. You can retry payment with Chapa below.'
              : 'This payment attempt failed. You can safely retry payment below.'
          );
          await onRefreshOrder({ silent: true });
          return;
        }

        setInfoNotice(
          'Payment is still awaiting confirmation from Chapa. Verify again shortly or resume checkout if available.'
        );
        await onRefreshOrder({ silent: true });
      } catch (err) {
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          epochRef.current !== capturedEpoch ||
          ownerCustomerIdRef.current !== activeCid
        ) {
          return;
        }

        // Never rotate stored idempotency keys on network/timeout uncertainty.
        if (err instanceof ApiTimeoutError || err instanceof ApiNetworkError) {
          setActionError(
            'Could not reach the verification service right now. Tap Verify Payment Status again to confirm.'
          );
        } else {
          setActionError(formatPaymentError(err));
        }
        setInfoNotice(null);
      } finally {
        if (paymentAbortRef.current === controller) {
          paymentAbortRef.current = null;
        }
        verifyingRef.current = false;
        if (mountedRef.current && epochRef.current === capturedEpoch) {
          setVerifying(false);
        }
      }
    },
    [
      onApplyVerifyResult,
      onRefreshOrder,
      orderId,
      updateSessionCheckoutState,
      updateStoredAttemptState,
    ]
  );

  const openCheckoutBrowser = useCallback(
    async (checkoutUrl: string, txRef: string, capturedEpoch: number) => {
      if (!isValidHttpsCheckoutUrl(checkoutUrl)) {
        setActionError(
          'Received an invalid Chapa checkout URL. Tap Verify Payment Status or retry.'
        );
        return;
      }

      browserOpenRef.current = true;
      awaitingReturnVerifyTxRef.current = txRef;
      setActionError(null);
      setInfoNotice('Complete payment in Chapa, then return here to confirm status.');

      try {
        await WebBrowser.openBrowserAsync(checkoutUrl);
      } catch {
        if (mountedRef.current && epochRef.current === capturedEpoch) {
          setActionError('Could not open the Chapa checkout page. Try again.');
        }
        return;
      } finally {
        browserOpenRef.current = false;
      }

      if (mountedRef.current && epochRef.current === capturedEpoch) {
        await verifyTxRef(txRef, { auto: true });
      }
    },
    [verifyTxRef]
  );

  // Auto-verify upon returning to foreground from external browser.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      const previous = appStateRef.current;
      appStateRef.current = nextState;

      if (
        (previous === 'background' || previous === 'inactive') &&
        nextState === 'active' &&
        !browserOpenRef.current &&
        awaitingReturnVerifyTxRef.current
      ) {
        void verifyTxRef(awaitingReturnVerifyTxRef.current, { auto: true });
      }
    });

    return () => {
      subscription.remove();
    };
  }, [verifyTxRef]);

  // Handle verified payment deep links returning to this order.
  useEffect(() => {
    const handleIncomingUrl = (rawUrl: string | null | undefined) => {
      if (!rawUrl || !isMatchingPaymentDeepLink(rawUrl, orderId)) {
        return;
      }
      const targetTx =
        awaitingReturnVerifyTxRef.current ?? verifiableTxRefMutable.current;
      if (targetTx) {
        void verifyTxRef(targetTx, { auto: true });
      } else {
        void onRefreshOrder({ silent: true });
      }
    };

    const linkingSub = Linking.addEventListener('url', (event) => {
      handleIncomingUrl(event.url);
    });

    return () => {
      linkingSub.remove();
    };
  }, [onRefreshOrder, orderId, verifyTxRef]);

  // Verify on focus regain after returning from checkout if browser closed indirectly.
  useFocusEffect(
    useCallback(() => {
      if (!browserOpenRef.current && awaitingReturnVerifyTxRef.current) {
        void verifyTxRef(awaitingReturnVerifyTxRef.current, { auto: true });
      }
      return undefined;
    }, [verifyTxRef])
  );

  const handleInitiateOrContinuePayment = async () => {
    if (initiatingRef.current || verifyingRef.current || initiating || verifying) {
      return;
    }

    const activeCid = ownerCustomerIdRef.current;
    const token = accessTokenRef.current;
    if (!activeCid || !token || !isActiveCustomer) {
      setActionError('Please sign in with an active customer account to pay.');
      return;
    }

    if (
      detail.order.order_status !== 'pending' ||
      succeededDbPayment !== null ||
      requiresRefundReview
    ) {
      setActionError('This order is not eligible for payment.');
      return;
    }

    // Reuse an already-known HTTPS checkout link in memory for the active attempt.
    if (
      activeDbPayment &&
      sessionCheckoutRef.current &&
      sessionCheckoutRef.current.customerId === activeCid &&
      sessionCheckoutRef.current.orderId === orderId &&
      sessionCheckoutRef.current.txRef === activeDbPayment.tx_ref &&
      isValidHttpsCheckoutUrl(sessionCheckoutRef.current.checkoutUrl)
    ) {
      await openCheckoutBrowser(
        sessionCheckoutRef.current.checkoutUrl,
        activeDbPayment.tx_ref,
        epochRef.current
      );
      return;
    }

    // If an active attempt exists in DB, only call initiate when we hold its matching idempotencyKey;
    // otherwise require verification first so we never create a conflicting attempt.
    const stored = storedAttemptRef.current;
    if (activeDbPayment) {
      const matchesStoredActive =
        stored &&
        stored.customerId === activeCid &&
        stored.orderId === orderId &&
        (!stored.txRef || stored.txRef === activeDbPayment.tx_ref);

      if (!matchesStoredActive) {
        await verifyTxRef(activeDbPayment.tx_ref, { auto: false });
        return;
      }
    }

    const storedBelongsToTerminalDbAttempt = Boolean(
      stored?.txRef &&
        detail.payments.some(
          (payment) =>
            payment.tx_ref === stored.txRef &&
            (payment.payment_status === 'failed' ||
              payment.payment_status === 'cancelled' ||
              payment.payment_status === 'refunded')
        )
    );

    const reusableStored =
      stored &&
      stored.customerId === activeCid &&
      stored.orderId === orderId &&
      !storedBelongsToTerminalDbAttempt
        ? stored
        : null;

    const idempotencyKey = reusableStored
      ? reusableStored.idempotencyKey
      : generatePaymentIdempotencyKey(activeCid, orderId);

    const optimisticStored: StoredPaymentAttempt = {
      customerId: activeCid,
      orderId,
      idempotencyKey,
      txRef: reusableStored?.txRef ?? null,
      updatedAt: new Date().toISOString(),
    };
    updateStoredAttemptState(optimisticStored);
    void saveStoredPaymentAttempt(optimisticStored);

    initiatingRef.current = true;
    const capturedEpoch = epochRef.current;
    const controller = new AbortController();
    paymentAbortRef.current?.abort();
    paymentAbortRef.current = controller;

    setInitiating(true);
    setActionError(null);
    setInfoNotice(null);

    try {
      const returnUrl = resolveConfiguredHttpsReturnUrl();
      const initiated = await initiateOrderPayment(
        token,
        {
          order_id: orderId,
          idempotency_key: idempotencyKey,
          ...(returnUrl ? { return_url: returnUrl } : {}),
        },
        controller.signal
      );

      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        epochRef.current !== capturedEpoch ||
        ownerCustomerIdRef.current !== activeCid
      ) {
        return;
      }

      const persistedRecord: StoredPaymentAttempt = {
        customerId: activeCid,
        orderId,
        idempotencyKey,
        txRef: initiated.tx_ref,
        updatedAt: new Date().toISOString(),
      };
      updateStoredAttemptState(persistedRecord);
      void saveStoredPaymentAttempt(persistedRecord);

      if (!isValidHttpsCheckoutUrl(initiated.checkout_url)) {
        setActionError(
          'Chapa returned an invalid checkout URL. Tap Verify Payment Status before retrying.'
        );
        return;
      }

      updateSessionCheckoutState({
        customerId: activeCid,
        orderId,
        txRef: initiated.tx_ref,
        checkoutUrl: initiated.checkout_url,
      });

      void onRefreshOrder({ silent: true });
      await openCheckoutBrowser(initiated.checkout_url, initiated.tx_ref, capturedEpoch);
    } catch (err) {
      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        epochRef.current !== capturedEpoch ||
        ownerCustomerIdRef.current !== activeCid
      ) {
        return;
      }

      if (err instanceof ApiTimeoutError || err instanceof ApiNetworkError) {
        setActionError(
          'Could not confirm Chapa checkout initiation because of a timeout or network drop. Tap safely again — your payment key is preserved.'
        );
        return;
      }

      if (err instanceof ApiError && err.code === 'ACTIVE_PAYMENT_EXISTS') {
        updateStoredAttemptState(null);
        updateSessionCheckoutState(null);
        void clearStoredPaymentAttempt(activeCid, orderId);
        await onRefreshOrder({ silent: true });
        setActionError(
          'An active payment attempt already exists on the server. Tap Verify Payment Status below to check it first.'
        );
        return;
      }

      if (
        err instanceof ApiError &&
        (err.code === 'PAYMENT_ATTEMPT_ENDED' || err.code === 'ORDER_ALREADY_PAID')
      ) {
        updateStoredAttemptState(null);
        updateSessionCheckoutState(null);
        void clearStoredPaymentAttempt(activeCid, orderId);
        await onRefreshOrder({ silent: true });
      }

      setActionError(formatPaymentError(err));
    } finally {
      if (paymentAbortRef.current === controller) {
        paymentAbortRef.current = null;
      }
      initiatingRef.current = false;
      if (mountedRef.current && epochRef.current === capturedEpoch) {
        setInitiating(false);
      }
    }
  };

  const renderPrimaryPaymentBanner = () => {
    // State E: Refund Review Required (takes priority over all other success/pending cards)
    if (requiresRefundReview) {
      return (
        <View
          testID="payment-refund-review-banner"
          style={[
            styles.statusBanner,
            styles.refundReviewBanner,
            isDark && { backgroundColor: colors.backgroundSelected, borderColor: colors.accent },
          ]}>
          <View style={styles.bannerHeader}>
            <Ionicons name="warning-outline" size={22} color={colors.accent} />
            <Text style={[styles.refundReviewTitle, isDark && { color: colors.accent }]}>Refund Review Required</Text>
          </View>
          <Text style={[styles.refundReviewBody, isDark && { color: colors.textSecondary }]}>
            {refundReviewReason}
          </Text>
          <Text style={[styles.refundReviewHint, isDark && { color: colors.accent }]}>
            This order remains cancelled. Refund processing has not completed automatically.
          </Text>
        </View>
      );
    }

    // State D: Verified Paid Order
    if (isPaymentConfirmed && succeededDbPayment) {
      return (
        <View
          testID="payment-success-banner"
          style={[
            styles.statusBanner,
            styles.successBanner,
            isDark && { backgroundColor: colors.backgroundSelected, borderColor: colors.secondaryAccent },
          ]}>
          <View style={styles.bannerHeader}>
            <Ionicons name="checkmark-circle" size={22} color={colors.secondaryAccent} />
            <Text style={[styles.successTitle, isDark && { color: colors.secondaryAccent }]}>Payment Successful</Text>
          </View>
          <Text style={[styles.successBody, isDark && { color: colors.textSecondary }]}>
            Your Chapa payment has been verified by the server for{' '}
            {formatEtbPrice(detail.order.total_etb)}.
          </Text>
          <View
            testID="payment-banner-meta-box"
            style={[styles.bannerMetaBox, isDark && { borderTopColor: colors.border }]}>
            <PaymentDetailRow
              label="Transaction Ref"
              value={succeededDbPayment.tx_ref}
            />
            {succeededDbPayment.provider_reference ? (
              <PaymentDetailRow
                label="Provider Ref"
                value={succeededDbPayment.provider_reference}
              />
            ) : null}
            {succeededDbPayment.verified_at ? (
              <PaymentDetailRow
                label="Verified On"
                value={formatOrderDate(succeededDbPayment.verified_at, true)}
              />
            ) : null}
          </View>
        </View>
      );
    }

    // Cancelled order without succeeded payment
    if (detail.order.order_status === 'cancelled') {
      return (
        <View
          testID="payment-neutral-banner"
          style={[
            styles.statusBanner,
            styles.neutralBanner,
            isDark && { backgroundColor: colors.backgroundElement, borderColor: colors.border },
          ]}>
          <View style={styles.bannerHeader}>
            <Ionicons name="close-circle-outline" size={22} color={isDark ? errorColor : colors.accent} />
            <Text style={[styles.cancelledTitle, isDark && { color: errorColor }]}>Order Cancelled</Text>
          </View>
          <Text style={[styles.neutralBody, isDark && { color: colors.textSecondary }]}>
            This order has been cancelled and can no longer be paid.
          </Text>
          {verifiableTxRef ? (
            <Pressable
              testID="payment-secondary-button"
              onPress={() => void verifyTxRef(verifiableTxRef, { auto: false })}
              disabled={verifying || initiating}
              style={({ pressed }) => [
                styles.secondaryBtn,
                isDark && { backgroundColor: colors.backgroundElement, borderColor: colors.secondaryAccent },
                (verifying || initiating) && styles.btnDisabled,
                pressed && styles.btnPressed,
              ]}>
              {verifying ? (
                <ActivityIndicator color={colors.secondaryAccent} size="small" />
              ) : (
                <Ionicons
                  name="shield-checkmark-outline"
                  size={18}
                  color={colors.secondaryAccent}
                />
              )}
              <Text style={[styles.secondaryBtnText, isDark && { color: colors.secondaryAccent }]}>
                {verifying ? 'Verifying Payment...' : 'Verify Payment Status'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      );
    }

    // State B: Active initiated or pending attempt on pending order
    if (activeDbPayment && detail.order.order_status === 'pending') {
      return (
        <View
          testID="payment-pending-banner"
          style={[
            styles.statusBanner,
            styles.pendingBanner,
            isDark && { backgroundColor: colors.backgroundSelected, borderColor: colors.accent },
          ]}>
          <View style={styles.bannerHeader}>
            <Ionicons name="hourglass-outline" size={22} color={colors.accent} />
            <Text style={[styles.pendingTitle, isDark && { color: colors.accent }]}>
              {activeDbPayment.payment_status === 'pending'
                ? 'Payment Awaiting Confirmation'
                : 'Payment Initiated — Action Needed'}
            </Text>
          </View>
          <Text style={[styles.pendingBody, isDark && { color: colors.textSecondary }]}>
            {canContinueActivePayment
              ? 'Complete your payment in Chapa checkout or verify its current status with our server.'
              : 'An earlier Chapa payment attempt is still awaiting confirmation and cannot be reopened from this device. Tap Verify Payment Status first before retrying.'}
          </Text>
          <PaymentDetailRow
            label="Active Tx Ref"
            value={activeDbPayment.tx_ref}
          />
          <PaymentDetailRow
            label="Amount Due"
            value={formatEtbPrice(detail.order.total_etb)}
            bold
          />

          <View style={styles.actionStack}>
            {canContinueActivePayment ? (
              <Pressable
                testID="payment-primary-button"
                onPress={() => void handleInitiateOrContinuePayment()}
                disabled={initiating || verifying}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  isDark && { backgroundColor: colors.secondaryAccent },
                  (initiating || verifying) && styles.btnDisabled,
                  pressed && styles.btnPressed,
                ]}>
                {initiating ? (
                  <ActivityIndicator color={Palette.surface} size="small" />
                ) : (
                  <Ionicons name="card-outline" size={18} color={Palette.surface} />
                )}
                <Text style={[styles.primaryBtnText, { color: Palette.surface }]}>
                  {initiating ? 'Opening Chapa...' : 'Continue Payment'}
                </Text>
              </Pressable>
            ) : null}

            <Pressable
              testID="payment-secondary-button"
              onPress={() => void verifyTxRef(activeDbPayment.tx_ref, { auto: false })}
              disabled={verifying || initiating}
              style={({ pressed }) => [
                styles.secondaryBtn,
                isDark && { backgroundColor: colors.backgroundElement, borderColor: colors.secondaryAccent },
                (verifying || initiating) && styles.btnDisabled,
                pressed && styles.btnPressed,
              ]}>
              {verifying ? (
                <ActivityIndicator color={colors.secondaryAccent} size="small" />
              ) : (
                <Ionicons
                  name="shield-checkmark-outline"
                  size={18}
                  color={colors.secondaryAccent}
                />
              )}
              <Text style={[styles.secondaryBtnText, isDark && { color: colors.secondaryAccent }]}>
                {verifying ? 'Verifying Payment...' : 'Verify Payment Status'}
              </Text>
            </Pressable>
          </View>
        </View>
      );
    }

    // State C: Previous attempt failed or cancelled, order still pending
    if (canRetryFailedPayment && latestDbPayment) {
      return (
        <View
          testID="payment-failed-banner"
          style={[
            styles.statusBanner,
            styles.failedBanner,
            isDark && { backgroundColor: colors.backgroundSelected, borderColor: errorColor },
          ]}>
          <View style={styles.bannerHeader}>
            <Ionicons name="alert-circle-outline" size={22} color={isDark ? errorColor : colors.accent} />
            <Text style={[styles.failedTitle, isDark && { color: errorColor }]}>
              {latestDbPayment.payment_status === 'cancelled'
                ? 'Previous Payment Cancelled'
                : 'Previous Payment Failed'}
            </Text>
          </View>
          <Text style={[styles.failedBody, isDark && { color: colors.textSecondary }]}>
            {latestDbPayment.failure_reason
              ? latestDbPayment.failure_reason
              : latestDbPayment.payment_status === 'cancelled'
                ? 'Your previous Chapa payment attempt was cancelled before completion.'
                : 'Your previous Chapa payment attempt did not succeed.'}
          </Text>
          <PaymentDetailRow
            label="Order Total"
            value={formatEtbPrice(detail.order.total_etb)}
            bold
          />
          <Pressable
            testID="payment-primary-button"
            onPress={() => void handleInitiateOrContinuePayment()}
            disabled={initiating || verifying}
            style={({ pressed }) => [
              styles.primaryBtn,
              isDark && { backgroundColor: colors.secondaryAccent },
              (initiating || verifying) && styles.btnDisabled,
              pressed && styles.btnPressed,
            ]}>
            {initiating ? (
              <ActivityIndicator color={Palette.surface} size="small" />
            ) : (
              <Ionicons name="refresh-outline" size={18} color={Palette.surface} />
            )}
            <Text style={[styles.primaryBtnText, { color: Palette.surface }]}>
              {initiating ? 'Preparing Chapa Checkout...' : 'Retry Payment'}
            </Text>
          </Pressable>
        </View>
      );
    }

    // State A: Pending order with zero payment attempts
    if (canPayNow) {
      return (
        <View
          testID="payment-pending-banner"
          style={[
            styles.statusBanner,
            styles.pendingBanner,
            isDark && { backgroundColor: colors.backgroundSelected, borderColor: colors.accent },
          ]}>
          <View style={styles.bannerHeader}>
            <Ionicons name="time-outline" size={22} color={colors.accent} />
            <Text style={[styles.pendingTitle, isDark && { color: colors.accent }]}>Payment Pending</Text>
          </View>
          <Text style={[styles.pendingBody, isDark && { color: colors.textSecondary }]}>
            No payment has been completed for this order yet. Pay securely with Chapa to confirm your order.
          </Text>
          <PaymentDetailRow
            label="Amount Due"
            value={formatEtbPrice(detail.order.total_etb)}
            bold
          />
          <View style={styles.actionStack}>
            <Pressable
              testID="payment-primary-button"
              onPress={() => void handleInitiateOrContinuePayment()}
              disabled={initiating || verifying}
              style={({ pressed }) => [
                styles.primaryBtn,
                isDark && { backgroundColor: colors.secondaryAccent },
                (initiating || verifying) && styles.btnDisabled,
                pressed && styles.btnPressed,
              ]}>
              {initiating ? (
                <ActivityIndicator color={Palette.surface} size="small" />
              ) : (
                <Ionicons name="card-outline" size={18} color={Palette.surface} />
              )}
              <Text style={[styles.primaryBtnText, { color: Palette.surface }]}>
                {initiating ? 'Starting Chapa Checkout...' : 'Pay Now'}
              </Text>
            </Pressable>

            {verifiableTxRef ? (
              <Pressable
                testID="payment-secondary-button"
                onPress={() => void verifyTxRef(verifiableTxRef, { auto: false })}
                disabled={verifying || initiating}
                style={({ pressed }) => [
                  styles.secondaryBtn,
                  isDark && { backgroundColor: colors.backgroundElement, borderColor: colors.secondaryAccent },
                  (verifying || initiating) && styles.btnDisabled,
                  pressed && styles.btnPressed,
                ]}>
                {verifying ? (
                  <ActivityIndicator color={colors.secondaryAccent} size="small" />
                ) : (
                  <Ionicons
                    name="shield-checkmark-outline"
                    size={18}
                    color={colors.secondaryAccent}
                  />
                )}
                <Text style={[styles.secondaryBtnText, isDark && { color: colors.secondaryAccent }]}>
                  {verifying ? 'Verifying Payment...' : 'Verify Payment Status'}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      );
    }

    return null;
  };

  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: colors.text }]}>Payment</Text>

      {renderPrimaryPaymentBanner()}

      {infoNotice ? (
        <View
          testID="payment-info-banner"
          style={[styles.infoBanner, { backgroundColor: colors.backgroundSelected, borderColor: colors.border }]}>
          <Ionicons name="information-circle-outline"
            size={18}
            color={colors.secondaryAccent}
          />
          <Text style={[styles.infoBannerText, { color: colors.secondaryAccent }]}>{infoNotice}</Text>
        </View>
      ) : null}

      {actionError ? (
        <View
          testID="payment-error-banner"
          style={[styles.errorBanner, { backgroundColor: colors.backgroundSelected, borderColor: isDark ? errorColor : colors.accent }]}>
          <Ionicons name="alert-circle-outline" size={18} color={isDark ? errorColor : colors.accent} />
          <Text style={[styles.errorBannerText, { color: errorColor }]}>{actionError}</Text>
        </View>
      ) : null}

      {detail.payments.length > 0 ? (
        <View style={styles.historyList}>
          {detail.payments.map((payment) => {
            const paymentMeta = getPaymentStatusMeta(
              payment.payment_status,
              payment.is_server_verified
            );
            const isRefundFlagged =
              Boolean(payment.requires_refund_review) ||
              (payment.payment_status === 'succeeded' &&
                detail.order.order_status === 'cancelled');

            return (
              <View
                key={payment.id}
                testID={`payment-history-card-${payment.id}`}
                style={[styles.historyCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
                <View style={styles.paymentTopRow}>
                  <Text style={[styles.paymentProvider, { color: colors.text }]}>
                    {humanizeCodeLabel(payment.provider)}
                  </Text>
                  <View
                    testID={`payment-status-pill-${payment.id}`}
                    style={[
                      styles.paymentPill,
                      {
                        backgroundColor: isDark
                          ? colors.backgroundSelected
                          : isRefundFlagged
                            ? '#FFEDD5'
                            : paymentMeta.bg,
                      },
                    ]}>
                    <Text
                      style={[
                        styles.paymentPillText,
                        {
                          color: isDark
                            ? isRefundFlagged
                              ? colors.accent
                              : getDarkPaymentToneColor(paymentMeta.tone)
                            : isRefundFlagged
                              ? '#9A3412'
                              : paymentMeta.text,
                        },
                      ]}>
                      {isRefundFlagged ? 'Refund Review' : paymentMeta.label}
                    </Text>
                  </View>
                </View>

                <PaymentDetailRow label="Transaction Ref" value={payment.tx_ref} />
                <PaymentDetailRow
                  label="Amount"
                  value={formatEtbPrice(payment.amount_etb)}
                  bold
                />
                {payment.is_server_verified && payment.provider_reference ? (
                  <PaymentDetailRow
                    label="Provider Ref"
                    value={payment.provider_reference}
                  />
                ) : null}
                {payment.is_server_verified && payment.verified_at ? (
                  <PaymentDetailRow
                    label="Verified On"
                    value={formatOrderDate(payment.verified_at, true)}
                  />
                ) : null}
                {payment.failure_reason ? (
                  <Text style={[styles.paymentFailure, isDark && { color: errorColor }]}>
                    Failure reason: {payment.failure_reason}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginTop: Spacing.lg,
    gap: Spacing.sm,
  },
  sectionTitle: {
    fontFamily: FontFamilies.headingSemiBold,
    fontSize: 18,
    color: Palette.charcoal,
  },
  statusBanner: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.md,
    gap: Spacing.sm,
    ...CardShadow,
  },
  pendingBanner: {
    backgroundColor: '#FFFBEB',
    borderColor: '#F3D695',
  },
  successBanner: {
    backgroundColor: '#F2FAF4',
    borderColor: '#B8DEC4',
  },
  failedBanner: {
    backgroundColor: '#FEF3F2',
    borderColor: '#FECDCA',
  },
  refundReviewBanner: {
    backgroundColor: '#FFF7ED',
    borderColor: '#FDBA74',
  },
  neutralBanner: {
    backgroundColor: Palette.surface,
    borderColor: Palette.border,
  },
  bannerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  pendingTitle: {
    flex: 1,
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15,
    color: '#8A5B14',
  },
  pendingBody: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 19,
    color: Palette.textSecondary,
  },
  successTitle: {
    flex: 1,
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15,
    color: Palette.forestGreen,
  },
  successBody: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 19,
    color: Palette.textSecondary,
  },
  failedTitle: {
    flex: 1,
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15,
    color: Palette.error,
  },
  failedBody: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 19,
    color: '#7A271A',
  },
  refundReviewTitle: {
    flex: 1,
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15,
    color: '#9A3412',
  },
  refundReviewBody: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 19,
    color: '#7C2D12',
  },
  refundReviewHint: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
    lineHeight: 17,
    color: '#9A3412',
  },
  cancelledTitle: {
    flex: 1,
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15,
    color: Palette.error,
  },
  neutralBody: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 19,
    color: Palette.textSecondary,
  },
  bannerMetaBox: {
    gap: 6,
    paddingTop: Spacing.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#C9E6D2',
  },
  actionStack: {
    gap: Spacing.xs,
    marginTop: Spacing.xs,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    backgroundColor: Palette.forestGreen,
    borderRadius: Radius.md,
    paddingVertical: 13,
    paddingHorizontal: Spacing.md,
  },
  primaryBtnText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: '#FFFFFF',
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.forestGreen,
    paddingVertical: 12,
    paddingHorizontal: Spacing.md,
  },
  secondaryBtnText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.forestGreen,
  },
  btnDisabled: {
    opacity: 0.6,
  },
  btnPressed: {
    opacity: 0.85,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.xs,
    backgroundColor: '#EEF6F1',
    borderColor: '#C6E0D0',
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: Spacing.sm,
  },
  infoBannerText: {
    flex: 1,
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 18,
    color: Palette.forestGreen,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.xs,
    backgroundColor: '#FEF3F2',
    borderColor: '#FECDCA',
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: Spacing.sm,
  },
  errorBannerText: {
    flex: 1,
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 18,
    color: Palette.error,
  },
  historyList: {
    gap: Spacing.sm,
  },
  historyCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.md,
    gap: 6,
    ...CardShadow,
  },
  paymentTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    marginBottom: 2,
  },
  paymentProvider: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.charcoal,
  },
  paymentPill: {
    borderRadius: Radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  paymentPillText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  detailLabel: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    color: Palette.textSecondary,
  },
  detailValue: {
    flex: 1,
    textAlign: 'right',
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    color: Palette.charcoal,
  },
  detailValueBold: {
    fontFamily: FontFamilies.bodySemiBold,
    color: Palette.charcoal,
  },
  paymentFailure: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
    lineHeight: 17,
    color: Palette.error,
    marginTop: 2,
  },
});
