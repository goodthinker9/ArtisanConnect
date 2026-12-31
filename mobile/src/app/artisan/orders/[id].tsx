import { Ionicons } from '@expo/vector-icons';
import { Href, router, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SafeImage } from '@/components/home/SafeImage';
import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';
import { OrderStatusBadge } from '@/components/orders/OrderStatusBadge';
import { AuthButton } from '@/components/auth/AuthButton';
import {
  CardShadow,
  FontFamilies,
  MaxContentWidth,
  Palette,
  Radius,
  Spacing,
} from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';
import { useThemeColors } from '@/context/ThemeContext';
import { formatEtbPrice } from '@/data/homeData';
import { ApiError, ApiNetworkError } from '@/lib/api';
import {
  acceptArtisanFulfillment,
  getArtisanOrder,
  markArtisanFulfillmentReady,
  prepareArtisanFulfillment,
  rejectArtisanFulfillment,
} from '@/services/artisanOrdersApi';
import { isEligibleArtisanShopUser } from '@/services/artisanProductsApi';
import { isValidUuid } from '@/services/productsApi';
import {
  ArtisanDeliveryTrackingEvent,
  ArtisanFulfillmentEvent,
  ArtisanOrderDetail,
  ArtisanOrderItem,
} from '@/types/artisanOrder';
import {
  formatOrderDate,
  formatVariationEntries,
  humanizeCodeLabel,
} from '@/utils/orderFormatting';

type FulfillmentAction = 'accept' | 'prepare' | 'ready' | 'reject';

function pickParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

function formatDetailError(error: unknown, fallback: string): string {
  if (error instanceof ApiNetworkError) {
    return 'Could not reach the ArtisanConnect server. Check your connection and try again.';
  }
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return 'Your session has expired. Sign in again and retry.';
    }
    if (error.status === 403) {
      return error.message || 'An active approved artisan account is required.';
    }
    if (error.status === 404) {
      return 'This order was not found in your artisan orders.';
    }
    return error.message || fallback;
  }
  return fallback;
}

