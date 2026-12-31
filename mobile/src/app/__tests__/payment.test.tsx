/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('expo-linking', () => ({
  getInitialURL: jest.fn().mockResolvedValue(null),
  addEventListener: jest.fn(() => ({ remove: jest.fn() })),
}));

jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) },
  useFocusEffect: () => {},
  useLocalSearchParams: jest.fn(),
}));

jest.mock('expo-web-browser', () => ({
  openBrowserAsync: jest.fn().mockResolvedValue({ type: 'opened' }),
}));

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children, ...props }: any) => {
    const React = require('react');
    return React.createElement('View', props, children);
  },
}));

jest.mock('@/components/home/TibebAccentStrip', () => ({
  TibebAccentStrip: () => null,
}));

jest.mock('@/components/orders/OrderStatusBadge', () => ({
  OrderStatusBadge: () => null,
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/context/ThemeContext', () => ({
  useThemeContext: jest.fn(),
  useThemeColors: jest.fn(),
}));

jest.mock('@/services/ordersApi', () => ({
  formatOrderError: jest.fn((err: any) => err?.message || 'Could not load order.'),
  getCustomerOrder: jest.fn(),
}));

jest.mock('@/services/paymentsApi', () => ({
  formatPaymentError: jest.fn((err: any) => err?.message || 'Payment failed.'),
  initiateOrderPayment: jest.fn(),
  isValidPaymentTxRef: jest.fn(() => true),
  verifyOrderPayment: jest.fn(),
}));

jest.mock('@/services/productsApi', () => ({
  isValidUuid: jest.fn((id: string) => id.startsWith('valid-')),
}));

jest.mock('@/utils/paymentAttemptStorage', () => ({
  applyVerifyResultToOrderDetail: jest.fn((prev: any) => prev),
  clearStoredPaymentAttempt: jest.fn().mockResolvedValue(undefined),
  CONFIRMED_ORDER_STATUSES: new Set(['confirmed', 'processing', 'shipped', 'delivered']),
  isMatchingPaymentDeepLink: jest.fn(() => false),
  isValidHttpsCheckoutUrl: jest.fn(() => true),
  readStoredPaymentAttempt: jest.fn().mockResolvedValue(null),
  resolveConfiguredHttpsReturnUrl: jest.fn(() => undefined),
  saveStoredPaymentAttempt: jest.fn().mockResolvedValue(undefined),
}));

import ChapaPaymentScreen from '@/app/payment';
import { Colors, Palette } from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';
import { getCustomerOrder } from '@/services/ordersApi';
import { initiateOrderPayment, verifyOrderPayment } from '@/services/paymentsApi';
import { getPaymentStatusMeta } from '@/utils/orderFormatting';
import { useLocalSearchParams } from 'expo-router';

const mockedUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockedUseThemeContext = useThemeContext as jest.MockedFunction<typeof useThemeContext>;
const mockedUseThemeColors = useThemeColors as jest.MockedFunction<typeof useThemeColors>;
const mockedUseParams = useLocalSearchParams as jest.MockedFunction<typeof useLocalSearchParams>;
const mockedGetOrder = getCustomerOrder as jest.MockedFunction<typeof getCustomerOrder>;
const mockedInitiate = initiateOrderPayment as jest.MockedFunction<typeof initiateOrderPayment>;
const mockedVerify = verifyOrderPayment as jest.MockedFunction<typeof verifyOrderPayment>;

const lightColors = { ...Colors.light };
const darkColors = { ...Colors.dark };

function setTheme(resolvedTheme: 'light' | 'dark') {
  mockedUseThemeColors.mockReturnValue((resolvedTheme === 'dark' ? darkColors : lightColors) as any);
  mockedUseThemeContext.mockReturnValue({
    preference: resolvedTheme,
    setPreference: jest.fn(),
    resolvedTheme,
    isThemeReady: true,
  } as any);
}

function flatStyle(node: { props: { style?: any } }) {
  return StyleSheet.flatten(node.props.style) ?? {};
}

function makeOrderDetail(orderStatus = 'pending', payments: any[] = []) {
  return {
    order: {
      id: 'valid-order-1',
      order_reference: 'AC-2026-001',
      order_status: orderStatus,
      total_etb: 1500,
      total_quantity: 2,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    },
    items: [],
    payments,
  };
}

function setCustomerAuth() {
  mockedUseAuth.mockReturnValue({
    isAuthenticated: true,
    user: { id: 'cust-1', role: 'customer', account_status: 'active' },
    accessToken: 'token-1',
  } as any);
}

