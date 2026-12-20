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
import { formatEtbPrice } from '@/data/homeData';
import { formatOrderError, getCustomerOrder } from '@/services/ordersApi';
import { isValidUuid } from '@/services/productsApi';
import { CustomerOrderDetailResult } from '@/types/order';
import {
  formatOrderDate,
  formatVariationEntries,
  getPaymentStatusMeta,
  humanizeCodeLabel,
} from '@/utils/orderFormatting';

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
      options?: { isRefresh?: boolean }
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

      if (mountedRef.current) {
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
        setError(formatOrderError(err));
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
        if (
          mountedRef.current &&
          epochRef.current === capturedEpoch &&
          ownerCustomerIdRef.current === expectedCustomerId
        ) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    []
  );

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
      <View style={styles.confirmationCard}>
        <View style={styles.confirmationHeader}>
          <View style={styles.confirmationIcon}>
            <Ionicons
              name="checkmark-circle-outline"
              size={24}
              color={Palette.forestGreen}
            />
          </View>
          <View style={styles.confirmationCopy}>
            <Text style={styles.confirmationTitle}>Order Placed Successfully</Text>
            {displayRef ? (
              <Text style={styles.confirmationRef}>
                {displayRef}
                {displayTotal !== null ? ` · ${formatEtbPrice(displayTotal)}` : ''}
              </Text>
            ) : null}
          </View>
        </View>
        <Text style={styles.confirmationBody}>
          Your order has been placed. Payment integration is coming next. Your order is
          currently awaiting payment.
        </Text>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Pressable
          onPress={handleGoBack}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Back to My Orders">
          <Ionicons name="arrow-back" size={21} color={Palette.charcoal} />
        </Pressable>

        <Text style={styles.headerTitle} numberOfLines={1}>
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
          <View style={styles.stateCard}>
            <Ionicons name="lock-closed-outline" size={34} color={Palette.forestGreen} />
            <Text style={styles.stateTitle}>Sign In Required</Text>
            <Text style={styles.stateText}>
              Sign in with your customer account to view this order.
            </Text>
            <Pressable
              onPress={() => router.replace('/login')}
              style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Sign In">
              <Text style={styles.primaryButtonText}>Sign In</Text>
            </Pressable>
          </View>
        </View>
      ) : isNonCustomerRole ? (
        <View style={styles.centerWrapper}>
          <View style={styles.stateCard}>
            <Ionicons name="person-circle-outline" size={34} color={Palette.forestGreen} />
            <Text style={styles.stateTitle}>Customer Account Required</Text>
            <Text style={styles.stateText}>
              Customer order details are available for customer accounts only.
            </Text>
            <Pressable
              onPress={() => router.replace('/orders')}
              style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Return to Orders">
              <Text style={styles.primaryButtonText}>Return to Orders</Text>
            </Pressable>
          </View>
        </View>
      ) : !isValidOrderId ? (
        <View style={styles.centerWrapper}>
          <View style={styles.stateCard}>
            <Ionicons name="alert-circle-outline" size={34} color={Palette.error} />
            <Text style={styles.stateTitle}>Invalid Order Link</Text>
            <Text style={styles.stateText}>
              The requested order identifier is not valid.
            </Text>
            <Pressable
              onPress={() => router.replace('/orders')}
              style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Return to My Orders">
              <Text style={styles.primaryButtonText}>Return to My Orders</Text>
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
            <View style={styles.stateCard}>
              <ActivityIndicator size="large" color={Palette.terracotta} />
              <Text style={styles.stateTitle}>Loading Order Details</Text>
              <Text style={styles.stateText}>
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
            <View style={styles.stateCard}>
              <Ionicons name="cloud-offline-outline" size={34} color={Palette.error} />
              <Text style={styles.stateTitle}>Could Not Load Order Details</Text>
              <Text style={styles.stateText}>{error}</Text>
              <View style={styles.errorActions}>
                <Pressable
                  onPress={() => {
                    if (activeCustomerId) {
                      void loadOrderDetail(activeCustomerId, orderId, { isRefresh: false });
                    }
                  }}
                  style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel="Retry loading order details">
                  <Text style={styles.primaryButtonText}>Retry</Text>
                </Pressable>
                <Pressable
                  onPress={() => router.replace('/orders')}
                  style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel="Go to My Orders">
                  <Text style={styles.secondaryButtonText}>Go to My Orders</Text>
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
              tintColor={Palette.terracotta}
            />
          }
          showsVerticalScrollIndicator={false}>
          <View style={styles.innerColumn}>
            {renderPostCheckoutBanner()}

            {error ? (
              <View style={styles.inlineErrorBanner}>
                <Ionicons name="alert-circle-outline" size={17} color={Palette.error} />
                <Text style={styles.inlineErrorText}>{error}</Text>
              </View>
            ) : null}

            {/* Order Information */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Order Summary</Text>
              <View style={styles.card}>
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
                <View style={styles.divider} />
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
                    <View style={styles.divider} />
                    <InfoRow
                      label="Cancelled On"
                      value={formatOrderDate(detail.order.cancelled_at, true)}
                    />
                  </>
                ) : null}
                {detail.order.cancellation_reason ? (
                  <View style={styles.cancelNoteBox}>
                    <Text style={styles.cancelNoteTitle}>Cancellation Reason</Text>
                    <Text style={styles.cancelNoteBody}>
                      {detail.order.cancellation_reason}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>

            {/* Immutable Order Item Snapshots */}
            <View style={styles.section}>
              <View style={styles.sectionHeaderRow}>
                <Text style={styles.sectionTitle}>Order Items</Text>
                <Text style={styles.sectionCount}>
                  {detail.items.length} {detail.items.length === 1 ? 'item' : 'items'}
                </Text>
              </View>
              <View style={styles.card}>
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
                          style={styles.itemImage}
                          fallbackLabel={item.product_name_snapshot}
                        />
                        <View style={styles.itemBody}>
                          <Text style={styles.itemTitle}>{item.product_name_snapshot}</Text>
                          <Text style={styles.itemArtisan}>
                            Artisan: {item.artisan_name_snapshot}
                          </Text>

                          {showVariantTitle ? (
                            <Text style={styles.itemVariant}>
                              Variant: {item.variant_title_snapshot}
                            </Text>
                          ) : null}

                          {variations.length > 0 ? (
                            <View style={styles.variationsWrap}>
                              {variations.map(([k, v]) => (
                                <View key={`${k}:${v}`} style={styles.variationPill}>
                                  <Text style={styles.variationText}>
                                    {k}: {v}
                                  </Text>
                                </View>
                              ))}
                            </View>
                          ) : null}

                          <View style={styles.itemPriceRow}>
                            <Text style={styles.itemQtyPrice}>
                              Qty: {item.quantity} × {formatEtbPrice(item.unit_price_etb)}
                            </Text>
                            <Text style={styles.itemLineTotal}>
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
              <Text style={styles.sectionTitle}>Delivery Address Snapshot</Text>
              {detail.address ? (
                <View style={styles.card}>
                  <Text style={styles.addressRecipient}>
                    {detail.address.recipient_name}
                  </Text>
                  <Text style={styles.addressPhone}>{detail.address.phone_number}</Text>
                  <Text style={styles.addressLine}>
                    {detail.address.street_address}, {detail.address.city},{' '}
                    {detail.address.region}
                  </Text>
                  {detail.address.delivery_instructions ? (
                    <Text style={styles.addressNote}>
                      Instructions: {detail.address.delivery_instructions}
                    </Text>
                  ) : null}
                </View>
              ) : (
                <View style={styles.card}>
                  <Text style={styles.emptyInlineText}>
                    Delivery address snapshot unavailable for this order.
                  </Text>
                </View>
              )}
            </View>

            {/* Payment Records or Honest Pending State */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Payment</Text>
              {detail.payments.length === 0 ? (
                <View style={styles.pendingPaymentCard}>
                  <View style={styles.pendingPaymentHeader}>
                    <Ionicons name="time-outline" size={20} color="#8A5B14" />
                    <Text style={styles.pendingPaymentTitle}>
                      Payment Pending — Chapa Integration Coming Soon
                    </Text>
                  </View>
                  <Text style={styles.pendingPaymentBody}>
                    No payment has been charged for this order yet. Online payment via Chapa
                    will be enabled in the next phase.
                  </Text>
                </View>
              ) : (
                <View style={styles.listGap}>
                  {detail.payments.map((payment) => {
                    const paymentMeta = getPaymentStatusMeta(
                      payment.payment_status,
                      payment.is_server_verified
                    );
                    return (
                      <View key={payment.id} style={styles.card}>
                        <View style={styles.paymentTopRow}>
                          <Text style={styles.paymentProvider}>
                            {humanizeCodeLabel(payment.provider)}
                          </Text>
                          <View
                            style={[
                              styles.paymentPill,
                              { backgroundColor: paymentMeta.bg },
                            ]}>
                            <Text
                              style={[
                                styles.paymentPillText,
                                { color: paymentMeta.text },
                              ]}>
                              {paymentMeta.label}
                            </Text>
                          </View>
                        </View>
                        <InfoRow label="Transaction Ref" value={payment.tx_ref} />
                        <InfoRow
                          label="Amount"
                          value={formatEtbPrice(payment.amount_etb)}
                          bold
                        />
                        {payment.is_server_verified && payment.provider_reference ? (
                          <InfoRow
                            label="Provider Ref"
                            value={payment.provider_reference}
                          />
                        ) : null}
                        {payment.is_server_verified && payment.verified_at ? (
                          <InfoRow
                            label="Verified On"
                            value={formatOrderDate(payment.verified_at, true)}
                          />
                        ) : null}
                        {payment.failure_reason ? (
                          <Text style={styles.paymentFailure}>
                            Failure reason: {payment.failure_reason}
                          </Text>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              )}
            </View>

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
                style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Back to My Orders">
                <Text style={styles.secondaryButtonText}>Back to My Orders</Text>
              </Pressable>

              {justCreated ? (
                <Pressable
                  onPress={() => router.replace('/')}
                  style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel="Continue Shopping">
                  <Text style={styles.primaryButtonText}>Continue Shopping</Text>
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
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text
        style={[
          styles.infoValue,
          bold && styles.infoValueBold,
          highlight && styles.infoValueHighlight,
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
  pendingPaymentCard: {
    backgroundColor: '#FBF5E8',
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: '#E5CE9A',
    padding: Spacing.lg,
    gap: Spacing.xs,
  },
  pendingPaymentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  pendingPaymentTitle: {
    flex: 1,
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: '#8A5B14',
  },
  pendingPaymentBody: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 19,
    color: Palette.charcoal,
  },
  paymentTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  paymentProvider: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14.5,
    color: Palette.charcoal,
  },
  paymentPill: {
    borderRadius: Radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  paymentPillText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11,
  },
  paymentFailure: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
    color: Palette.error,
    marginTop: 2,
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
