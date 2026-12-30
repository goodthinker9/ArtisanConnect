import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SafeImage } from '@/components/home/SafeImage';
import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';
import { OrderPaymentSection } from '@/components/orders/OrderPaymentSection';
import { OrderStatusBadge } from '@/components/orders/OrderStatusBadge';
import { OrderTrackingTimeline } from '@/components/orders/OrderTrackingTimeline';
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
import { formatOrderError, getCustomerOrder } from '@/services/ordersApi';
import { isValidUuid } from '@/services/productsApi';
import { CustomerOrderDetailResult } from '@/types/order';
import { VerifyPaymentResult } from '@/types/payment';
import {
  formatOrderDate,
  formatVariationEntries,
} from '@/utils/orderFormatting';
import { applyVerifyResultToOrderDetail } from '@/utils/paymentAttemptStorage';

function pickParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export default function OrderDetailsScreen() {
  const params = useLocalSearchParams<{
    id?: string | string[];
    created?: string | string[];
    ref?: string | string[];
    total?: string | string[];
  }>();

  const orderId = pickParam(params.id).trim();
  const justCreated = pickParam(params.created) === '1';
  const fallbackRef = pickParam(params.ref).trim();
  const parsedFallbackTotal = Number(pickParam(params.total));
  const hasFallbackTotal =
    Number.isFinite(parsedFallbackTotal) &&
    parsedFallbackTotal >= 0 &&
    pickParam(params.total) !== '';

  const colors = useThemeColors();
  const { isAuthenticated, user, accessToken } = useAuth();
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
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const epochRef = useRef(0);
  const ownerCustomerIdRef = useRef<string | null>(activeCustomerId);
  const accessTokenRef = useRef<string | null>(accessToken);
  const abortRef = useRef<AbortController | null>(null);

  accessTokenRef.current = accessToken;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const loadOrderDetail = useCallback(
    async (
      expectedCustomerId: string,
      targetOrderId: string,
      options?: { isRefresh?: boolean; silent?: boolean }
    ) => {
      const token = accessTokenRef.current;
      if (
        !token ||
        ownerCustomerIdRef.current !== expectedCustomerId ||
        !isValidUuid(targetOrderId)
      ) {
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const capturedEpoch = epochRef.current;

      if (mountedRef.current && !options?.silent) {
        setError(null);
        if (options?.isRefresh) {
          setRefreshing(true);
        } else {
          setLoading(true);
        }
      }

      try {
        const result = await getCustomerOrder(token, targetOrderId, controller.signal);
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          epochRef.current !== capturedEpoch ||
          ownerCustomerIdRef.current !== expectedCustomerId
        ) {
          return;
        }
        setDetail(result);
        setError(null);
      } catch (err) {
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          epochRef.current !== capturedEpoch ||
          ownerCustomerIdRef.current !== expectedCustomerId
        ) {
          return;
        }
        if (!options?.silent) {
          setError(formatOrderError(err));
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
        if (
          mountedRef.current &&
          epochRef.current === capturedEpoch &&
          ownerCustomerIdRef.current === expectedCustomerId &&
          !options?.silent
        ) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    []
  );

  const handlePaymentRefreshOrder = useCallback(
    async (options?: { silent?: boolean }) => {
      const expectedCid = ownerCustomerIdRef.current;
      if (!expectedCid || !isValidOrderId) {
        return;
      }
      await loadOrderDetail(expectedCid, orderId, {
        isRefresh: !options?.silent,
        silent: options?.silent,
      });
    },
    [isValidOrderId, loadOrderDetail, orderId]
  );

  const handleApplyPaymentVerifyResult = useCallback((result: VerifyPaymentResult) => {
    setDetail((prev) => applyVerifyResultToOrderDetail(prev, result));
  }, []);

  useEffect(() => {
    ownerCustomerIdRef.current = activeCustomerId;
    epochRef.current += 1;
    abortRef.current?.abort();

    setDetail(null);
    setError(null);
    setLoading(false);
    setRefreshing(false);

    if (!activeCustomerId || !isValidOrderId) {
      return;
    }

    void loadOrderDetail(activeCustomerId, orderId, { isRefresh: false });
  }, [activeCustomerId, isValidOrderId, loadOrderDetail, orderId]);

  const handleGoBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/orders');
    }
  };

  const renderPostCheckoutBanner = () => {
    if (!justCreated) return null;
    const displayRef = detail?.order.order_reference ?? fallbackRef;
    const displayTotal =
      detail?.order.total_etb ?? (hasFallbackTotal ? parsedFallbackTotal : null);

    return (
      <View style={[styles.confirmationCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
        <View style={styles.confirmationHeader}>
          <View style={styles.confirmationIcon}>
            <Ionicons
              name="checkmark-circle-outline"
              size={24}
              color={colors.secondaryAccent}
            />
          </View>
          <View style={styles.confirmationCopy}>
            <Text style={[styles.confirmationTitle, { color: colors.text }]}>Order Placed Successfully</Text>
            {displayRef ? (
              <Text style={styles.confirmationRef}>
                {displayRef}
                {displayTotal !== null ? ` · ${formatEtbPrice(displayTotal)}` : ''}
              </Text>
            ) : null}
          </View>
        </View>
        <Text style={[styles.confirmationBody, { color: colors.textSecondary }]}>
          Your order has been placed. Complete your Chapa payment below to confirm it.
        </Text>
      </View>
    );
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      <View style={[styles.header, { backgroundColor: colors.background }]}>
        <Pressable
          onPress={handleGoBack}
          style={({ pressed }) => [styles.backButton, { backgroundColor: colors.backgroundElement, borderColor: colors.border }, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Back to My Orders">
          <Ionicons name="arrow-back" size={21} color={colors.text} />
        </Pressable>

        <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
          {detail?.order.order_reference ?? (justCreated ? 'Order Placed' : 'Order Details')}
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
          <View style={[styles.stateCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
            <Ionicons name="lock-closed-outline" size={34} color={colors.secondaryAccent} />
            <Text style={[styles.stateTitle, { color: colors.text }]}>Sign In Required</Text>
            <Text style={[styles.stateText, { color: colors.textSecondary }]}>
              Sign in with your customer account to view this order.
            </Text>
            <Pressable
              onPress={() => router.replace('/login')}
              style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Sign In">
              <Text style={[styles.primaryButtonText, { color: colors.background }]}>Sign In</Text>
            </Pressable>
          </View>
        </View>
      ) : isNonCustomerRole ? (
        <View style={styles.centerWrapper}>
          <View style={[styles.stateCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
            <Ionicons name="person-circle-outline" size={34} color={colors.secondaryAccent} />
            <Text style={[styles.stateTitle, { color: colors.text }]}>Customer Account Required</Text>
            <Text style={[styles.stateText, { color: colors.textSecondary }]}>
              Customer order details are available for customer accounts only.
            </Text>
            <Pressable
              onPress={() => router.replace('/orders')}
              style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Return to Orders">
              <Text style={[styles.primaryButtonText, { color: colors.background }]}>Return to Orders</Text>
            </Pressable>
          </View>
        </View>
      ) : !isValidOrderId ? (
        <View style={styles.centerWrapper}>
          <View style={[styles.stateCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
            <Ionicons name="alert-circle-outline" size={34} color={colors.accent} />
            <Text style={[styles.stateTitle, { color: colors.text }]}>Invalid Order Link</Text>
            <Text style={[styles.stateText, { color: colors.textSecondary }]}>
              The requested order identifier is not valid.
            </Text>
            <Pressable
              onPress={() => router.replace('/orders')}
              style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Return to My Orders">
              <Text style={[styles.primaryButtonText, { color: colors.background }]}>Return to My Orders</Text>
            </Pressable>
          </View>
        </View>
      ) : loading && !detail ? (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}>
          <View style={styles.innerColumn}>
            {renderPostCheckoutBanner()}
            <View style={[styles.stateCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
              <ActivityIndicator size="large" color={colors.accent} />
              <Text style={[styles.stateTitle, { color: colors.text }]}>Loading Order Details</Text>
              <Text style={[styles.stateText, { color: colors.textSecondary }]}>
                Fetching order items, delivery address snapshot, and status...
              </Text>
            </View>
          </View>
        </ScrollView>
      ) : error && !detail ? (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}>
          <View style={styles.innerColumn}>
            {renderPostCheckoutBanner()}
            <View style={[styles.stateCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
              <Ionicons name="cloud-offline-outline" size={34} color={colors.accent} />
              <Text style={[styles.stateTitle, { color: colors.text }]}>Could Not Load Order Details</Text>
              <Text style={[styles.stateText, { color: colors.textSecondary }]}>{error}</Text>
              <View style={styles.errorActions}>
                <Pressable
                  onPress={() => {
                    if (activeCustomerId) {
                      void loadOrderDetail(activeCustomerId, orderId, { isRefresh: false });
                    }
                  }}
                  style={({ pressed }) => [styles.primaryButton, { backgroundColor: colors.secondaryAccent }, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel="Retry loading order details">
                  <Text style={[styles.primaryButtonText, { color: colors.background }]}>Retry</Text>
                </Pressable>
                <Pressable
                  onPress={() => router.replace('/orders')}
                  style={({ pressed }) => [styles.secondaryButton, { backgroundColor: colors.backgroundElement, borderColor: colors.secondaryAccent }, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel="Go to My Orders">
                  <Text style={[styles.secondaryButtonText, { color: colors.secondaryAccent }]}>Go to My Orders</Text>
                </Pressable>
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
              onRefresh={() => {
                if (activeCustomerId) {
                  void loadOrderDetail(activeCustomerId, orderId, { isRefresh: true });
                }
              }}
              tintColor={colors.accent}
            />
          }
          showsVerticalScrollIndicator={false}>
          <View style={styles.innerColumn}>
            {renderPostCheckoutBanner()}

            {error ? (
              <View style={[styles.inlineErrorBanner, { backgroundColor: colors.backgroundSelected, borderColor: colors.accent }]}>
                <Ionicons name="alert-circle-outline" size={17} color={colors.accent} />
                <Text style={[styles.inlineErrorText, { color: colors.accent }]}>{error}</Text>
              </View>
            ) : null}

            {/* Order Information */}
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Order Summary</Text>
              <View style={[styles.card, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
                <InfoRow label="Order Reference" value={detail.order.order_reference} bold />
                <InfoRow
                  label="Placed On"
                  value={formatOrderDate(detail.order.placed_at, true)}
                />
                <InfoRow
                  label="Items Quantity"
                  value={`${detail.order.total_quantity} ${
                    detail.order.total_quantity === 1 ? 'unit' : 'units'
                  }`}
                />
                <InfoRow
                  label="Currency"
                  value={detail.order.currency}
                />
                <View style={[styles.divider, { backgroundColor: colors.border }]} />
                <InfoRow
                  label="Subtotal"
                  value={formatEtbPrice(detail.order.subtotal_etb)}
                />
                <InfoRow
                  label="Delivery Fee"
                  value={formatEtbPrice(detail.order.delivery_fee_etb)}
                />
                <InfoRow
                  label="Total"
                  value={formatEtbPrice(detail.order.total_etb)}
                  highlight
                />
                {detail.order.cancelled_at ? (
                  <>
                    <View style={[styles.divider, { backgroundColor: colors.border }]} />
                    <InfoRow
                      label="Cancelled On"
                      value={formatOrderDate(detail.order.cancelled_at, true)}
                    />
                  </>
                ) : null}
                {detail.order.cancellation_reason ? (
                  <View style={[styles.cancelNoteBox, { backgroundColor: colors.backgroundSelected, borderColor: colors.border }]}>
                    <Text style={[styles.cancelNoteTitle, { color: colors.text }]}>Cancellation Reason</Text>
                    <Text style={[styles.cancelNoteBody, { color: colors.textSecondary }]}>
                      {detail.order.cancellation_reason}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>

            {/* Immutable Order Item Snapshots */}
            <View style={styles.section}>
              <View style={styles.sectionHeaderRow}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>Order Items</Text>
                <Text style={[styles.sectionCount, { color: colors.secondaryAccent }]}>
                  {detail.items.length} {detail.items.length === 1 ? 'item' : 'items'}
                </Text>
              </View>
              <View style={[styles.card, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
                {detail.items.map((item, idx) => {
                  const variations = formatVariationEntries(
                    item.selected_variations_snapshot
                  );
                  const showVariantTitle =
                    item.variant_title_snapshot &&
                    item.variant_title_snapshot !== 'Standard';

                  return (
                    <React.Fragment key={item.id}>
                      {idx > 0 ? <View style={styles.divider} /> : null}
                      <View style={styles.itemRow}>
                        <SafeImage
                          source={item.image_url_snapshot ?? ''}
                          alt={item.product_name_snapshot}
                          style={[styles.itemImage, { backgroundColor: colors.backgroundSelected, borderColor: colors.border }]}
                          fallbackLabel={item.product_name_snapshot}
                        />
                        <View style={styles.itemBody}>
                          <Text style={[styles.itemTitle, { color: colors.text }]}>{item.product_name_snapshot}</Text>
                          <Text style={[styles.itemArtisan, { color: colors.textSecondary }]}>
                            Artisan: {item.artisan_name_snapshot}
                          </Text>

                          {showVariantTitle ? (
                            <Text style={[styles.itemVariant, { color: colors.textSecondary }]}>
                              Variant: {item.variant_title_snapshot}
                            </Text>
                          ) : null}

                          {variations.length > 0 ? (
                            <View style={styles.variationsWrap}>
                              {variations.map(([k, v]) => (
                                <View key={`${k}:${v}`} style={[styles.variationPill, { backgroundColor: colors.backgroundSelected, borderColor: colors.border }]}>
                                  <Text style={[styles.variationText, { color: colors.text }]}>
                                    {k}: {v}
                                  </Text>
                                </View>
                              ))}
                            </View>
                          ) : null}

                          <View style={styles.itemPriceRow}>
                            <Text style={[styles.itemQtyPrice, { color: colors.textSecondary }]}>
                              Qty: {item.quantity} × {formatEtbPrice(item.unit_price_etb)}
                            </Text>
                            <Text style={[styles.itemLineTotal, { color: colors.secondaryAccent }]}>
                              {formatEtbPrice(item.line_total_etb)}
                            </Text>
                          </View>
                        </View>
                      </View>
                    </React.Fragment>
                  );
                })}
              </View>
            </View>

            {/* Immutable Delivery Address Snapshot */}
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Delivery Address Snapshot</Text>
              {detail.address ? (
                <View style={[styles.card, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
                  <Text style={[styles.addressRecipient, { color: colors.text }]}>
                    {detail.address.recipient_name}
                  </Text>
                  <Text style={[styles.addressPhone, { color: colors.textSecondary }]}>{detail.address.phone_number}</Text>
                  <Text style={[styles.addressLine, { color: colors.text }]}>
                    {detail.address.street_address}, {detail.address.city},{' '}
                    {detail.address.region}
                  </Text>
                  {detail.address.delivery_instructions ? (
                    <Text style={[styles.addressNote, { color: colors.textSecondary }]}>
                      Instructions: {detail.address.delivery_instructions}
                    </Text>
                  ) : null}
                </View>
              ) : (
                <View style={[styles.card, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
                  <Text style={[styles.emptyInlineText, { color: colors.textSecondary }]}>
                    Delivery address snapshot unavailable for this order.
                  </Text>
                </View>
              )}
            </View>

            {/* Payment Actions & Payment Records */}
            <OrderPaymentSection
              detail={detail}
              customerId={activeCustomerId}
              accessToken={accessToken}
              isActiveCustomer={isActiveCustomer}
              onRefreshOrder={handlePaymentRefreshOrder}
              onApplyVerifyResult={handleApplyPaymentVerifyResult}
            />

            {/* Real Delivery & Tracking Timeline */}
            <OrderTrackingTimeline
              orderStatus={detail.order.order_status}
              delivery={detail.delivery}
              trackingEvents={detail.tracking_events}
              cancellationReason={detail.order.cancellation_reason}
            />

            <View style={styles.bottomActions}>
              <Pressable
                onPress={() => router.replace('/orders')}
                style={({ pressed }) => [styles.secondaryButton, { backgroundColor: colors.backgroundElement, borderColor: colors.secondaryAccent }, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Back to My Orders">
                <Text style={[styles.secondaryButtonText, { color: colors.secondaryAccent }]}>Back to My Orders</Text>
              </Pressable>

              {justCreated ? (
                <Pressable
                  onPress={() => router.replace('/')}
                  style={({ pressed }) => [styles.primaryButton, { backgroundColor: colors.secondaryAccent }, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel="Continue Shopping">
                  <Text style={[styles.primaryButtonText, { color: colors.background }]}>Continue Shopping</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        </ScrollView>
      ) : null}
    </SafeAreaView>
  );
}

function InfoRow({
  label,
  value,
  bold = false,
  highlight = false,
}: {
  label: string;
  value: string;
  bold?: boolean;
  highlight?: boolean;
}) {
  const colors = useThemeColors();
  return (
    <View style={styles.infoRow}>
      <Text style={[styles.infoLabel, { color: colors.textSecondary }]}>{label}</Text>
      <Text
        style={[
          styles.infoValue,
          { color: colors.text },
          bold && styles.infoValueBold,
          highlight && [styles.infoValueHighlight, { color: colors.secondaryAccent }],
        ]}>
        {value}
      </Text>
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
    fontSize: 19,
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
    gap: Spacing.lg,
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
    backgroundColor: '#FBEAEA',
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
  confirmationCard: {
    backgroundColor: Palette.forestGreenSoft,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.forestGreen,
    padding: Spacing.lg,
    gap: Spacing.xs,
  },
  confirmationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  confirmationIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Palette.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmationCopy: {
    flex: 1,
    gap: 2,
  },
  confirmationTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 17,
    color: Palette.forestGreenDark,
  },
  confirmationRef: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12.5,
    color: Palette.forestGreen,
  },
  confirmationBody: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 19,
    color: Palette.forestGreenDark,
    marginTop: 2,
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
    fontFamily: FontFamilies.headingBold,
    fontSize: 18,
    color: Palette.charcoal,
  },
  sectionCount: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12.5,
    color: Palette.forestGreen,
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
  listGap: {
    gap: Spacing.sm,
  },
  divider: {
    height: 1,
    backgroundColor: Palette.border,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  infoLabel: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    color: Palette.textSecondary,
  },
  infoValue: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13.5,
    color: Palette.charcoal,
    textAlign: 'right',
  },
  infoValueBold: {
    fontFamily: FontFamilies.bodySemiBold,
  },
  infoValueHighlight: {
    fontFamily: FontFamilies.bodyBold,
    fontSize: 16,
    color: Palette.forestGreen,
  },
  cancelNoteBox: {
    backgroundColor: '#FBEAEA',
    borderRadius: Radius.md,
    padding: Spacing.sm,
    gap: 2,
    marginTop: Spacing.xs,
  },
  cancelNoteTitle: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12,
    color: Palette.error,
  },
  cancelNoteBody: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
    color: Palette.charcoal,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.md,
  },
  itemImage: {
    width: 68,
    height: 68,
    borderRadius: Radius.md,
    backgroundColor: Palette.surfaceMuted,
  },
  itemBody: {
    flex: 1,
    gap: 3,
  },
  itemTitle: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14.5,
    lineHeight: 19,
    color: Palette.charcoal,
  },
  itemArtisan: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    color: Palette.textSecondary,
  },
  itemVariant: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 11.5,
    color: Palette.textSecondary,
  },
  variationsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
    marginTop: 2,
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
  itemPriceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    marginTop: 4,
  },
  itemQtyPrice: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
    color: Palette.textSecondary,
  },
  itemLineTotal: {
    fontFamily: FontFamilies.bodyBold,
    fontSize: 13.5,
    color: Palette.forestGreen,
  },
  addressRecipient: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15,
    color: Palette.charcoal,
  },
  addressPhone: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    color: Palette.textSecondary,
  },
  addressLine: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    lineHeight: 19,
    color: Palette.charcoal,
  },
  addressNote: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
    color: Palette.textMuted,
    marginTop: 2,
  },
  emptyInlineText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    color: Palette.textSecondary,
  },
  bottomActions: {
    gap: Spacing.sm,
    paddingTop: Spacing.xs,
  },
  primaryButton: {
    backgroundColor: Palette.terracotta,
    paddingHorizontal: Spacing.xl,
    paddingVertical: 12,
    borderRadius: Radius.pill,
    alignItems: 'center',
  },
  primaryButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.surface,
  },
  secondaryButton: {
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.forestGreen,
    paddingHorizontal: Spacing.xl,
    paddingVertical: 11,
    borderRadius: Radius.pill,
    alignItems: 'center',
  },
  secondaryButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.forestGreen,
  },
  pressed: {
    opacity: 0.85,
  },
});