function isValidImageUrl(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function fulfillmentStatusColor(
  status: string,
  colors: ReturnType<typeof useThemeColors>
): { bg: string; text: string } {
  const normalized = status.trim().toLowerCase();
  if (normalized === 'rejected' || normalized === 'cancelled') {
    return { bg: colors.backgroundSelected, text: (colors as { error?: string }).error ?? Palette.error };
  }
  if (normalized === 'fulfilled') {
    return { bg: colors.secondaryAccent, text: colors.backgroundElement };
  }
  if (normalized === 'ready_for_shipment') {
    return { bg: colors.backgroundSelected, text: colors.secondaryAccent };
  }
  return { bg: colors.backgroundElement, text: colors.text };
}

export default function ArtisanOrderDetailScreen() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const orderId = pickParam(params.id).trim();
  const isValidOrderId = isValidUuid(orderId);

  const { isAuthenticated, user, artisanProfile, accessToken } = useAuth();
  const isShopEligible = isEligibleArtisanShopUser(user, artisanProfile);

  const colors = useThemeColors();
  const errorColor = (colors as { error?: string }).error ?? Palette.error;

  const mountedRef = useRef(true);
  const epochRef = useRef(0);
  const loadSeqRef = useRef(0);
  const loadingRef = useRef(false);
  const refreshingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const accessTokenRef = useRef<string | null>(accessToken);
  accessTokenRef.current = accessToken;

  const [detail, setDetail] = useState<ArtisanOrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [itemBusy, setItemBusy] = useState<Record<string, FulfillmentAction>>({});
  const [acceptDialogItemId, setAcceptDialogItemId] = useState<string | null>(null);
  const [prepareDialogItemId, setPrepareDialogItemId] = useState<string | null>(null);
  const [readyDialogItemId, setReadyDialogItemId] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [rejectDialog, setRejectDialog] = useState<{
    itemId: string;
    reason: string;
    notes: string;
    reasonTouched: boolean;
    notesTouched: boolean;
    submitting: boolean;
    error: string | null;
  } | null>(null);
  const idempotencyKeysRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      router.replace('/login');
    }
  }, [isAuthenticated]);

  const loadDetail = useCallback(
    async (
      targetOrderId: string,
      options?: { isRefresh?: boolean }
    ) => {
      const token = accessTokenRef.current;
      if (!isShopEligible || !isValidUuid(targetOrderId)) {
        return;
      }
      if (!token) {
        if (mountedRef.current) {
          setLoading(false);
          setRefreshing(false);
          setError('Your session is not available. Sign in again and retry.');
        }
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const capturedEpoch = epochRef.current;

      if (mountedRef.current) {
        setError(null);
        if (options?.isRefresh) {
          setRefreshing(true);
        } else {
          setLoading(true);
        }
      }

      if (options?.isRefresh) {
        refreshingRef.current = true;
      } else {
        loadingRef.current = true;
      }

      const seq = ++loadSeqRef.current;

      try {
        const result = await getArtisanOrder(token, targetOrderId, controller.signal);
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          epochRef.current !== capturedEpoch
        ) {
          return;
        }
        setDetail(result);
        setError(null);
      } catch (err) {
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          epochRef.current !== capturedEpoch
        ) {
          return;
        }
        setError(formatDetailError(err, 'Could not load order details. Retry.'));
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
        if (options?.isRefresh) {
          refreshingRef.current = false;
        } else {
          loadingRef.current = false;
        }
        if (
          mountedRef.current &&
          epochRef.current === capturedEpoch
        ) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [isShopEligible]
  );

  useEffect(() => {
    epochRef.current += 1;
    abortRef.current?.abort();
    setDetail(null);
    setError(null);
    setRefreshing(false);

    if (!isAuthenticated || !isShopEligible || !isValidOrderId) {
      setLoading(false);
      return;
    }
    setLoading(true);

    void loadDetail(orderId, { isRefresh: false });
  }, [isAuthenticated, isShopEligible, isValidOrderId, loadDetail, orderId]);

  const handleGoBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/artisan/orders' as Href);
    }
  };

  const handleRetry = () => {
    if (isValidOrderId) {
      void loadDetail(orderId, { isRefresh: false });
    }
  };

  const handleRefresh = () => {
    if (isValidOrderId) {
      void loadDetail(orderId, { isRefresh: true });
    }
  };

  const anyItemBusy = Object.keys(itemBusy).length > 0;

  const generateFulfillmentIdempotencyKey = useCallback(
    (itemId: string, action: FulfillmentAction): string => {
      const cryptoObj =
        typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
      let randomPart = '';
      if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
        const bytes = new Uint8Array(8);
        cryptoObj.getRandomValues(bytes);
        randomPart = Array.from(bytes, (b) =>
          b.toString(16).padStart(2, '0')
        ).join('');
      } else {
        randomPart =
          Math.random().toString(36).slice(2, 10) +
          Math.random().toString(36).slice(2, 10);
      }
      const key = `af-${(user?.id ?? 'user')
        .replace(/[^a-z0-9]/gi, '')
        .slice(0, 8)}-${orderId
        .replace(/[^a-z0-9]/gi, '')
        .slice(0, 8)}-${itemId
        .replace(/[^a-z0-9]/gi, '')
        .slice(0, 8)}-${action}-${Date.now().toString(36)}-${randomPart}`;
      return key.slice(0, 128);
    },
    [orderId, user?.id]
  );

  const getIdempotencyKey = useCallback(
    (itemId: string, action: FulfillmentAction): string => {
      const mapKey = `${itemId}:${action}`;
      const existing = idempotencyKeysRef.current.get(mapKey);
      if (existing) {
        return existing;
      }
      const next = generateFulfillmentIdempotencyKey(itemId, action);
      idempotencyKeysRef.current.set(mapKey, next);
      return next;
    },
    [generateFulfillmentIdempotencyKey]
  );

  const clearIdempotencyKey = useCallback(
    (itemId: string, action: FulfillmentAction) => {
      idempotencyKeysRef.current.delete(`${itemId}:${action}`);
    },
    []
  );

  const runSimpleTransition = useCallback(
    async (
      itemId: string,
      action: 'accept' | 'prepare' | 'ready',
      apiCall: (
        token: string,
        key: string
      ) => Promise<unknown>
    ) => {
      const token = accessTokenRef.current;
      if (!token || itemBusy[itemId]) {
        return;
      }

      setItemBusy((prev) => ({ ...prev, [itemId]: action }));
      setActionMessage(null);
      const key = getIdempotencyKey(itemId, action);

      try {
        await apiCall(token, key);
        if (!mountedRef.current) {
          return;
        }
        clearIdempotencyKey(itemId, action);
        const successText =
          action === 'accept'
            ? 'Item accepted.'
            : action === 'prepare'
              ? 'Item marked as preparing.'
              : 'Item marked ready for shipment.';
        setActionMessage({ type: 'success', text: successText });
        await loadDetail(orderId, { isRefresh: true });
      } catch (err) {
        if (!mountedRef.current) {
          return;
        }
        setActionMessage({
          type: 'error',
          text: formatDetailError(err, 'Could not update this item. Try again.'),
        });
      } finally {
        if (mountedRef.current) {
          setItemBusy((prev) => {
            const next = { ...prev };
            delete next[itemId];
            return next;
          });
        }
      }
    },
    [clearIdempotencyKey, getIdempotencyKey, itemBusy, loadDetail, orderId]
  );

  const handleAccept = useCallback(
    (itemId: string) => {
      if (itemBusy[itemId]) {
        return;
      }
      setAcceptDialogItemId(itemId);
    },
    [itemBusy]
  );

  const closeAcceptDialog = useCallback(() => {
    if (acceptDialogItemId && itemBusy[acceptDialogItemId] === 'accept') {
      return;
    }
    setAcceptDialogItemId(null);
  }, [acceptDialogItemId, itemBusy]);

  const confirmAccept = useCallback(() => {
    if (!acceptDialogItemId || itemBusy[acceptDialogItemId]) {
      return;
    }
    const itemId = acceptDialogItemId;
    void runSimpleTransition(itemId, 'accept', (token, key) =>
      acceptArtisanFulfillment(token, orderId, itemId, {
        idempotency_key: key,
      })
    ).then(() => {
      setAcceptDialogItemId(null);
    });
  }, [acceptDialogItemId, itemBusy, orderId, runSimpleTransition]);

  const handlePrepare = useCallback(
    (itemId: string) => {
      if (itemBusy[itemId]) {
        return;
      }
      setPrepareDialogItemId(itemId);
    },
    [itemBusy]
  );

  const closePrepareDialog = useCallback(() => {
    if (prepareDialogItemId && itemBusy[prepareDialogItemId] === 'prepare') {
      return;
    }
    setPrepareDialogItemId(null);
  }, [prepareDialogItemId, itemBusy]);

  const confirmPrepare = useCallback(() => {
    if (!prepareDialogItemId || itemBusy[prepareDialogItemId]) {
      return;
    }
    const itemId = prepareDialogItemId;
    void runSimpleTransition(itemId, 'prepare', (token, key) =>
      prepareArtisanFulfillment(token, orderId, itemId, {
        idempotency_key: key,
      })
    ).then(() => {
      setPrepareDialogItemId(null);
    });
  }, [prepareDialogItemId, itemBusy, orderId, runSimpleTransition]);

  const handleReady = useCallback(
    (itemId: string) => {
      if (itemBusy[itemId]) {
        return;
      }
      setReadyDialogItemId(itemId);
    },
    [itemBusy]
  );

  const closeReadyDialog = useCallback(() => {
    if (readyDialogItemId && itemBusy[readyDialogItemId] === 'ready') {
      return;
    }
    setReadyDialogItemId(null);
  }, [readyDialogItemId, itemBusy]);

  const confirmReady = useCallback(() => {
    if (!readyDialogItemId || itemBusy[readyDialogItemId]) {
      return;
    }
    const itemId = readyDialogItemId;
    void runSimpleTransition(itemId, 'ready', (token, key) =>
      markArtisanFulfillmentReady(token, orderId, itemId, {
        idempotency_key: key,
      })
    ).then(() => {
      setReadyDialogItemId(null);
    });
  }, [readyDialogItemId, itemBusy, orderId, runSimpleTransition]);

  const openRejectDialog = useCallback(
    (itemId: string) => {
      if (itemBusy[itemId]) {
        return;
      }
      setRejectDialog({
        itemId,
        reason: '',
        notes: '',
        reasonTouched: false,
        notesTouched: false,
        submitting: false,
        error: null,
      });
    },
    [itemBusy]
  );

  const closeRejectDialog = useCallback(() => {
    if (rejectDialog?.submitting) {
      return;
    }
    setRejectDialog(null);
  }, [rejectDialog?.submitting]);

  const submitRejectDialog = useCallback(async () => {
    if (!rejectDialog || rejectDialog.submitting) {
      return;
    }
    const itemId = rejectDialog.itemId;
    if (itemBusy[itemId]) {
      return;
    }
    const reason = rejectDialog.reason.trim();
    const notes = rejectDialog.notes.trim();
    const reasonError =
      reason.length < 3
        ? 'Rejection reason must be at least 3 characters.'
        : reason.length > 500
          ? 'Rejection reason cannot exceed 500 characters.'
          : null;
    const notesError =
      notes.length > 500 ? 'Notes cannot exceed 500 characters.' : null;

    if (reasonError || notesError) {
      setRejectDialog((prev) =>
        prev
          ? {
              ...prev,
              reasonTouched: true,
              notesTouched: true,
              error: reasonError || notesError,
            }
          : prev
      );
      return;
    }

    const token = accessTokenRef.current;
    if (!token) {
      setRejectDialog((prev) =>
        prev
          ? {
              ...prev,
              error: 'Your session is not available. Sign in again and retry.',
            }
          : prev
      );
      return;
    }

    setItemBusy((prev) => ({ ...prev, [itemId]: 'reject' }));
    setRejectDialog((prev) =>
      prev ? { ...prev, submitting: true, error: null } : prev
    );
    setActionMessage(null);
    const key = getIdempotencyKey(itemId, 'reject');

    try {
      await rejectArtisanFulfillment(token, orderId, itemId, {
        reason,
        notes: notes.length > 0 ? notes : null,
        idempotency_key: key,
      });
      if (!mountedRef.current) {
        return;
      }
      clearIdempotencyKey(itemId, 'reject');
      setRejectDialog(null);
      setActionMessage({ type: 'success', text: 'Item rejected.' });
      await loadDetail(orderId, { isRefresh: true });
    } catch (err) {
      if (!mountedRef.current) {
        return;
      }
      setRejectDialog((prev) =>
        prev
          ? {
              ...prev,
              submitting: false,
              error: formatDetailError(
                err,
                'Could not reject this item. Try again.'
              ),
            }
          : prev
      );
    } finally {
      if (mountedRef.current) {
        setItemBusy((prev) => {
          const next = { ...prev };
          delete next[itemId];
          return next;
        });
      }
    }
  }, [
    clearIdempotencyKey,
    getIdempotencyKey,
    itemBusy,
    loadDetail,
    orderId,
    rejectDialog,
  ]);


  if (!isAuthenticated) {
    return null;
  }

  if (!isShopEligible) {
    return (
      <SafeAreaView
        testID="artisan-order-detail-screen"
        style={[styles.safeArea, { backgroundColor: colors.background }]}
        edges={['top']}>
        <View style={[styles.topBar, { backgroundColor: colors.background }]}>
          <Pressable
            onPress={handleGoBack}
            style={({ pressed }) => [
              styles.iconButton,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Go back">
            <Ionicons name="chevron-back" size={22} color={colors.text} />
          </Pressable>
          <Text style={[styles.topBarTitle, { color: colors.text }]}>
            Order Details
          </Text>
          <View style={styles.iconSpacer} />
        </View>
        <View style={styles.centeredWrapper}>
          <View
            style={[
              styles.stateCard,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            ]}>
            <Ionicons name="shield-outline" size={32} color={colors.accent} />
            <Text style={[styles.stateTitle, { color: colors.text }]}>
              Approved Artisan Access Required
            </Text>
            <Text style={[styles.stateBody, { color: colors.textSecondary }]}>
              Only active accounts with an approved artisan profile can view artisan order
              details.
            </Text>
            <AuthButton
              label="Return to Profile"
              onPress={() => router.replace('/profile')}
              accessibilityLabel="Return to profile"
            />
          </View>
        </View>
      </SafeAreaView>
    );
  }

  if (!isValidOrderId) {
    return (
      <SafeAreaView
        testID="artisan-order-detail-screen"
        style={[styles.safeArea, { backgroundColor: colors.background }]}
        edges={['top']}>
        <View style={[styles.topBar, { backgroundColor: colors.background }]}>
          <Pressable
            onPress={handleGoBack}
            style={({ pressed }) => [
              styles.iconButton,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Back to artisan orders">
            <Ionicons name="chevron-back" size={22} color={colors.text} />
          </Pressable>
          <Text style={[styles.topBarTitle, { color: colors.text }]}>
            Order Details
          </Text>
          <View style={styles.iconSpacer} />
        </View>
        <View style={styles.centeredWrapper}>
          <View
            style={[
              styles.stateCard,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            ]}>
            <Ionicons name="alert-circle-outline" size={32} color={errorColor} />
            <Text style={[styles.stateTitle, { color: colors.text }]}>
              Invalid Order Link
            </Text>
            <Text style={[styles.stateBody, { color: colors.textSecondary }]}>
              The requested order identifier is not valid.
            </Text>
            <AuthButton
              label="Back to Orders"
              onPress={handleGoBack}
              accessibilityLabel="Back to artisan orders"
            />
          </View>
        </View>
      </SafeAreaView>
    );
  }

  const isBusy = loading || refreshing || anyItemBusy;

  return (
    <SafeAreaView
      testID="artisan-order-detail-screen"
      style={[styles.safeArea, { backgroundColor: colors.background }]}
      edges={['top']}>
      <View style={[styles.topBar, { backgroundColor: colors.background }]}>
        <Pressable
          onPress={handleGoBack}
          disabled={isBusy}
          style={({ pressed }) => [
            styles.iconButton,
            { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            isBusy && styles.disabled,
            pressed && !isBusy && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Back to artisan orders">
          <Ionicons name="chevron-back" size={22} color={colors.text} />
        </Pressable>
        <Text
          style={[styles.topBarTitle, { color: colors.text }]}
          numberOfLines={1}>
          {detail?.order_reference ?? 'Order Details'}
        </Text>
        <Pressable
          onPress={handleRefresh}
          disabled={isBusy}
          style={({ pressed }) => [
            styles.iconButton,
            { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            isBusy && styles.disabled,
            pressed && !isBusy && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Refresh order details">
          <Ionicons name="refresh-outline" size={20} color={colors.secondaryAccent} />
        </Pressable>
      </View>

      <TibebAccentStrip />

      {loading && !detail ? (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}>
          <View style={styles.innerColumn}>
            <View style={[styles.stateCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
              <ActivityIndicator size="small" color={colors.secondaryAccent} />
              <Text style={[styles.stateBody, { color: colors.textSecondary }]}>Loading order details...</Text>
            </View>
          </View>
        </ScrollView>
      ) : error && !detail ? (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}>
          <View style={styles.innerColumn}>
            <View style={[styles.stateCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
              <Ionicons name="cloud-offline-outline" size={32} color={errorColor} />
              <Text style={[styles.stateTitle, { color: colors.text }]}>Could Not Load Order Details</Text>
              <Text style={[styles.stateBody, { color: colors.textSecondary }]}>{error}</Text>
              <View style={styles.errorActions}>
                <AuthButton
                  label="Retry"
                  variant="secondary"
                  onPress={handleRetry}
                  accessibilityLabel="Retry loading order details"
                />
                <AuthButton
                  label="Back to Orders"
                  onPress={handleGoBack}
                  accessibilityLabel="Back to artisan orders"
                />
              </View>
            </View>
          </View>
        </ScrollView>
      ) : detail ? (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              enabled={
                !loading &&
                !refreshing &&
                !anyItemBusy &&
                !(detail?.items.some((item) => {
                  const status = item.fulfillment.fulfillment_status
                    .trim()
                    .toLowerCase();
                  return (
                    status === 'pending' ||
                    status === 'accepted' ||
                    status === 'preparing'
                  );
                }) ?? false)
              }
              tintColor={colors.secondaryAccent}
              colors={[colors.secondaryAccent, colors.accent]}
            />
          }
          showsVerticalScrollIndicator={false}>
          <View style={styles.innerColumn}>
            {error ? (
              <View style={[styles.inlineErrorBanner, { backgroundColor: colors.backgroundSelected, borderColor: colors.border }]}>
                <Ionicons name="alert-circle-outline" size={17} color={errorColor} />
                <Text style={[styles.inlineErrorText, { color: errorColor }]}>{error}</Text>
              </View>
            ) : null}

            {actionMessage ? (
              <View
                style={[
                  styles.actionMessageBanner,
                  actionMessage.type === 'error'
                    ? styles.actionMessageError
                    : styles.actionMessageSuccess,
                  actionMessage.type === 'error'
                    ? { backgroundColor: colors.backgroundSelected, borderColor: colors.border }
                    : { backgroundColor: colors.backgroundSelected, borderColor: colors.border },
                ]}>
                <Ionicons
                  name={
                    actionMessage.type === 'error'
                      ? 'alert-circle-outline'
                      : 'checkmark-circle-outline'
                  }
                  size={17}
                  color={
                    actionMessage.type === 'error'
                      ? errorColor
                      : colors.secondaryAccent
                  }
                />
                <Text
                  style={[
                    styles.actionMessageText,
                    actionMessage.type === 'error'
                      ? styles.actionMessageTextError
                      : styles.actionMessageTextSuccess,
                  ]}>
                  {actionMessage.text}
                </Text>
              </View>
            ) : null}

            {/* Order header */}
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Order Header</Text>
              <View style={[styles.card, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
                <View style={styles.headerRow}>
                  <Text style={[styles.reference, { color: colors.text }]} numberOfLines={1}>
                    {detail.order_reference}
                  </Text>
                  <OrderStatusBadge status={detail.order_status} />
                </View>
                <InfoRow
                  label="Order Status (Global)"
                  value={humanizeCodeLabel(detail.order_status)}
                />
                <InfoRow
                  label="Placed On"
                  value={formatOrderDate(detail.placed_at, true)}
                />
                <InfoRow
                  label="Created"
                  value={formatOrderDate(detail.created_at, true)}
                />
                <InfoRow
                  label="Last Updated"
                  value={formatOrderDate(detail.updated_at, true)}
                />
              </View>
            </View>

            {/* Delivery information */}
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Delivery Information</Text>
              {detail.delivery ? (
                <View style={[styles.card, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
                  <InfoRow
                    label="Delivery Status"
                    value={humanizeCodeLabel(detail.delivery.delivery_status)}
                  />
                  {detail.delivery.tracking_number ? (
                    <InfoRow
                      label="Tracking Number"
                      value={detail.delivery.tracking_number}
                      mono
                    />
                  ) : null}
                  {detail.delivery_region ? (
                    <InfoRow label="Delivery Region" value={detail.delivery_region} />
                  ) : null}
                  {detail.delivery_city ? (
                    <InfoRow label="Delivery City" value={detail.delivery_city} />
                  ) : null}
                  {detail.delivery.dispatched_at ? (
                    <InfoRow
                      label="Dispatch Date"
                      value={formatOrderDate(detail.delivery.dispatched_at, true)}
                    />
                  ) : null}
                  {detail.delivery.delivered_at ? (
                    <InfoRow
                      label="Delivered Date"
                      value={formatOrderDate(detail.delivery.delivered_at, true)}
                    />
                  ) : null}

                  {detail.delivery.tracking_events.length > 0 ? (
                    <View style={styles.subSection}>
                      <Text style={[styles.subTitle, { color: colors.text }]}>Tracking History</Text>
                      {detail.delivery.tracking_events.map((event, index) => (
                        <TrackingEventRow
                          key={event.id}
                          event={event}
                          isLast={index === detail.delivery!.tracking_events.length - 1}
                        />
                      ))}
                    </View>
                  ) : (
                    <Text style={[styles.emptyInlineText, { color: colors.textSecondary }]}>
                      No tracking events recorded yet.
                    </Text>
                  )}
                </View>
              ) : (
                <View style={[styles.card, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
                  <Text style={[styles.emptyInlineText, { color: colors.textSecondary }]}>
                    Delivery information is not available for this order yet.
                  </Text>
                </View>
              )}
            </View>

            {/* Artisan's own items */}
            <View style={styles.section}>
              <View style={styles.sectionHeaderRow}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>Your Items in This Order</Text>
                <Text style={[styles.sectionCount, { color: colors.textSecondary }]}>
                  {detail.items.length} {detail.items.length === 1 ? 'item' : 'items'}
                </Text>
              </View>

              {detail.items.length === 0 ? (
                <View style={[styles.card, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
                  <Text style={[styles.emptyInlineText, { color: colors.textSecondary }]}>
                    No items were returned for your shop in this order.
                  </Text>
                </View>
              ) : (
                detail.items.map((item) => (
                  <ItemCard
                    key={item.id}
                    item={item}
                    busyAction={itemBusy[item.id] ?? null}
                    onAccept={() => handleAccept(item.id)}
                    onPrepare={() => handlePrepare(item.id)}
                    onReady={() => handleReady(item.id)}
                    onReject={() => openRejectDialog(item.id)}
                  />
                ))
              )}
            </View>
          </View>
        </ScrollView>
      ) : null}

      <Modal
        visible={Boolean(rejectDialog)}
        animationType="fade"
        transparent
        onRequestClose={closeRejectDialog}>
        <View style={[styles.modalOverlay, { backgroundColor: "rgba(0,0,0,0.5)" }]}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.modalKeyboard}>
            <View style={[styles.modalCard, { backgroundColor: colors.backgroundElement }]}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Reject this item?</Text>
              <Text style={[styles.modalBody, { color: colors.textSecondary }]}>
                Provide a reason (3 to 500 characters). Optional notes may be added.
              </Text>

              {rejectDialog?.error ? (
                <View
                  style={[
                    styles.modalErrorBanner,
                    { backgroundColor: colors.backgroundSelected, borderColor: colors.border },
                  ]}>
                  <Ionicons
                    name="alert-circle-outline"
                    size={16}
                    color={errorColor}
                  />
                  <Text style={[styles.modalErrorText, { color: errorColor }]}>{rejectDialog.error}</Text>
                </View>
              ) : null}

              <View style={styles.modalFieldGroup}>
                <Text style={[styles.modalLabel, { color: colors.text }]}>
                  Rejection reason <Text style={[styles.requiredMark, { color: errorColor }]}>*</Text>
                </Text>
                <TextInput
                  value={rejectDialog?.reason ?? ''}
                  onChangeText={(text) =>
                    setRejectDialog((prev) =>
                      prev ? { ...prev, reason: text, error: null } : prev
                    )
                  }
                  onBlur={() =>
                    setRejectDialog((prev) =>
                      prev ? { ...prev, reasonTouched: true } : prev
                    )
                  }
                  placeholder="Explain why this item is being rejected"
                  placeholderTextColor={colors.textSecondary}
                  multiline
                  numberOfLines={3}
                  textAlignVertical="top"
                  maxLength={500}
                  editable={!rejectDialog?.submitting}
                  style={[
                    styles.modalInput,
                    styles.modalMultilineInput,
                    rejectDialog?.reasonTouched &&
                    ((rejectDialog?.reason.trim().length ?? 0) < 3 ||
                      (rejectDialog?.reason.trim().length ?? 0) > 500)
                      ? styles.modalInputError
                      : null,
                  ]}
                  accessibilityLabel="Rejection reason"
                />
                <View style={styles.charCountRow}>
                  <Text style={[styles.charCountText, { color: colors.textSecondary }]}>
                    {(rejectDialog?.reason.trim().length ?? 0)}/500
                  </Text>
                  {rejectDialog?.reasonTouched &&
                  (rejectDialog.reason.trim().length < 3 ||
                    rejectDialog.reason.trim().length > 500) ? (
                    <Text style={[styles.modalFieldError, { color: errorColor }]}>
                      Reason must be between 3 and 500 characters.
                    </Text>
                  ) : null}
                </View>
              </View>

              <View style={styles.modalFieldGroup}>
                <Text style={[styles.modalLabel, { color: colors.text }]}>
                  Notes <Text style={[styles.optionalTag, { color: colors.textSecondary }]}>(optional)</Text>
                </Text>
                <TextInput
                  value={rejectDialog?.notes ?? ''}
                  onChangeText={(text) =>
                    setRejectDialog((prev) =>
                      prev ? { ...prev, notes: text, error: null } : prev
                    )
                  }
                  onBlur={() =>
                    setRejectDialog((prev) =>
                      prev ? { ...prev, notesTouched: true } : prev
                    )
                  }
                  placeholder="Additional notes (up to 500 characters)"
                  placeholderTextColor={colors.textSecondary}
                  multiline
                  numberOfLines={3}
                  textAlignVertical="top"
                  maxLength={500}
                  editable={!rejectDialog?.submitting}
                  style={[
                    styles.modalInput,
                    styles.modalMultilineInput,
                    rejectDialog?.notesTouched &&
                    (rejectDialog?.notes.trim().length ?? 0) > 500
                      ? styles.modalInputError
                      : null,
                  ]}
                  accessibilityLabel="Optional notes"
                />
                <View style={styles.charCountRow}>
                  <Text style={[styles.charCountText, { color: colors.textSecondary }]}>
                    {(rejectDialog?.notes.trim().length ?? 0)}/500
                  </Text>
                  {rejectDialog?.notesTouched &&
                  (rejectDialog.notes.trim().length > 500) ? (
                    <Text style={[styles.modalFieldError, { color: errorColor }]}>
                      Notes cannot exceed 500 characters.
                    </Text>
                  ) : null}
                </View>
              </View>

              <View style={styles.modalActions}>
                <Pressable
                  onPress={closeRejectDialog}
                  disabled={rejectDialog?.submitting}
                  style={({ pressed }) => [
                    styles.modalCancelButton,
                    rejectDialog?.submitting && styles.disabled,
                    pressed && !rejectDialog?.submitting && styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel rejection">
                  <Text style={[styles.modalCancelText, { color: colors.textSecondary }]}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={() => void submitRejectDialog()}
                  disabled={
                    rejectDialog?.submitting ||
                    (rejectDialog?.reason.trim().length ?? 0) < 3 ||
                    (rejectDialog?.reason.trim().length ?? 0) > 500 ||
                    (rejectDialog?.notes.trim().length ?? 0) > 500
                  }
                  style={({ pressed }) => [
                    styles.modalSubmitButton,
                    (rejectDialog?.submitting ||
                      (rejectDialog?.reason.trim().length ?? 0) < 3 ||
                      (rejectDialog?.reason.trim().length ?? 0) > 500 ||
                      (rejectDialog?.notes.trim().length ?? 0) > 500) &&
                      styles.disabled,
                    pressed &&
                      !rejectDialog?.submitting &&
                      (rejectDialog?.reason.trim().length ?? 0) >= 3 &&
                      (rejectDialog?.reason.trim().length ?? 0) <= 500 &&
                      (rejectDialog?.notes.trim().length ?? 0) <= 500 &&
                      styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Submit rejection"
                  accessibilityState={{
                    disabled:
                      rejectDialog?.submitting ||
                      (rejectDialog?.reason.trim().length ?? 0) < 3,
                    busy: rejectDialog?.submitting,
                  }}>
                  {rejectDialog?.submitting ? (
                    <ActivityIndicator size="small" color={colors.backgroundElement} />
                  ) : (
                    <Text style={[styles.modalSubmitText, { color: colors.backgroundElement }]}>Reject Item</Text>
                  )}
                </Pressable>
              </View>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      <Modal
        visible={Boolean(acceptDialogItemId)}
        animationType="fade"
        transparent
        onRequestClose={closeAcceptDialog}>
        <View style={[styles.modalOverlay, { backgroundColor: "rgba(0,0,0,0.5)" }]}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.modalKeyboard}>
            <View style={[styles.modalCard, { backgroundColor: colors.backgroundElement }]}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Accept this item?</Text>
              <Text style={[styles.modalBody, { color: colors.textSecondary }]}>
                Accepting confirms you will fulfill this product item.
              </Text>

              <View style={styles.modalActions}>
                <Pressable
                  onPress={closeAcceptDialog}
                  disabled={
                    acceptDialogItemId !== null &&
                    itemBusy[acceptDialogItemId] === 'accept'
                  }
                  style={({ pressed }) => [
                    styles.modalCancelButton,
                    acceptDialogItemId !== null &&
                      itemBusy[acceptDialogItemId] === 'accept' &&
                      styles.disabled,
                    pressed &&
                      !(acceptDialogItemId !== null &&
                        itemBusy[acceptDialogItemId] === 'accept') &&
                      styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel accept">
                  <Text style={[styles.modalCancelText, { color: colors.textSecondary }]}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={() => void confirmAccept()}
                  disabled={
                    acceptDialogItemId === null ||
                    Boolean(
                      acceptDialogItemId && itemBusy[acceptDialogItemId]
                    )
                  }
                  style={({ pressed }) => [
                    styles.modalSubmitButton,
                    (acceptDialogItemId === null ||
                      Boolean(
                        acceptDialogItemId && itemBusy[acceptDialogItemId]
                      )) &&
                      styles.disabled,
                    pressed &&
                      acceptDialogItemId !== null &&
                      !itemBusy[acceptDialogItemId] &&
                      styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Confirm accept"
                  accessibilityState={{
                    disabled:
                      acceptDialogItemId === null ||
                      Boolean(
                        acceptDialogItemId && itemBusy[acceptDialogItemId]
                      ),
                    busy:
                      acceptDialogItemId !== null &&
                      itemBusy[acceptDialogItemId] === 'accept',
                  }}>
                  {acceptDialogItemId !== null &&
                  itemBusy[acceptDialogItemId] === 'accept' ? (
                    <ActivityIndicator size="small" color={colors.backgroundElement} />
                  ) : (
                    <Text style={[styles.modalSubmitText, { color: colors.backgroundElement }]}>Accept</Text>
                  )}
                </Pressable>
              </View>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      <Modal
        visible={Boolean(prepareDialogItemId)}
        animationType="fade"
        transparent
        onRequestClose={closePrepareDialog}>
        <View style={[styles.modalOverlay, { backgroundColor: "rgba(0,0,0,0.5)" }]}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.modalKeyboard}>
            <View style={[styles.modalCard, { backgroundColor: colors.backgroundElement }]}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Mark as preparing?</Text>
              <Text style={[styles.modalBody, { color: colors.textSecondary }]}>
                This tells the buyer that work on this item has started.
              </Text>

              <View style={styles.modalActions}>
                <Pressable
                  onPress={closePrepareDialog}
                  disabled={
                    prepareDialogItemId !== null &&
                    itemBusy[prepareDialogItemId] === 'prepare'
                  }
                  style={({ pressed }) => [
                    styles.modalCancelButton,
                    prepareDialogItemId !== null &&
                      itemBusy[prepareDialogItemId] === 'prepare' &&
                      styles.disabled,
                    pressed &&
                      !(prepareDialogItemId !== null &&
                        itemBusy[prepareDialogItemId] === 'prepare') &&
                      styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel prepare">
                  <Text style={[styles.modalCancelText, { color: colors.textSecondary }]}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={() => void confirmPrepare()}
                  disabled={
                    prepareDialogItemId === null ||
                    Boolean(
                      prepareDialogItemId && itemBusy[prepareDialogItemId]
                    )
                  }
                  style={({ pressed }) => [
                    styles.modalSubmitButton,
                    (prepareDialogItemId === null ||
                      Boolean(
                        prepareDialogItemId && itemBusy[prepareDialogItemId]
                      )) &&
                      styles.disabled,
                    pressed &&
                      prepareDialogItemId !== null &&
                      !itemBusy[prepareDialogItemId] &&
                      styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Confirm prepare"
                  accessibilityState={{
                    disabled:
                      prepareDialogItemId === null ||
                      Boolean(
                        prepareDialogItemId && itemBusy[prepareDialogItemId]
                      ),
                    busy:
                      prepareDialogItemId !== null &&
                      itemBusy[prepareDialogItemId] === 'prepare',
                  }}>
                  {prepareDialogItemId !== null &&
                  itemBusy[prepareDialogItemId] === 'prepare' ? (
                    <ActivityIndicator size="small" color={colors.backgroundElement} />
                  ) : (
                    <Text style={[styles.modalSubmitText, { color: colors.backgroundElement }]}>Mark Preparing</Text>
                  )}
                </Pressable>
              </View>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      <Modal
        visible={Boolean(readyDialogItemId)}
        animationType="fade"
        transparent
        onRequestClose={closeReadyDialog}>
        <View style={[styles.modalOverlay, { backgroundColor: "rgba(0,0,0,0.5)" }]}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.modalKeyboard}>
            <View style={[styles.modalCard, { backgroundColor: colors.backgroundElement }]}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Mark ready for shipment?</Text>
              <Text style={[styles.modalBody, { color: colors.textSecondary }]}>
                This confirms the item is packed and ready to ship.
              </Text>

              <View style={styles.modalActions}>
                <Pressable
                  onPress={closeReadyDialog}
                  disabled={
                    readyDialogItemId !== null &&
                    itemBusy[readyDialogItemId] === 'ready'
                  }
                  style={({ pressed }) => [
                    styles.modalCancelButton,
                    readyDialogItemId !== null &&
                      itemBusy[readyDialogItemId] === 'ready' &&
                      styles.disabled,
                    pressed &&
                      !(readyDialogItemId !== null &&
                        itemBusy[readyDialogItemId] === 'ready') &&
                      styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel ready">
                  <Text style={[styles.modalCancelText, { color: colors.textSecondary }]}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={() => void confirmReady()}
                  disabled={
                    readyDialogItemId === null ||
                    Boolean(readyDialogItemId && itemBusy[readyDialogItemId])
                  }
                  style={({ pressed }) => [
                    styles.modalSubmitButton,
                    (readyDialogItemId === null ||
                      Boolean(readyDialogItemId && itemBusy[readyDialogItemId])) &&
                      styles.disabled,
                    pressed &&
                      readyDialogItemId !== null &&
                      !itemBusy[readyDialogItemId] &&
                      styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Confirm ready"
                  accessibilityState={{
                    disabled:
                      readyDialogItemId === null ||
                      Boolean(readyDialogItemId && itemBusy[readyDialogItemId]),
                    busy:
                      readyDialogItemId !== null &&
                      itemBusy[readyDialogItemId] === 'ready',
                  }}>
                  {readyDialogItemId !== null &&
                  itemBusy[readyDialogItemId] === 'ready' ? (
                    <ActivityIndicator size="small" color={colors.backgroundElement} />
                  ) : (
                    <Text style={[styles.modalSubmitText, { color: colors.backgroundElement }]}>Mark Ready</Text>
                  )}
                </Pressable>
              </View>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function InfoRow({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  const colors = useThemeColors();
  return (
    <View style={styles.infoRow}>
      <Text style={[styles.infoLabel, { color: colors.textSecondary }]}>{label}</Text>
      <Text
        style={[styles.infoValue, mono && styles.infoValueMono]}
        selectable>
        {value}
      </Text>
    </View>
  );
}

function TrackingEventRow({
  event,
  isLast,
}: {
  event: ArtisanDeliveryTrackingEvent;
  isLast: boolean;
}) {
  const colors = useThemeColors();
  return (
    <View style={[styles.eventRow, !isLast && styles.eventRowSpacing]}>
      <View style={styles.eventIndicator}>
        <View style={styles.eventNode} />
        {!isLast ? <View style={styles.eventConnector} /> : null}
      </View>
      <View style={styles.eventBody}>
        <View style={styles.eventHeader}>
          <Text style={[styles.eventTitle, { color: colors.text }]}>
            {humanizeCodeLabel(event.event_status)}
          </Text>
          <Text style={[styles.eventDate, { color: colors.textSecondary }]}>
            {formatOrderDate(event.occurred_at, true)}
          </Text>
        </View>
        {event.description ? (
          <Text style={[styles.eventDescription, { color: colors.textSecondary }]}>{event.description}</Text>
        ) : null}
        {event.location ? (
          <Text style={[styles.eventLocation, { color: colors.textSecondary }]}>Location: {event.location}</Text>
        ) : null}
      </View>
    </View>
  );
}

function ItemCard({
  item,
  busyAction,
  onAccept,
  onPrepare,
  onReady,
  onReject,
}: {
  item: ArtisanOrderItem;
  busyAction: FulfillmentAction | null;
  onAccept: () => void;
  onPrepare: () => void;
  onReady: () => void;
  onReject: () => void;
}) {
  const colors = useThemeColors();
  const errorColor = (colors as { error?: string }).error ?? Palette.error;
  const fulfillment = item.fulfillment;
  const variations = formatVariationEntries(item.selected_variations_snapshot);
  const showVariantTitle =
    typeof item.variant_title_snapshot === 'string' &&
    item.variant_title_snapshot.trim().length > 0 &&
    item.variant_title_snapshot.trim().toLowerCase() !== 'standard';

  const hasImage = isValidImageUrl(item.image_url_snapshot);

  const statusColors = fulfillmentStatusColor(fulfillment.fulfillment_status, colors);
  const normalizedStatus = fulfillment.fulfillment_status.trim().toLowerCase();
  const canAccept = normalizedStatus === 'pending';
  const canPrepare = normalizedStatus === 'accepted';
  const canReady = normalizedStatus === 'preparing';
  const canReject =
    normalizedStatus === 'pending' || normalizedStatus === 'accepted';
  const hasActions = canAccept || canPrepare || canReady || canReject;
  const isItemBusy = Boolean(busyAction);

  return (
    <View style={[styles.itemCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
      <View style={styles.itemHeaderRow}>
        {hasImage ? (
          <SafeImage
            source={item.image_url_snapshot as string}
            alt={item.product_name_snapshot}
            style={styles.itemImage}
            fallbackLabel={item.product_name_snapshot}
          />
        ) : (
          <View style={[styles.itemImage, styles.itemImagePlaceholder]}>
            <Ionicons name="image-outline" size={22} color={colors.textSecondary} />
          </View>
        )}
        <View style={styles.itemHeaderBody}>
          <Text style={[styles.itemTitle, { color: colors.text }]} numberOfLines={2}>
            {item.product_name_snapshot}
          </Text>
          <View
            style={[
              styles.fulfillmentBadge,
              { backgroundColor: statusColors.bg },
            ]}>
            <Text
              style={[
                styles.fulfillmentBadgeText,
                { color: statusColors.text },
              ]}>
              {humanizeCodeLabel(fulfillment.fulfillment_status)}
            </Text>
          </View>
        </View>
      </View>

      {showVariantTitle ? (
        <Text style={[styles.itemVariant, { color: colors.textSecondary }]}>
          Variant: {item.variant_title_snapshot}
        </Text>
      ) : null}

      {variations.length > 0 ? (
        <View style={styles.variationsWrap}>
          {variations.map(([k, v]) => (
            <View key={`${k}:${v}`} style={styles.variationPill}>
              <Text style={[styles.variationText, { color: colors.textSecondary }]}>
                {k}: {v}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.priceRow}>
        <Text style={[styles.priceMeta, { color: colors.textSecondary }]}>
          Qty: {item.quantity} × {formatEtbPrice(item.unit_price_etb)}
        </Text>
        <Text style={[styles.lineTotal, { color: colors.text }]}>{formatEtbPrice(item.line_total_etb)}</Text>
      </View>

      {/* Fulfillment information */}
      <View style={styles.fulfillmentSection}>
        <Text style={[styles.fulfillmentSectionTitle, { color: colors.text }]}>Fulfillment</Text>
        <InfoRow
          label="Current Status"
          value={humanizeCodeLabel(fulfillment.fulfillment_status)}
        />
        {fulfillment.accepted_at ? (
          <InfoRow
            label="Accepted Date"
            value={formatOrderDate(fulfillment.accepted_at, true)}
          />
        ) : null}
        {fulfillment.preparing_at ? (
          <InfoRow
            label="Preparing Date"
            value={formatOrderDate(fulfillment.preparing_at, true)}
          />
        ) : null}
        {fulfillment.ready_at ? (
          <InfoRow
            label="Ready-for-Shipment Date"
            value={formatOrderDate(fulfillment.ready_at, true)}
          />
        ) : null}
        {fulfillment.rejected_at ? (
          <>
            <InfoRow
              label="Rejected Date"
              value={formatOrderDate(fulfillment.rejected_at, true)}
            />
            {fulfillment.rejection_reason ? (
              <InfoRow
                label="Rejection Reason"
                value={fulfillment.rejection_reason}
              />
            ) : null}
          </>
        ) : null}
        {fulfillment.cancelled_at ? (
          <>
            <InfoRow
              label="Cancelled Date"
              value={formatOrderDate(fulfillment.cancelled_at, true)}
            />
            {fulfillment.cancellation_reason ? (
              <InfoRow
                label="Cancellation Reason"
                value={fulfillment.cancellation_reason}
              />
            ) : null}
          </>
        ) : null}
        {fulfillment.fulfilled_at ? (
          <InfoRow
            label="Fulfilled Date"
            value={formatOrderDate(fulfillment.fulfilled_at, true)}
          />
        ) : null}

        {fulfillment.events.length > 0 ? (
          <View style={styles.subSection}>
            <Text style={[styles.subTitle, { color: colors.text }]}>Fulfillment History</Text>
            {fulfillment.events.map((event, index) => (
              <FulfillmentEventRow
                key={event.id}
                event={event}
                isLast={index === fulfillment.events.length - 1}
              />
            ))}
          </View>
        ) : (
          <Text style={[styles.emptyInlineText, { color: colors.textSecondary }]}>
            No fulfillment events recorded yet.
          </Text>
        )}
      </View>

      {hasActions ? (
        <View style={styles.actionsSection}>
          <Text style={[styles.actionsTitle, { color: colors.text }]}>Actions</Text>
          <View style={styles.actionsRow}>
            {canAccept ? (
              <Pressable
                onPress={onAccept}
                disabled={isItemBusy}
                style={({ pressed }) => [
                  styles.actionButton,
                  styles.actionButtonPrimary,
                  isItemBusy && styles.disabled,
                  pressed && !isItemBusy && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Accept item"
                accessibilityState={{ disabled: isItemBusy, busy: busyAction === 'accept' }}>
                {busyAction === 'accept' ? (
                  <ActivityIndicator size="small" color={colors.backgroundElement} />
                ) : (
                  <Text style={[styles.actionButtonPrimaryText, { color: colors.backgroundElement }]}>Accept</Text>
                )}
              </Pressable>
            ) : null}

            {canPrepare ? (
              <Pressable
                onPress={onPrepare}
                disabled={isItemBusy}
                style={({ pressed }) => [
                  styles.actionButton,
                  styles.actionButtonSecondary,
                  isItemBusy && styles.disabled,
                  pressed && !isItemBusy && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Mark item as preparing"
                accessibilityState={{ disabled: isItemBusy, busy: busyAction === 'prepare' }}>
                {busyAction === 'prepare' ? (
                  <ActivityIndicator size="small" color={colors.secondaryAccent} />
                ) : (
                  <Text style={[styles.actionButtonSecondaryText, { color: colors.secondaryAccent }]}>
                    Mark Preparing
                  </Text>
                )}
              </Pressable>
            ) : null}

            {canReady ? (
              <Pressable
                onPress={onReady}
                disabled={isItemBusy}
                style={({ pressed }) => [
                  styles.actionButton,
                  styles.actionButtonPrimary,
                  isItemBusy && styles.disabled,
                  pressed && !isItemBusy && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Mark item ready for shipment"
                accessibilityState={{ disabled: isItemBusy, busy: busyAction === 'ready' }}>
                {busyAction === 'ready' ? (
                  <ActivityIndicator size="small" color={colors.backgroundElement} />
                ) : (
                  <Text style={[styles.actionButtonPrimaryText, { color: colors.backgroundElement }]}>
                    Mark Ready
                  </Text>
                )}
              </Pressable>
            ) : null}

            {canReject ? (
              <Pressable
                onPress={onReject}
                disabled={isItemBusy}
                style={({ pressed }) => [
                  styles.actionButton,
                  styles.actionButtonDestructive,
                  isItemBusy && styles.disabled,
                  pressed && !isItemBusy && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Reject item"
                accessibilityState={{ disabled: isItemBusy, busy: busyAction === 'reject' }}>
                {busyAction === 'reject' ? (
                  <ActivityIndicator size="small" color={errorColor} />
                ) : (
                  <Text style={[styles.actionButtonDestructiveText, { color: errorColor }]}>Reject</Text>
                )}
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

function FulfillmentEventRow({
  event,
  isLast,
}: {
  event: ArtisanFulfillmentEvent;
  isLast: boolean;
}) {
  const colors = useThemeColors();
  return (
    <View style={[styles.eventRow, !isLast && styles.eventRowSpacing]}>
      <View style={styles.eventIndicator}>
        <View style={styles.eventNode} />
        {!isLast ? <View style={styles.eventConnector} /> : null}
      </View>
      <View style={styles.eventBody}>
        <View style={styles.eventHeader}>
          <Text style={[styles.eventTitle, { color: colors.text }]}>
            {event.previous_status
              ? `${humanizeCodeLabel(event.previous_status)} → ${humanizeCodeLabel(
                  event.new_status
                )}`
              : humanizeCodeLabel(event.new_status)}
          </Text>
          <Text style={[styles.eventDate, { color: colors.textSecondary }]}>
            {formatOrderDate(event.created_at, true)}
          </Text>
        </View>
        <Text style={styles.eventMeta}>
          Action: {humanizeCodeLabel(event.action_type)}
        </Text>
        {event.reason ? (
          <Text style={[styles.eventDescription, { color: colors.textSecondary }]}>Reason: {event.reason}</Text>
        ) : null}
        {event.notes ? (
          <Text style={[styles.eventDescription, { color: colors.textSecondary }]}>Notes: {event.notes}</Text>
        ) : null}
      </View>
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
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: Palette.border,
    backgroundColor: Palette.warmIvory,
  },
  iconButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconSpacer: {
    width: 38,
    height: 38,
  },
  topBarTitle: {
    flex: 1,
    fontFamily: FontFamilies.headingBold,
    fontSize: 21,
    color: Palette.charcoal,
    textAlign: 'center',
  },
  disabled: {
    opacity: 0.5,
  },
  pressed: {
    opacity: 0.82,
  },
  scrollContent: {
    alignItems: 'center',
    padding: Spacing.lg,
    paddingBottom: Spacing.xxl,
  },
  innerColumn: {
    width: '100%',
    maxWidth: Math.min(MaxContentWidth, 640),
    gap: Spacing.lg,
  },
  centeredWrapper: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  stateCard: {
    width: '100%',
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
    fontFamily: FontFamilies.headingSemiBold,
    fontSize: 18,
    color: Palette.charcoal,
    textAlign: 'center',
  },
  stateBody: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    lineHeight: 20,
    color: Palette.textSecondary,
    textAlign: 'center',
  },
  errorActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  inlineErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Palette.terracottaSoft,
    borderWidth: 1,
    borderColor: Palette.error,
    borderRadius: Radius.md,
    padding: Spacing.md,
  },
  inlineErrorText: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    color: Palette.error,
  },
  section: {
    gap: Spacing.sm,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    fontFamily: FontFamilies.headingSemiBold,
    fontSize: 17,
    color: Palette.charcoal,
  },
  sectionCount: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12.5,
    color: Palette.forestGreen,
  },
  card: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.lg,
    gap: Spacing.sm,
    ...CardShadow,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  reference: {
    flex: 1,
    fontFamily: FontFamilies.bodyBold,
    fontSize: 16,
    color: Palette.charcoal,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.md,
    paddingVertical: 2,
  },
  infoLabel: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    color: Palette.textSecondary,
    flexShrink: 0,
  },
  infoValue: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13.5,
    color: Palette.charcoal,
    textAlign: 'right',
  },
  infoValueMono: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
  },
  emptyInlineText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    color: Palette.textSecondary,
  },
  subSection: {
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  subTitle: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.charcoal,
  },
  eventRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  eventRowSpacing: {
    paddingBottom: Spacing.sm,
  },
  eventIndicator: {
    width: 16,
    alignItems: 'center',
  },
  eventNode: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Palette.forestGreen,
    marginTop: 4,
  },
  eventConnector: {
    width: 2,
    flex: 1,
    minHeight: 16,
    backgroundColor: Palette.forestGreenSoft,
    marginTop: 3,
  },
  eventBody: {
    flex: 1,
    gap: 2,
  },
  eventHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    flexWrap: 'wrap',
  },
  eventTitle: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13,
    color: Palette.charcoal,
    flexShrink: 1,
  },
  eventDate: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 11.5,
    color: Palette.textMuted,
  },
  eventDescription: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
    lineHeight: 18,
    color: Palette.textSecondary,
  },
  eventLocation: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 11.5,
    color: Palette.forestGreen,
  },
  eventMeta: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    color: Palette.textSecondary,
  },
  itemCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.lg,
    gap: Spacing.sm,
    ...CardShadow,
  },
  itemHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.md,
  },
  itemImage: {
    width: 72,
    height: 72,
    borderRadius: Radius.md,
    backgroundColor: Palette.surfaceMuted,
  },
  itemImagePlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemHeaderBody: {
    flex: 1,
    gap: Spacing.xs,
  },
  itemTitle: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15,
    lineHeight: 20,
    color: Palette.charcoal,
  },
  fulfillmentBadge: {
    alignSelf: 'flex-start',
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 3,
  },
  fulfillmentBadgeText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11.5,
  },
  itemVariant: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    color: Palette.textSecondary,
  },
  variationsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
  },
  variationPill: {
    backgroundColor: Palette.warmIvory,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  variationText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 11,
    color: Palette.charcoal,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    marginTop: 2,
  },
  priceMeta: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    color: Palette.textSecondary,
  },
  lineTotal: {
    fontFamily: FontFamilies.bodyBold,
    fontSize: 14,
    color: Palette.forestGreen,
  },
  fulfillmentSection: {
    gap: Spacing.xs,
    marginTop: Spacing.xs,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Palette.border,
  },
  fulfillmentSectionTitle: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.charcoal,
    marginBottom: 2,
  },
  actionMessageBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    borderRadius: Radius.md,
    borderWidth: 1,
    padding: Spacing.md,
  },
  actionMessageSuccess: {
    backgroundColor: Palette.forestGreenSoft,
    borderColor: Palette.border,
  },
  actionMessageError: {
    backgroundColor: Palette.terracottaSoft,
    borderColor: Palette.error,
  },
  actionMessageText: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
  },
  actionMessageTextSuccess: {
    color: Palette.forestGreenDark,
  },
  actionMessageTextError: {
    color: Palette.error,
  },
  actionsSection: {
    gap: Spacing.sm,
    marginTop: Spacing.xs,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Palette.border,
  },
  actionsTitle: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.charcoal,
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  actionButton: {
    minHeight: 40,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 96,
  },
  actionButtonPrimary: {
    backgroundColor: Palette.forestGreen,
  },
  actionButtonPrimaryText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13,
    color: Palette.surface,
  },
  actionButtonSecondary: {
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.forestGreen,
  },
  actionButtonSecondaryText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13,
    color: Palette.forestGreen,
  },
  actionButtonDestructive: {
    backgroundColor: Palette.terracottaSoft,
    borderWidth: 1,
    borderColor: Palette.error,
  },
  actionButtonDestructiveText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13,
    color: Palette.error,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  modalKeyboard: {
    width: '100%',
    alignItems: 'center',
  },
  modalCard: {
    width: '100%',
    maxWidth: Math.min(MaxContentWidth, 480),
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.lg,
    gap: Spacing.sm,
    ...CardShadow,
  },
  modalTitle: {
    fontFamily: FontFamilies.headingSemiBold,
    fontSize: 18,
    color: Palette.charcoal,
  },
  modalBody: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 19,
    color: Palette.textSecondary,
  },
  modalErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    backgroundColor: Palette.terracottaSoft,
    borderWidth: 1,
    borderColor: Palette.error,
    borderRadius: Radius.md,
    padding: Spacing.sm,
  },
  modalErrorText: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    color: Palette.error,
  },
  modalFieldGroup: {
    gap: 5,
  },
  modalLabel: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13,
    color: Palette.charcoal,
  },
  requiredMark: {
    color: Palette.terracotta,
  },
  optionalTag: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 11.5,
    color: Palette.textMuted,
  },
  modalInput: {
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
  modalMultilineInput: {
    minHeight: 74,
    paddingTop: 10,
  },
  modalInputError: {
    borderColor: Palette.error,
    backgroundColor: Palette.terracottaSoft,
  },
  charCountRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  charCountText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 11.5,
    color: Palette.textMuted,
  },
  modalFieldError: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 11.5,
    color: Palette.error,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  modalCancelButton: {
    minHeight: 42,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.surface,
    paddingHorizontal: Spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCancelText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.charcoal,
  },
  modalSubmitButton: {
    minHeight: 42,
    borderRadius: Radius.pill,
    backgroundColor: Palette.terracotta,
    paddingHorizontal: Spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSubmitText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.surface,
  },
});