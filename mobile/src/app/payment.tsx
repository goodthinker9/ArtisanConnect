import { Ionicons } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';
import { OrderStatusBadge } from '@/components/orders/OrderStatusBadge';
import {
  CardShadow,
  FontFamilies,
  MaxContentWidth,
  Palette,
  Radius,
  Spacing,
} from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';
import { formatEtbPrice } from '@/data/homeData';
import { ApiError, ApiNetworkError, ApiTimeoutError } from '@/lib/api';
import { formatOrderError, getCustomerOrder } from '@/services/ordersApi';
import {
  formatPaymentError,
  initiateOrderPayment,
  isValidPaymentTxRef,
  verifyOrderPayment,
} from '@/services/paymentsApi';
import { isValidUuid } from '@/services/productsApi';
import { CustomerOrderDetailResult, CustomerOrderPayment } from '@/types/order';
import { VerifyPaymentResult } from '@/types/payment';
import { generatePaymentIdempotencyKey } from '@/utils/idempotency';
import { formatOrderDate, getPaymentStatusMeta } from '@/utils/orderFormatting';
import {
  applyVerifyResultToOrderDetail,
  clearStoredPaymentAttempt,
  CONFIRMED_ORDER_STATUSES,
  isMatchingPaymentDeepLink,
  isValidHttpsCheckoutUrl,
  readStoredPaymentAttempt,
  resolveConfiguredHttpsReturnUrl,
  saveStoredPaymentAttempt,
} from '@/utils/paymentAttemptStorage';

interface SessionAttemptState {
  customerId: string;
  orderId: string;
  idempotencyKey: string;
  txRef: string | null;
  checkoutUrl: string | null;
  uncertain: boolean;
}

function pickParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export default function ChapaPaymentScreen() {
  const params = useLocalSearchParams<{
    orderId?: string | string[];
    created?: string | string[];
    ref?: string | string[];
  }>();

  const orderId = pickParam(params.orderId).trim();
  const justCreated = pickParam(params.created) === '1';
  const fallbackRef = pickParam(params.ref).trim();

  const { isAuthenticated, user, accessToken } = useAuth();
  const colors = useThemeColors();
  const { resolvedTheme } = useThemeContext();
  const isDark = resolvedTheme === 'dark';
  const errorColor = (colors as { error?: string }).error ?? Palette.error;
  const isGuest = !isAuthenticated || !user;
  const isNonCustomerRole = isAuthenticated && user !== null && user.role !== 'customer';
  const isActiveCustomer =
    isAuthenticated &&
    user?.role === 'customer' &&
    user?.account_status === 'active' &&
    Boolean(accessToken);
  const activeCustomerId = isActiveCustomer && user ? user.id : null;
  const isValidOrderId = isValidUuid(orderId);

  const [detail, setDetail] = useState<CustomerOrderDetailResult | null>(null);
  const [loadingOrder, setLoadingOrder] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [sessionAttempt, setSessionAttempt] = useState<SessionAttemptState | null>(null);
  const [verifyResult, setVerifyResult] = useState<VerifyPaymentResult | null>(null);

  const [initiating, setInitiating] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const epochRef = useRef(0);
  const ownerCustomerIdRef = useRef<string | null>(activeCustomerId);
  const accessTokenRef = useRef<string | null>(accessToken);
  const orderAbortRef = useRef<AbortController | null>(null);
  const paymentAbortRef = useRef<AbortController | null>(null);

  const initiatingRef = useRef(false);
  const verifyingRef = useRef(false);
  const browserOpenRef = useRef(false);
  const awaitingReturnVerifyTxRef = useRef<string | null>(null);
  const sessionAttemptRef = useRef<SessionAttemptState | null>(null);
  const appStateRef = useRef<string>(AppState.currentState ?? 'active');

  accessTokenRef.current = accessToken;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      orderAbortRef.current?.abort();
      paymentAbortRef.current?.abort();
    };
  }, []);

  const updateSessionAttempt = useCallback((next: SessionAttemptState | null) => {
    sessionAttemptRef.current = next;
    setSessionAttempt(next);
  }, []);

  const loadOrderDetail = useCallback(
    async (
      expectedCustomerId: string,
      targetOrderId: string,
      options?: { silent?: boolean }
    ): Promise<CustomerOrderDetailResult | null> => {
      const token = accessTokenRef.current;
      if (
        !token ||
        ownerCustomerIdRef.current !== expectedCustomerId ||
        !isValidUuid(targetOrderId)
      ) {
        return null;
      }

      orderAbortRef.current?.abort();
      const controller = new AbortController();
      orderAbortRef.current = controller;
      const capturedEpoch = epochRef.current;

      if (mountedRef.current && !options?.silent) {
        setLoadingOrder(true);
        setLoadError(null);
      }

      try {
        const result = await getCustomerOrder(token, targetOrderId, controller.signal);
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          epochRef.current !== capturedEpoch ||
          ownerCustomerIdRef.current !== expectedCustomerId
        ) {
          return null;
        }
        setDetail(result);
        setLoadError(null);
        return result;
      } catch (err) {
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          epochRef.current !== capturedEpoch ||
          ownerCustomerIdRef.current !== expectedCustomerId
        ) {
          return null;
        }
        if (!options?.silent) {
          setLoadError(formatOrderError(err));
        }
        return null;
      } finally {
        if (orderAbortRef.current === controller) {
          orderAbortRef.current = null;
        }
        if (
          mountedRef.current &&
          epochRef.current === capturedEpoch &&
          ownerCustomerIdRef.current === expectedCustomerId &&
          !options?.silent
        ) {
          setLoadingOrder(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    ownerCustomerIdRef.current = activeCustomerId;
    epochRef.current += 1;
    orderAbortRef.current?.abort();
    paymentAbortRef.current?.abort();
    initiatingRef.current = false;
    verifyingRef.current = false;
    browserOpenRef.current = false;
    awaitingReturnVerifyTxRef.current = null;
    sessionAttemptRef.current = null;

    setDetail(null);
    setLoadingOrder(false);
    setLoadError(null);
    setSessionAttempt(null);
    setVerifyResult(null);
    setInitiating(false);
    setVerifying(false);
    setActionError(null);
    setInfoNotice(null);

    if (!activeCustomerId || !isValidOrderId) {
      return;
    }

    const capturedEpoch = epochRef.current;
    void readStoredPaymentAttempt(activeCustomerId, orderId).then((stored) => {
      if (
        !mountedRef.current ||
        epochRef.current !== capturedEpoch ||
        ownerCustomerIdRef.current !== activeCustomerId ||
        !stored ||
        sessionAttemptRef.current
      ) {
        return;
      }
      updateSessionAttempt({
        customerId: stored.customerId,
        orderId: stored.orderId,
        idempotencyKey: stored.idempotencyKey,
        txRef: stored.txRef,
        checkoutUrl: null,
        uncertain: false,
      });
    });

    void loadOrderDetail(activeCustomerId, orderId, { silent: false });
  }, [activeCustomerId, isValidOrderId, loadOrderDetail, orderId, updateSessionAttempt]);

  const activeDbPayment = useMemo<CustomerOrderPayment | null>(() => {
    if (!detail) return null;
    return (
      detail.payments.find(
        (p) => p.payment_status === 'initiated' || p.payment_status === 'pending'
      ) ?? null
    );
  }, [detail]);

  const succeededDbPayment = useMemo<CustomerOrderPayment | null>(() => {
    if (!detail) return null;
    return detail.payments.find((p) => p.payment_status === 'succeeded') ?? null;
  }, [detail]);

  const latestDbPayment = useMemo<CustomerOrderPayment | null>(
    () => detail?.payments[0] ?? null,
    [detail]
  );

  const verifiableTxRef = useMemo<string | null>(() => {
    if (activeDbPayment && isValidPaymentTxRef(activeDbPayment.tx_ref)) {
      return activeDbPayment.tx_ref;
    }
    if (
      sessionAttempt &&
      sessionAttempt.orderId === orderId &&
      sessionAttempt.txRef &&
      isValidPaymentTxRef(sessionAttempt.txRef)
    ) {
      return sessionAttempt.txRef;
    }
    return null;
  }, [activeDbPayment, orderId, sessionAttempt]);

  const verifiableTxRefMutable = useRef<string | null>(null);
  verifiableTxRefMutable.current = verifiableTxRef;

  const verifyTxRef = useCallback(
    async (targetTxRef: string, options?: { auto?: boolean }) => {
      const customerId = ownerCustomerIdRef.current;
      const token = accessTokenRef.current;
      if (
        !customerId ||
        !token ||
        !isValidOrderId ||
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
        if (options?.auto) {
          setInfoNotice('Checking payment confirmation with Chapa...');
        } else {
          setInfoNotice(null);
        }
      }

      try {
        const result = await verifyOrderPayment(token, targetTxRef, controller.signal);
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          epochRef.current !== capturedEpoch ||
          ownerCustomerIdRef.current !== customerId
        ) {
          return;
        }

        setVerifyResult(result);
        setDetail((prev) => applyVerifyResultToOrderDetail(prev, result));

        if (result.payment_status === 'succeeded' && result.is_server_verified) {
          updateSessionAttempt(null);
          void clearStoredPaymentAttempt(customerId, orderId);
          setInfoNotice(
            result.requires_refund_review
              ? 'Payment was verified after order cancellation and flagged for refund review.'
              : 'Payment verified and order confirmed.'
          );
          await loadOrderDetail(customerId, orderId, { silent: true });
          return;
        }

        if (
          result.payment_status === 'failed' ||
          result.payment_status === 'cancelled'
        ) {
          // Rotate only after terminal failure/cancellation is authoritatively confirmed.
          updateSessionAttempt(null);
          void clearStoredPaymentAttempt(customerId, orderId);
          setInfoNotice(
            result.payment_status === 'cancelled'
              ? 'This payment attempt was cancelled. You can start a new Chapa payment attempt for this order.'
              : 'This payment attempt did not succeed. You can safely start a new Chapa payment attempt.'
          );
          await loadOrderDetail(customerId, orderId, { silent: true });
          return;
        }

        setInfoNotice(
          'Payment is still awaiting confirmation from Chapa. You can resume checkout or verify again shortly.'
        );
        await loadOrderDetail(customerId, orderId, { silent: true });
      } catch (err) {
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          epochRef.current !== capturedEpoch ||
          ownerCustomerIdRef.current !== customerId
        ) {
          return;
        }

        // Preserve any current session attempt key on uncertain/timeout/network failure.
        if (err instanceof ApiTimeoutError || err instanceof ApiNetworkError) {
          setActionError(
            'Could not confirm payment status right now. Your order is safe — tap Verify Payment Status to check again.'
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
    [isValidOrderId, loadOrderDetail, orderId, updateSessionAttempt]
  );

  const openCheckoutBrowser = useCallback(
    async (checkoutUrl: string, txRef: string, capturedEpoch: number) => {
      if (!isValidHttpsCheckoutUrl(checkoutUrl)) {
        setActionError('Received an invalid Chapa checkout link. Please verify status or try again.');
        return;
      }

      browserOpenRef.current = true;
      awaitingReturnVerifyTxRef.current = txRef;
      setActionError(null);
      setInfoNotice('Complete payment in Chapa, then return to verify confirmation.');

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

      if (!mountedRef.current || epochRef.current !== capturedEpoch) {
        return;
      }

      if (awaitingReturnVerifyTxRef.current === txRef) {
        await verifyTxRef(txRef, { auto: true });
      }
    },
    [verifyTxRef]
  );

  // Foreground AppState listener: if external browser closed/returned without resolving
  // openBrowserAsync first, trigger single-flight backend verification automatically.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      const prevState = appStateRef.current;
      appStateRef.current = nextState;

      if (
        prevState !== 'active' &&
        nextState === 'active' &&
        !browserOpenRef.current &&
        awaitingReturnVerifyTxRef.current
      ) {
        const pendingTx = awaitingReturnVerifyTxRef.current;
        void verifyTxRef(pendingTx, { auto: true });
      }
    });

    return () => {
      subscription.remove();
    };
  }, [verifyTxRef]);

  // Deep-link return listener (for standalone/dev builds). Never trusts redirect params;
  // only triggers server-side verification via verifyOrderPayment.
  useEffect(() => {
    if (!isValidOrderId) return;

    const handleIncomingUrl = (rawUrl: string | null | undefined) => {
      if (!rawUrl || !isMatchingPaymentDeepLink(rawUrl, orderId)) {
        return;
      }
      const targetTx =
        awaitingReturnVerifyTxRef.current ?? verifiableTxRefMutable.current;
      if (targetTx) {
        void verifyTxRef(targetTx, { auto: true });
      } else if (ownerCustomerIdRef.current) {
        void loadOrderDetail(ownerCustomerIdRef.current, orderId, { silent: true });
      }
    };

    void Linking.getInitialURL().then((initial) => handleIncomingUrl(initial));
    const linkingSub = Linking.addEventListener('url', (event) => {
      handleIncomingUrl(event.url);
    });

    return () => {
      linkingSub.remove();
    };
  }, [isValidOrderId, loadOrderDetail, orderId, verifyTxRef]);

  useFocusEffect(
    useCallback(() => {
      if (!browserOpenRef.current && awaitingReturnVerifyTxRef.current) {
        void verifyTxRef(awaitingReturnVerifyTxRef.current, { auto: true });
      }
      return undefined;
    }, [verifyTxRef])
  );

  const handlePayWithChapa = async () => {
    if (initiatingRef.current || verifyingRef.current || initiating || verifying) {
      return;
    }

    const customerId = ownerCustomerIdRef.current;
    const token = accessTokenRef.current;
    if (!customerId || !token || !detail) {
      setActionError('Please sign in with an active customer account to continue.');
      return;
    }

    if (detail.order.order_status !== 'pending' || succeededDbPayment) {
      setActionError('This order is not eligible for a new Chapa payment.');
      return;
    }

    // If an active attempt already exists in DB:
    // - If we hold its checkout_url in current session memory, reopen it without re-initiating.
    // - If we have the matching stored idempotencyKey for this active attempt, replay initiateOrderPayment
    //   so Chapa returns the recoverable checkout_url without minting a conflicting attempt.
    // - Otherwise, verify it first rather than minting a conflicting attempt.
    const currentSession = sessionAttemptRef.current;
    if (activeDbPayment) {
      if (
        currentSession &&
        currentSession.txRef === activeDbPayment.tx_ref &&
        currentSession.checkoutUrl &&
        isValidHttpsCheckoutUrl(currentSession.checkoutUrl)
      ) {
        await openCheckoutBrowser(
          currentSession.checkoutUrl,
          activeDbPayment.tx_ref,
          epochRef.current
        );
        return;
      }

      const matchesStoredActiveKey =
        Boolean(currentSession) &&
        currentSession?.orderId === orderId &&
        currentSession?.customerId === customerId &&
        (!currentSession?.txRef || currentSession.txRef === activeDbPayment.tx_ref);

      if (!matchesStoredActiveKey) {
        await verifyTxRef(activeDbPayment.tx_ref, { auto: false });
        return;
      }
    }

    // Reuse existing session attempt key ONLY when it does not belong to an already
    // failed/cancelled attempt (e.g., network timeout on an earlier call or in-memory link).
    const existingAttempt = sessionAttemptRef.current;
    const existingBelongsToTerminalDbAttempt = Boolean(
      existingAttempt?.txRef &&
        detail.payments.some(
          (payment) =>
            payment.tx_ref === existingAttempt.txRef &&
            (payment.payment_status === 'failed' ||
              payment.payment_status === 'cancelled' ||
              payment.payment_status === 'refunded')
        )
    );
    const reusableAttempt =
      existingAttempt &&
      existingAttempt.orderId === orderId &&
      existingAttempt.customerId === customerId &&
      !existingBelongsToTerminalDbAttempt
        ? existingAttempt
        : null;

    if (
      reusableAttempt &&
      reusableAttempt.txRef &&
      reusableAttempt.checkoutUrl &&
      isValidHttpsCheckoutUrl(reusableAttempt.checkoutUrl)
    ) {
      await openCheckoutBrowser(
        reusableAttempt.checkoutUrl,
        reusableAttempt.txRef,
        epochRef.current
      );
      return;
    }

    const idempotencyKey = reusableAttempt
      ? reusableAttempt.idempotencyKey
      : generatePaymentIdempotencyKey(customerId, orderId);

    updateSessionAttempt({
      customerId,
      orderId,
      idempotencyKey,
      txRef: reusableAttempt?.txRef ?? null,
      checkoutUrl: reusableAttempt?.checkoutUrl ?? null,
      uncertain: false,
    });
    void saveStoredPaymentAttempt({
      customerId,
      orderId,
      idempotencyKey,
      txRef: reusableAttempt?.txRef ?? null,
    });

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
        ownerCustomerIdRef.current !== customerId
      ) {
        return;
      }

      if (!isValidHttpsCheckoutUrl(initiated.checkout_url)) {
        updateSessionAttempt({
          customerId,
          orderId,
          idempotencyKey,
          txRef: initiated.tx_ref,
          checkoutUrl: null,
          uncertain: true,
        });
        void saveStoredPaymentAttempt({
          customerId,
          orderId,
          idempotencyKey,
          txRef: initiated.tx_ref,
        });
        setActionError('Chapa returned an invalid checkout URL. Please verify status or try again.');
        return;
      }

      updateSessionAttempt({
        customerId,
        orderId,
        idempotencyKey,
        txRef: initiated.tx_ref,
        checkoutUrl: initiated.checkout_url,
        uncertain: false,
      });
      void saveStoredPaymentAttempt({
        customerId,
        orderId,
        idempotencyKey,
        txRef: initiated.tx_ref,
      });

      void loadOrderDetail(customerId, orderId, { silent: true });
      await openCheckoutBrowser(initiated.checkout_url, initiated.tx_ref, capturedEpoch);
    } catch (err) {
      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        epochRef.current !== capturedEpoch ||
        ownerCustomerIdRef.current !== customerId
      ) {
        return;
      }

      if (err instanceof ApiTimeoutError || err instanceof ApiNetworkError) {
        // Retain exact same idempotencyKey so Retry is safe and idempotent.
        updateSessionAttempt({
          customerId,
          orderId,
          idempotencyKey,
          txRef: sessionAttemptRef.current?.txRef ?? null,
          checkoutUrl: sessionAttemptRef.current?.checkoutUrl ?? null,
          uncertain: true,
        });
        setActionError(
          'Payment initiation could not be confirmed due to a timeout or connection drop. Tap Retry safely — your payment attempt key is preserved.'
        );
        return;
      }

      if (err instanceof ApiError && err.code === 'ACTIVE_PAYMENT_EXISTS') {
        updateSessionAttempt(null);
        void clearStoredPaymentAttempt(customerId, orderId);
        await loadOrderDetail(customerId, orderId, { silent: true });
        setActionError(
          'An active payment attempt already exists for this order. Verify its status below before starting a new attempt.'
        );
        return;
      }

      if (err instanceof ApiError && err.code === 'PAYMENT_ATTEMPT_ENDED') {
        updateSessionAttempt(null);
        void clearStoredPaymentAttempt(customerId, orderId);
        await loadOrderDetail(customerId, orderId, { silent: true });
      }

      if (err instanceof ApiError && err.code === 'ORDER_ALREADY_PAID') {
        updateSessionAttempt(null);
        void clearStoredPaymentAttempt(customerId, orderId);
        await loadOrderDetail(customerId, orderId, { silent: true });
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

  const handleGoBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/orders');
    }
  };

  const openOrderDetails = () => {
    if (!isValidOrderId) {
      router.replace('/orders');
      return;
    }
    router.replace({
      pathname: '/order/[id]',
      params: { id: orderId },
    });
  };

  const isRefundReview = Boolean(
    verifyResult?.requires_refund_review ||
      succeededDbPayment?.requires_refund_review ||
      (succeededDbPayment && detail?.order.order_status === 'cancelled')
  );

  const isConfirmedPaid = Boolean(
    !isRefundReview &&
      detail &&
      detail.order.order_status !== 'cancelled' &&
      ((verifyResult?.payment_status === 'succeeded' &&
        verifyResult.is_server_verified &&
        !verifyResult.requires_refund_review &&
        (verifyResult.order_status === 'confirmed' ||
          CONFIRMED_ORDER_STATUSES.has(detail.order.order_status))) ||
        (succeededDbPayment?.is_server_verified === true &&
          CONFIRMED_ORDER_STATUSES.has(detail.order.order_status)))
  );

  const isOrderCancelledWithoutSuccess = Boolean(
    detail && detail.order.order_status === 'cancelled' && !succeededDbPayment && !isRefundReview
  );

  const isOrderIneligibleNonPending = Boolean(
    detail &&
      detail.order.order_status !== 'pending' &&
      !isConfirmedPaid &&
      !isRefundReview
  );

  const hasOrphanedActiveAttempt = Boolean(
    activeDbPayment &&
      (!sessionAttempt ||
        sessionAttempt.txRef !== activeDbPayment.tx_ref ||
        !sessionAttempt.checkoutUrl)
  );

  const hasReusableSessionCheckout = Boolean(
    sessionAttempt &&
      sessionAttempt.orderId === orderId &&
      sessionAttempt.txRef &&
      sessionAttempt.checkoutUrl &&
      isValidHttpsCheckoutUrl(sessionAttempt.checkoutUrl) &&
      (!latestDbPayment ||
        latestDbPayment.tx_ref === sessionAttempt.txRef ||
        activeDbPayment?.tx_ref === sessionAttempt.txRef)
  );

  const displayPaymentStatus =
    verifyResult?.payment_status ?? latestDbPayment?.payment_status ?? 'pending';
  const displayIsVerified =
    verifyResult?.is_server_verified ?? latestDbPayment?.is_server_verified ?? false;
  const paymentMeta = getPaymentStatusMeta(displayPaymentStatus, displayIsVerified);
  const darkPaymentPillText =
    paymentMeta.tone === 'paid'
      ? colors.secondaryAccent
      : paymentMeta.tone === 'pending'
        ? colors.accent
        : paymentMeta.tone === 'error'
          ? errorColor
          : colors.textSecondary;

  const canPayOrRetry = Boolean(
    detail &&
      detail.order.order_status === 'pending' &&
      !succeededDbPayment &&
      !isConfirmedPaid &&
      !isRefundReview &&
      !hasOrphanedActiveAttempt
  );

  const payButtonLabel = initiating
    ? 'Starting Chapa Checkout...'
    : hasReusableSessionCheckout
      ? 'Open Chapa Checkout Again'
      : sessionAttempt?.uncertain
        ? 'Retry Chapa Payment'
        : latestDbPayment &&
            (latestDbPayment.payment_status === 'failed' ||
              latestDbPayment.payment_status === 'cancelled')
          ? 'Retry Payment with Chapa'
          : 'Pay with Chapa';

  return (
    <SafeAreaView
      testID="payment-screen"
      style={[styles.safeArea, isDark && { backgroundColor: colors.background }]}
      edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Pressable
          testID="payment-back-button"
          onPress={handleGoBack}
          style={({ pressed }) => [
            styles.backButton,
            isDark && { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            pressed && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={21} color={isDark ? colors.text : Palette.charcoal} />
        </Pressable>

        <Text style={[styles.headerTitle, isDark && { color: colors.text }]} numberOfLines={1}>
          Chapa Payment
        </Text>

        {detail ? (
          <OrderStatusBadge status={detail.order.order_status} />
        ) : (
          <View style={styles.headerSpacer} />
        )}
      </View>
      <TibebAccentStrip />

      {isGuest ? (
        <View style={styles.centerWrapper}>
          <View
            testID="payment-state-card"
            style={[
              styles.stateCard,
              isDark && { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            ]}>
            <Ionicons name="lock-closed-outline" size={34} color={isDark ? colors.secondaryAccent : Palette.forestGreen} />
            <Text style={[styles.stateTitle, isDark && { color: colors.text }]}>Sign In Required</Text>
            <Text style={[styles.stateText, isDark && { color: colors.textSecondary }]}>
              Sign in with your customer account to complete or verify payment.
            </Text>
            <Pressable
              testID="payment-primary-button"
              onPress={() => router.replace('/login')}
              style={({ pressed }) => [
                styles.primaryButton,
                isDark && { backgroundColor: colors.accent },
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Sign In">
              <Text style={[styles.primaryButtonText, { color: Palette.surface }]}>Sign In</Text>
            </Pressable>
          </View>
        </View>
      ) : isNonCustomerRole ? (
        <View style={styles.centerWrapper}>
          <View
            testID="payment-state-card"
            style={[
              styles.stateCard,
              isDark && { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            ]}>
            <Ionicons name="person-circle-outline" size={34} color={isDark ? colors.secondaryAccent : Palette.forestGreen} />
            <Text style={[styles.stateTitle, isDark && { color: colors.text }]}>Customer Account Required</Text>
            <Text style={[styles.stateText, isDark && { color: colors.textSecondary }]}>
              Order payments are available for active customer accounts only.
            </Text>
            <Pressable
              testID="payment-primary-button"
              onPress={() => router.replace('/explore')}
              style={({ pressed }) => [
                styles.primaryButton,
                isDark && { backgroundColor: colors.accent },
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Browse Catalog">
              <Text style={[styles.primaryButtonText, { color: Palette.surface }]}>Browse Catalog</Text>
            </Pressable>
          </View>
        </View>
      ) : !isValidOrderId ? (
        <View style={styles.centerWrapper}>
          <View
            testID="payment-state-card"
            style={[
              styles.stateCard,
              isDark && { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            ]}>
            <Ionicons name="alert-circle-outline" size={34} color={isDark ? errorColor : Palette.error} />
            <Text style={[styles.stateTitle, isDark && { color: colors.text }]}>Invalid Payment Link</Text>
            <Text style={[styles.stateText, isDark && { color: colors.textSecondary }]}>
              The requested order identifier is not valid.
            </Text>
            <Pressable
              testID="payment-primary-button"
              onPress={() => router.replace('/orders')}
              style={({ pressed }) => [
                styles.primaryButton,
                isDark && { backgroundColor: colors.accent },
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Go to My Orders">
              <Text style={[styles.primaryButtonText, { color: Palette.surface }]}>Go to My Orders</Text>
            </Pressable>
          </View>
        </View>
      ) : loadingOrder && !detail ? (
        <View style={styles.centerWrapper}>
          <View
            testID="payment-state-card"
            style={[
              styles.stateCard,
              isDark && { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            ]}>
            <ActivityIndicator size="large" color={isDark ? colors.accent : Palette.terracotta} />
            <Text style={[styles.stateTitle, isDark && { color: colors.text }]}>Loading Order for Payment</Text>
            <Text style={[styles.stateText, isDark && { color: colors.textSecondary }]}>
              {fallbackRef
                ? `Retrieving authoritative total and payment eligibility for ${fallbackRef}...`
                : 'Retrieving authoritative order total and payment eligibility...'}
            </Text>
          </View>
        </View>
      ) : loadError && !detail ? (
        <View style={styles.centerWrapper}>
          <View
            testID="payment-state-card"
            style={[
              styles.stateCard,
              isDark && { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            ]}>
            <Ionicons name="cloud-offline-outline" size={34} color={isDark ? errorColor : Palette.error} />
            <Text style={[styles.stateTitle, isDark && { color: colors.text }]}>Could Not Load Order</Text>
            <Text style={[styles.stateText, isDark && { color: colors.textSecondary }]}>{loadError}</Text>
            <Pressable
              testID="payment-primary-button"
              onPress={() => {
                if (activeCustomerId) {
                  void loadOrderDetail(activeCustomerId, orderId, { silent: false });
                }
              }}
              style={({ pressed }) => [
                styles.primaryButton,
                isDark && { backgroundColor: colors.accent },
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Retry loading order">
              <Text style={[styles.primaryButtonText, { color: Palette.surface }]}>Retry</Text>
            </Pressable>
            <Pressable
              testID="payment-secondary-button"
              onPress={() => router.replace('/orders')}
              style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Go to My Orders">
              <Text style={[styles.secondaryButtonText, isDark && { color: colors.secondaryAccent }]}>Go to My Orders</Text>
            </Pressable>
          </View>
        </View>
      ) : detail ? (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}>
          <View style={styles.innerColumn}>
            {justCreated && !isConfirmedPaid && !isRefundReview ? (
              <View
                testID="payment-created-notice-card"
                style={[
                  styles.createdNoticeCard,
                  isDark && { backgroundColor: colors.backgroundSelected, borderColor: colors.secondaryAccent },
                ]}>
                <Ionicons
                  name="checkmark-circle-outline"
                  size={20}
                  color={isDark ? colors.secondaryAccent : Palette.forestGreenDark}
                />
                <Text style={[styles.createdNoticeText, isDark && { color: colors.secondaryAccent }]}>
                  Order {detail.order.order_reference} has been placed and is awaiting
                  Chapa payment confirmation.
                </Text>
              </View>
            ) : null}

            {/* Authoritative Order & Payment Summary */}
            <View
              testID="payment-summary-card"
              style={[
                styles.card,
                isDark && { backgroundColor: colors.backgroundElement, borderColor: colors.border },
              ]}>
              <View style={styles.summaryHeaderRow}>
                <View style={styles.summaryTitleBlock}>
                  <Text style={[styles.summaryLabel, isDark && { color: colors.textSecondary }]}>Order Reference</Text>
                  <Text style={[styles.orderReference, isDark && { color: colors.text }]}>{detail.order.order_reference}</Text>
                </View>

                <View
                  testID="payment-status-pill"
                  style={[
                    styles.paymentPill,
                    { backgroundColor: isDark ? colors.backgroundSelected : paymentMeta.bg },
                  ]}>
                  <Text
                    style={[
                      styles.paymentPillText,
                      { color: isDark ? darkPaymentPillText : paymentMeta.text },
                    ]}>
                    {paymentMeta.label}
                  </Text>
                </View>
              </View>

              <View
                testID="payment-summary-divider"
                style={[styles.divider, isDark && { backgroundColor: colors.border }]}
              />

              <View style={styles.amountRow}>
                <Text style={[styles.amountLabel, isDark && { color: colors.textSecondary }]}>Authoritative Total</Text>
                <Text style={[styles.amountValue, isDark && { color: colors.secondaryAccent }]}>
                  {formatEtbPrice(detail.order.total_etb)}
                </Text>
              </View>

              <View style={styles.metaRow}>
                <Text style={[styles.metaLabel, isDark && { color: colors.textSecondary }]}>Items</Text>
                <Text style={[styles.metaValue, isDark && { color: colors.text }]}>
                  {detail.order.total_quantity}{' '}
                  {detail.order.total_quantity === 1 ? 'unit' : 'units'}
                </Text>
              </View>

              {verifiableTxRef || latestDbPayment?.tx_ref ? (
                <View style={styles.metaRow}>
                  <Text style={[styles.metaLabel, isDark && { color: colors.textSecondary }]}>Transaction Ref</Text>
                  <Text style={[styles.metaValueMono, isDark && { color: colors.text }]}>
                    {verifiableTxRef ?? latestDbPayment?.tx_ref}
                  </Text>
                </View>
              ) : null}

              {(verifyResult?.provider_reference ??
              (succeededDbPayment?.is_server_verified
                ? succeededDbPayment.provider_reference
                : null)) ? (
                <View style={styles.metaRow}>
                  <Text style={[styles.metaLabel, isDark && { color: colors.textSecondary }]}>Chapa Ref</Text>
                  <Text style={[styles.metaValueMono, isDark && { color: colors.text }]}>
                    {verifyResult?.provider_reference ??
                      succeededDbPayment?.provider_reference}
                  </Text>
                </View>
              ) : null}
            </View>

            {/* Status / Outcome Card */}
            {isRefundReview ? (
              <View
                testID="payment-refund-card"
                style={[
                  styles.refundCard,
                  isDark && { backgroundColor: colors.backgroundSelected, borderColor: colors.accent },
                ]}>
                <View style={styles.outcomeHeader}>
                  <Ionicons name="alert-circle-outline" size={24} color={isDark ? colors.accent : '#8A5B14'} />
                  <Text style={[styles.refundTitle, isDark && { color: colors.accent }]}>
                    Payment Received — Refund Review Required
                  </Text>
                </View>
                <Text style={[styles.refundBody, isDark && { color: colors.textSecondary }]}>
                  Server verification confirmed payment succeeded after this order was
                  cancelled. The order remains cancelled and has been flagged for refund
                  review; no refund has been completed automatically yet.
                </Text>
                {verifyResult?.refund_review_reason ? (
                  <Text style={[styles.refundReason, isDark && { color: colors.accent }]}>
                    Reason: {verifyResult.refund_review_reason}
                  </Text>
                ) : null}
              </View>
            ) : isConfirmedPaid ? (
              <View
                testID="payment-success-card"
                style={[
                  styles.successCard,
                  isDark && { backgroundColor: colors.backgroundSelected, borderColor: colors.secondaryAccent },
                ]}>
                <View style={styles.outcomeHeader}>
                  <Ionicons
                    name="shield-checkmark-outline"
                    size={24}
                    color={isDark ? colors.secondaryAccent : Palette.forestGreenDark}
                  />
                  <Text style={[styles.successTitle, isDark && { color: colors.secondaryAccent }]}>Payment Verified & Confirmed</Text>
                </View>
                <Text style={[styles.successBody, isDark && { color: colors.textSecondary }]}>
                  Chapa confirmed your payment on the server and your order is now{' '}
                  {detail.order.order_status}.
                </Text>
                {(verifyResult?.verified_at ?? succeededDbPayment?.verified_at) ? (
                  <Text style={[styles.successMeta, isDark && { color: colors.secondaryAccent }]}>
                    Verified on{' '}
                    {formatOrderDate(
                      (verifyResult?.verified_at ?? succeededDbPayment?.verified_at)!,
                      true
                    )}
                  </Text>
                ) : null}
              </View>
            ) : isOrderIneligibleNonPending ? (
              <View
                testID="payment-warning-card"
                style={[
                  styles.warningCard,
                  isDark && { backgroundColor: colors.backgroundSelected, borderColor: errorColor },
                ]}>
                <View style={styles.outcomeHeader}>
                  <Ionicons name="close-circle-outline" size={22} color={isDark ? errorColor : Palette.error} />
                  <Text style={[styles.warningTitle, isDark && { color: errorColor }]}>
                    {isOrderCancelledWithoutSuccess
                      ? 'Order Cancelled'
                      : 'Order Not Eligible for Payment'}
                  </Text>
                </View>
                <Text style={[styles.warningBody, isDark && { color: colors.textSecondary }]}>
                  This order is currently in {detail.order.order_status} status and
                  cannot accept a new payment.
                </Text>
              </View>
            ) : hasOrphanedActiveAttempt ? (
              <View
                testID="payment-refund-card"
                style={[
                  styles.refundCard,
                  isDark && { backgroundColor: colors.backgroundSelected, borderColor: colors.accent },
                ]}>
                <View style={styles.outcomeHeader}>
                  <Ionicons name="time-outline" size={22} color={isDark ? colors.accent : '#8A5B14'} />
                  <Text style={[styles.refundTitle, isDark && { color: colors.accent }]}>
                    Active Payment Attempt Awaiting Verification
                  </Text>
                </View>
                <Text style={[styles.refundBody, isDark && { color: colors.textSecondary }]}>
                  An earlier payment attempt ({activeDbPayment?.tx_ref}) is still open for
                  this order, and its hosted checkout URL cannot be restored after leaving
                  that session. Verify its status with Chapa first — if it failed or was
                  cancelled, you can immediately start a new attempt.
                </Text>
              </View>
            ) : latestDbPayment &&
              (latestDbPayment.payment_status === 'failed' ||
                latestDbPayment.payment_status === 'cancelled') &&
              !hasReusableSessionCheckout ? (
              <View
                testID="payment-warning-card"
                style={[
                  styles.warningCard,
                  isDark && { backgroundColor: colors.backgroundSelected, borderColor: errorColor },
                ]}>
                <View style={styles.outcomeHeader}>
                  <Ionicons name="alert-circle-outline" size={22} color={isDark ? errorColor : Palette.error} />
                  <Text style={[styles.warningTitle, isDark && { color: errorColor }]}>
                    {latestDbPayment.payment_status === 'cancelled'
                      ? 'Previous Payment Cancelled'
                      : 'Previous Payment Failed'}
                  </Text>
                </View>
                <Text style={[styles.warningBody, isDark && { color: colors.textSecondary }]}>
                  {latestDbPayment.failure_reason ||
                    'Your previous Chapa attempt did not complete. Your order is still saved as pending and you can retry safely below.'}
                </Text>
              </View>
            ) : null}

            {infoNotice && !isConfirmedPaid && !isRefundReview ? (
              <View
                testID="payment-info-banner"
                style={[
                  styles.infoBanner,
                  isDark && { backgroundColor: colors.backgroundSelected, borderColor: colors.secondaryAccent },
                ]}>
                <Ionicons
                  name="information-circle-outline"
                  size={18}
                  color={isDark ? colors.secondaryAccent : Palette.forestGreen}
                />
                <Text style={[styles.infoBannerText, isDark && { color: colors.secondaryAccent }]}>{infoNotice}</Text>
              </View>
            ) : null}

            {actionError ? (
              <View
                testID="payment-error-banner"
                style={[
                  styles.errorBanner,
                  isDark && { backgroundColor: colors.backgroundSelected, borderColor: errorColor },
                ]}>
                <Ionicons name="alert-circle-outline" size={18} color={isDark ? errorColor : Palette.error} />
                <Text style={[styles.errorBannerText, isDark && { color: errorColor }]}>{actionError}</Text>
              </View>
            ) : null}

            {/* Primary Payment & Verification Actions */}
            <View style={styles.actionsCard}>
              {canPayOrRetry ? (
                <Pressable
                  testID="payment-primary-button"
                  onPress={() => void handlePayWithChapa()}
                  disabled={initiating || verifying}
                  style={({ pressed }) => [
                    styles.primaryButton,
                    isDark && { backgroundColor: colors.accent },
                    (initiating || verifying) && styles.buttonDisabled,
                    pressed && !initiating && !verifying && styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: initiating || verifying, busy: initiating }}
                  accessibilityLabel={payButtonLabel}>
                  {initiating ? (
                    <ActivityIndicator size="small" color={Palette.surface} />
                  ) : (
                    <>
                      <Ionicons name="card-outline" size={18} color={Palette.surface} />
                      <Text style={[styles.primaryButtonText, { color: Palette.surface }]}>{payButtonLabel}</Text>
                    </>
                  )}
                </Pressable>
              ) : null}

              {verifiableTxRef && !isConfirmedPaid && !isRefundReview ? (
                <Pressable
                  testID="payment-verify-button"
                  onPress={() => void verifyTxRef(verifiableTxRef, { auto: false })}
                  disabled={verifying || initiating}
                  style={({ pressed }) => [
                    styles.verifyButton,
                    isDark && { backgroundColor: colors.backgroundElement, borderColor: colors.secondaryAccent },
                    (verifying || initiating) && styles.buttonDisabled,
                    pressed && !verifying && !initiating && styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: verifying || initiating, busy: verifying }}
                  accessibilityLabel="Verify Payment Status">
                  {verifying ? (
                    <ActivityIndicator size="small" color={isDark ? colors.secondaryAccent : Palette.forestGreen} />
                  ) : (
                    <>
                      <Ionicons
                        name="refresh-circle-outline"
                        size={18}
                        color={isDark ? colors.secondaryAccent : Palette.forestGreen}
                      />
                      <Text style={[styles.verifyButtonText, isDark && { color: colors.secondaryAccent }]}>Verify Payment Status</Text>
                    </>
                  )}
                </Pressable>
              ) : null}

              <Pressable
                onPress={openOrderDetails}
                style={({ pressed }) => [
                  isConfirmedPaid || isRefundReview || isOrderIneligibleNonPending
                    ? [styles.primaryButton, isDark && { backgroundColor: colors.accent }]
                    : styles.secondaryButton,
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="View Order Details">
                <Text
                  style={
                    isConfirmedPaid || isRefundReview || isOrderIneligibleNonPending
                      ? [styles.primaryButtonText, { color: Palette.surface }]
                      : [styles.secondaryButtonText, isDark && { color: colors.secondaryAccent }]
                  }>
                  View Order Details
                </Text>
              </Pressable>

              <Pressable
                testID="payment-secondary-button"
                onPress={() => router.replace('/orders')}
                style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel="View My Orders">
                <Text style={[styles.secondaryButtonText, isDark && { color: colors.secondaryAccent }]}>View My Orders</Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      ) : null}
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
    fontSize: 20,
    color: Palette.charcoal,
    textAlign: 'center',
  },
  headerSpacer: {
    width: 40,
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
  createdNoticeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Palette.forestGreenSoft,
    borderWidth: 1,
    borderColor: Palette.forestGreen,
    borderRadius: Radius.md,
    padding: Spacing.md,
  },
  createdNoticeText: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    lineHeight: 18,
    color: Palette.forestGreenDark,
  },
  card: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.lg,
    gap: Spacing.sm,
    ...CardShadow,
  },
  summaryHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  summaryTitleBlock: {
    flex: 1,
    gap: 2,
  },
  summaryLabel: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    color: Palette.textSecondary,
  },
  orderReference: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 18,
    color: Palette.charcoal,
  },
  paymentPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
  },
  paymentPillText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11.5,
  },
  divider: {
    height: 1,
    backgroundColor: Palette.border,
    marginVertical: Spacing.xs,
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  amountLabel: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 14,
    color: Palette.textSecondary,
  },
  amountValue: {
    fontFamily: FontFamilies.bodyBold,
    fontSize: 18,
    color: Palette.forestGreen,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  metaLabel: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
    color: Palette.textSecondary,
  },
  metaValue: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12.5,
    color: Palette.charcoal,
  },
  metaValueMono: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12,
    color: Palette.charcoal,
  },
  outcomeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  successCard: {
    backgroundColor: Palette.forestGreenSoft,
    borderWidth: 1,
    borderColor: Palette.forestGreen,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    gap: Spacing.xs,
  },
  successTitle: {
    flex: 1,
    fontFamily: FontFamilies.headingBold,
    fontSize: 17,
    color: Palette.forestGreenDark,
  },
  successBody: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    lineHeight: 20,
    color: Palette.forestGreenDark,
  },
  successMeta: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
    color: Palette.forestGreen,
  },
  refundCard: {
    backgroundColor: '#F7EEDB',
    borderWidth: 1,
    borderColor: Palette.gold,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    gap: Spacing.xs,
  },
  refundTitle: {
    flex: 1,
    fontFamily: FontFamilies.headingBold,
    fontSize: 16,
    color: '#8A5B14',
  },
  refundBody: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 19,
    color: '#6E4810',
  },
  refundReason: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12.5,
    color: '#6E4810',
  },
  warningCard: {
    backgroundColor: '#FBEAEA',
    borderWidth: 1,
    borderColor: Palette.error,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    gap: Spacing.xs,
  },
  warningTitle: {
    flex: 1,
    fontFamily: FontFamilies.headingBold,
    fontSize: 16,
    color: Palette.error,
  },
  warningBody: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 19,
    color: Palette.charcoal,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Palette.forestGreenSoft,
    borderWidth: 1,
    borderColor: Palette.forestGreen,
    borderRadius: Radius.md,
    padding: Spacing.md,
  },
  infoBannerText: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    lineHeight: 18,
    color: Palette.forestGreenDark,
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
    fontSize: 12.5,
    lineHeight: 18,
    color: Palette.error,
  },
  actionsCard: {
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    backgroundColor: Palette.terracotta,
    paddingHorizontal: Spacing.xl,
    paddingVertical: 14,
    borderRadius: Radius.pill,
    width: '100%',
  },
  primaryButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15,
    color: Palette.surface,
  },
  verifyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    backgroundColor: Palette.surface,
    borderWidth: 1.5,
    borderColor: Palette.forestGreen,
    paddingHorizontal: Spacing.xl,
    paddingVertical: 13,
    borderRadius: Radius.pill,
    width: '100%',
  },
  verifyButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14.5,
    color: Palette.forestGreen,
  },
  secondaryButton: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.lg,
    paddingVertical: 10,
  },
  secondaryButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.forestGreen,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  pressed: {
    opacity: 0.85,
  },
});