beforeEach(() => {
  jest.clearAllMocks();
  setTheme('light');
  setCustomerAuth();
  mockedUseParams.mockReturnValue({ orderId: 'valid-order-1', created: '1' });
  mockedGetOrder.mockResolvedValue(makeOrderDetail('pending', []) as any);
  mockedInitiate.mockResolvedValue({
    tx_ref: 'tx-new-1',
    checkout_url: 'https://checkout.chapa.co/pay/1',
  } as any);
  mockedVerify.mockResolvedValue({
    tx_ref: 'tx-1',
    payment_status: 'pending',
    order_status: 'pending',
    is_server_verified: false,
    requires_refund_review: false,
  } as any);
});

afterEach(() => {
  cleanup();
});

describe('ChapaPaymentScreen theme migration', () => {
  it('styles guest state in light and dark modes', async () => {
    mockedUseAuth.mockReturnValue({ isAuthenticated: false, user: null, accessToken: null } as any);
    setTheme('light');
    const view = await render(<ChapaPaymentScreen />);

    expect(flatStyle(screen.getByTestId('payment-screen'))).toMatchObject({ backgroundColor: Palette.warmIvory });
    expect(flatStyle(screen.getByTestId('payment-state-card'))).toMatchObject({
      backgroundColor: Palette.surface,
      borderColor: Palette.border,
    });
    expect(flatStyle(screen.getByTestId('payment-primary-button'))).toMatchObject({
      backgroundColor: Palette.terracotta,
    });

    setTheme('dark');
    await view.rerender(<ChapaPaymentScreen />);

    expect(flatStyle(screen.getByTestId('payment-screen'))).toMatchObject({ backgroundColor: darkColors.background });
    expect(flatStyle(screen.getByTestId('payment-back-button'))).toMatchObject({
      backgroundColor: darkColors.backgroundElement,
      borderColor: darkColors.border,
    });
    expect(flatStyle(screen.getByText('Chapa Payment'))).toMatchObject({ color: darkColors.text });
    expect(flatStyle(screen.getByTestId('payment-state-card'))).toMatchObject({
      backgroundColor: darkColors.backgroundElement,
      borderColor: darkColors.border,
    });
    expect(flatStyle(screen.getByText('Sign In Required'))).toMatchObject({ color: darkColors.text });
    expect(flatStyle(screen.getByTestId('payment-primary-button'))).toMatchObject({
      backgroundColor: darkColors.accent,
    });
  });

  it('styles non-customer and invalid order ID states in dark mode', async () => {
    mockedUseAuth.mockReturnValue({
      isAuthenticated: true,
      user: { id: 'art-1', role: 'artisan', account_status: 'active' },
      accessToken: 'token-1',
    } as any);
    setTheme('dark');
    const roleView = await render(<ChapaPaymentScreen />);
    expect(flatStyle(screen.getByText('Customer Account Required'))).toMatchObject({ color: darkColors.text });
    await roleView.unmount();

    setCustomerAuth();
    mockedUseParams.mockReturnValue({ orderId: 'bad-id' });
    await render(<ChapaPaymentScreen />);
    expect(flatStyle(screen.getByText('Invalid Payment Link'))).toMatchObject({ color: darkColors.text });
  });

  it('styles loading and load-error states (+ retry) in light and dark modes', async () => {
    mockedGetOrder.mockReturnValueOnce(new Promise(() => {}) as any);
    setTheme('light');
    const loadView = await render(<ChapaPaymentScreen />);
    expect(flatStyle(screen.getByText('Loading Order for Payment'))).toMatchObject({ color: Palette.charcoal });
    setTheme('dark');
    await loadView.rerender(<ChapaPaymentScreen />);
    expect(flatStyle(screen.getByText('Loading Order for Payment'))).toMatchObject({ color: darkColors.text });
    await loadView.unmount();

    mockedGetOrder.mockRejectedValueOnce(new Error('Load failed'));
    setTheme('light');
    const errView = await render(<ChapaPaymentScreen />);
    await waitFor(() => expect(screen.getByText('Could Not Load Order')).toBeTruthy());
    expect(flatStyle(screen.getByTestId('payment-state-card'))).toMatchObject({
      backgroundColor: Palette.surface,
      borderColor: Palette.border,
    });
    setTheme('dark');
    await errView.rerender(<ChapaPaymentScreen />);
    expect(flatStyle(screen.getByTestId('payment-state-card'))).toMatchObject({
      backgroundColor: darkColors.backgroundElement,
      borderColor: darkColors.border,
    });
    expect(flatStyle(screen.getByText('Go to My Orders'))).toMatchObject({
      color: darkColors.secondaryAccent,
    });

    mockedGetOrder.mockResolvedValueOnce(makeOrderDetail('pending', []) as any);
    fireEvent.press(screen.getByTestId('payment-primary-button'));
    await waitFor(() => expect(screen.getByTestId('payment-summary-card')).toBeTruthy());
  });

  it('styles summary card, created notice, primary button, and switches live Light -> Dark -> Light', async () => {
    setTheme('light');
    const view = await render(<ChapaPaymentScreen />);
    await waitFor(() => expect(screen.getByTestId('payment-summary-card')).toBeTruthy());

    expect(flatStyle(screen.getByTestId('payment-created-notice-card'))).toMatchObject({
      backgroundColor: Palette.forestGreenSoft,
      borderColor: Palette.forestGreen,
    });
    expect(flatStyle(screen.getByTestId('payment-summary-card'))).toMatchObject({
      backgroundColor: Palette.surface,
      borderColor: Palette.border,
    });
    expect(flatStyle(screen.getByTestId('payment-summary-divider'))).toMatchObject({
      backgroundColor: Palette.border,
    });
    expect(flatStyle(screen.getByTestId('payment-primary-button'))).toMatchObject({
      backgroundColor: Palette.terracotta,
    });

    setTheme('dark');
    await view.rerender(<ChapaPaymentScreen />);

    expect(flatStyle(screen.getByTestId('payment-created-notice-card'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.secondaryAccent,
    });
    expect(flatStyle(screen.getByTestId('payment-summary-card'))).toMatchObject({
      backgroundColor: darkColors.backgroundElement,
      borderColor: darkColors.border,
    });
    expect(flatStyle(screen.getByText('AC-2026-001'))).toMatchObject({ color: darkColors.text });
    expect(flatStyle(screen.getByText('Order Reference'))).toMatchObject({ color: darkColors.textSecondary });
    expect(flatStyle(screen.getByTestId('payment-summary-divider'))).toMatchObject({
      backgroundColor: darkColors.border,
    });
    expect(flatStyle(screen.getByTestId('payment-primary-button'))).toMatchObject({
      backgroundColor: darkColors.accent,
    });
    expect(flatStyle(screen.getByText('Pay with Chapa'))).toMatchObject({ color: Palette.surface });

    setTheme('light');
    await view.rerender(<ChapaPaymentScreen />);
    expect(flatStyle(screen.getByTestId('payment-screen'))).toMatchObject({ backgroundColor: Palette.warmIvory });
  });

  it.each([
    ['succeeded', true, 'confirmed', 'Paid', darkColors.secondaryAccent],
    ['pending', false, 'pending', 'Payment Pending', darkColors.accent],
    ['failed', false, 'pending', 'Payment Failed', darkColors.error],
    ['refunded', false, 'cancelled', 'Refunded', darkColors.textSecondary],
  ] as const)(
    'maps %s payment status tone cleanly in dark mode',
    async (status, verified, orderStatus, label, expectedTextColor) => {
      setTheme('dark');
      mockedGetOrder.mockResolvedValue(
        makeOrderDetail(orderStatus, [
          { id: 'p-1', payment_status: status, is_server_verified: verified, tx_ref: 'tx-1' },
        ]) as any
      );
      await render(<ChapaPaymentScreen />);
      await waitFor(() => expect(screen.getByTestId('payment-status-pill')).toBeTruthy());

      expect(flatStyle(screen.getByTestId('payment-status-pill'))).toMatchObject({
        backgroundColor: darkColors.backgroundSelected,
      });
      expect(flatStyle(screen.getByText(label))).toMatchObject({ color: expectedTextColor });
    }
  );

  it('styles refund review card (and raw hex preservation in light mode)', async () => {
    mockedGetOrder.mockResolvedValue(
      makeOrderDetail('cancelled', [
        {
          id: 'p-ref',
          payment_status: 'succeeded',
          is_server_verified: true,
          requires_refund_review: true,
          tx_ref: 'tx-ref',
        },
      ]) as any
    );
    setTheme('light');
    const view = await render(<ChapaPaymentScreen />);
    await waitFor(() => expect(screen.getByTestId('payment-refund-card')).toBeTruthy());

    expect(flatStyle(screen.getByTestId('payment-refund-card'))).toMatchObject({
      backgroundColor: '#F7EEDB',
      borderColor: Palette.gold,
    });
    expect(flatStyle(screen.getByText('Payment Received — Refund Review Required'))).toMatchObject({
      color: '#8A5B14',
    });

    setTheme('dark');
    await view.rerender(<ChapaPaymentScreen />);

    expect(flatStyle(screen.getByTestId('payment-refund-card'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.accent,
    });
    expect(flatStyle(screen.getByText('Payment Received — Refund Review Required'))).toMatchObject({
      color: darkColors.accent,
    });
  });

  it('styles verified success card, orphaned active-attempt card, and failed warning card', async () => {
    mockedGetOrder.mockResolvedValueOnce(
      makeOrderDetail('confirmed', [
        {
          id: 'p-ok',
          payment_status: 'succeeded',
          is_server_verified: true,
          verified_at: '2026-01-01T12:00:00.000Z',
          tx_ref: 'tx-ok',
        },
      ]) as any
    );
    setTheme('dark');
    const okView = await render(<ChapaPaymentScreen />);
    await waitFor(() => expect(screen.getByTestId('payment-success-card')).toBeTruthy());
    expect(flatStyle(screen.getByTestId('payment-success-card'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.secondaryAccent,
    });
    await okView.unmount();

    mockedGetOrder.mockResolvedValueOnce(
      makeOrderDetail('pending', [
        { id: 'p-act', payment_status: 'pending', is_server_verified: false, tx_ref: 'tx-act' },
      ]) as any
    );
    const orphanView = await render(<ChapaPaymentScreen />);
    await waitFor(() => expect(screen.getByTestId('payment-refund-card')).toBeTruthy());
    expect(flatStyle(screen.getByTestId('payment-refund-card'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.accent,
    });
    await orphanView.unmount();

    mockedGetOrder.mockResolvedValueOnce(
      makeOrderDetail('pending', [
        { id: 'p-fail', payment_status: 'failed', is_server_verified: false, tx_ref: 'tx-fail' },
      ]) as any
    );
    setTheme('light');
    const failView = await render(<ChapaPaymentScreen />);
    await waitFor(() => expect(screen.getByTestId('payment-warning-card')).toBeTruthy());
    expect(flatStyle(screen.getByTestId('payment-warning-card'))).toMatchObject({
      backgroundColor: '#FBEAEA',
      borderColor: Palette.error,
    });
    setTheme('dark');
    await failView.rerender(<ChapaPaymentScreen />);
    expect(flatStyle(screen.getByTestId('payment-warning-card'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.error,
    });
  });

  it('styles info/error banners and verify button while preserving verifyOrderPayment and initiateOrderPayment', async () => {
    setTheme('dark');
    mockedGetOrder.mockResolvedValue(
      makeOrderDetail('pending', [
        { id: 'p-1', payment_status: 'pending', is_server_verified: false, tx_ref: 'tx-1' },
      ]) as any
    );
    await render(<ChapaPaymentScreen />);
    await waitFor(() => expect(screen.getByTestId('payment-verify-button')).toBeTruthy());

    expect(flatStyle(screen.getByTestId('payment-verify-button'))).toMatchObject({
      backgroundColor: darkColors.backgroundElement,
      borderColor: darkColors.secondaryAccent,
    });
    expect(flatStyle(screen.getByText('Verify Payment Status'))).toMatchObject({
      color: darkColors.secondaryAccent,
    });

    fireEvent.press(screen.getByTestId('payment-verify-button'));
    await waitFor(() => expect(screen.getByTestId('payment-info-banner')).toBeTruthy());
    expect(mockedVerify).toHaveBeenCalledWith('token-1', 'tx-1', expect.any(AbortSignal));
    expect(flatStyle(screen.getByTestId('payment-info-banner'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.secondaryAccent,
    });

    mockedVerify.mockRejectedValueOnce(new Error('Verify failed'));
    fireEvent.press(screen.getByTestId('payment-verify-button'));
    await waitFor(() => expect(screen.getByTestId('payment-error-banner')).toBeTruthy());
    expect(flatStyle(screen.getByTestId('payment-error-banner'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.error,
    });
    expect(flatStyle(screen.getByText('Verify failed'))).toMatchObject({ color: darkColors.error });
  });

  it('preserves getPaymentStatusMeta() light output unchanged', () => {
    expect(getPaymentStatusMeta('succeeded', true).bg).toBe(Palette.forestGreenSoft);
    expect(getPaymentStatusMeta('pending', false).bg).toBe('#F7EEDB');
    expect(getPaymentStatusMeta('failed', false).bg).toBe('#FBEAEA');
    expect(getPaymentStatusMeta('refunded', false).bg).toBe(Palette.surfaceMuted);
  });
});
