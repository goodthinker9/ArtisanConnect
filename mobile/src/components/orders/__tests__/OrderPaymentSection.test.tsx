/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('expo-linking', () => ({
  addEventListener: jest.fn(() => ({ remove: jest.fn() })),
}));

jest.mock('expo-router', () => ({
  useFocusEffect: () => {},
}));

jest.mock('expo-web-browser', () => ({
  openBrowserAsync: jest.fn().mockResolvedValue({ type: 'opened' }),
}));

jest.mock('@/context/ThemeContext', () => ({
  useThemeContext: jest.fn(),
  useThemeColors: jest.fn(),
}));

jest.mock('@/services/paymentsApi', () => ({
  formatPaymentError: jest.fn((err: any) => err?.message || 'Payment error'),
  initiateOrderPayment: jest.fn(),
  isValidPaymentTxRef: jest.fn(() => true),
  verifyOrderPayment: jest.fn(),
}));

jest.mock('@/utils/paymentAttemptStorage', () => ({
  clearStoredPaymentAttempt: jest.fn().mockResolvedValue(undefined),
  CONFIRMED_ORDER_STATUSES: new Set(['confirmed', 'processing', 'shipped', 'delivered']),
  isMatchingPaymentDeepLink: jest.fn(() => false),
  isValidHttpsCheckoutUrl: jest.fn(() => true),
  readStoredPaymentAttempt: jest.fn().mockResolvedValue(null),
  resolveConfiguredHttpsReturnUrl: jest.fn(() => undefined),
  saveStoredPaymentAttempt: jest.fn().mockResolvedValue(undefined),
}));

import { OrderPaymentSection } from '@/components/orders/OrderPaymentSection';
import { Colors, Palette } from '@/constants/theme';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';
import { initiateOrderPayment, verifyOrderPayment } from '@/services/paymentsApi';
import { CustomerOrderDetailResult, CustomerOrderPayment } from '@/types/order';
import * as WebBrowser from 'expo-web-browser';

const mockedUseThemeContext = useThemeContext as jest.MockedFunction<typeof useThemeContext>;
const mockedUseThemeColors = useThemeColors as jest.MockedFunction<typeof useThemeColors>;
const mockedInitiate = initiateOrderPayment as jest.MockedFunction<typeof initiateOrderPayment>;
const mockedVerify = verifyOrderPayment as jest.MockedFunction<typeof verifyOrderPayment>;
const mockedOpenBrowser = WebBrowser.openBrowserAsync as jest.MockedFunction<typeof WebBrowser.openBrowserAsync>;

const lightColors = { ...Colors.light };
const darkColors = { ...Colors.dark, error: '#E07A7A' };

function setTheme(resolvedTheme: 'light' | 'dark', colors = resolvedTheme === 'dark' ? darkColors : lightColors) {
  mockedUseThemeColors.mockReturnValue(colors as any);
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

function makePayment(overrides: Partial<CustomerOrderPayment> = {}): CustomerOrderPayment {
  return {
    id: 'pay-1',
    provider: 'chapa',
    tx_ref: 'tx-ref-123',
    amount_etb: 500,
    payment_status: 'pending',
    is_server_verified: false,
    provider_reference: null,
    verified_at: null,
    failure_reason: null,
    requires_refund_review: false,
    refund_review_reason: null,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  } as CustomerOrderPayment;
}

function makeDetail(
  orderStatus: CustomerOrderDetailResult['order']['order_status'],
  payments: CustomerOrderPayment[] = []
): CustomerOrderDetailResult {
  return {
    order: {
      id: 'order-1',
      order_number: 'AC-1001',
      order_status: orderStatus,
      total_etb: 500,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    },
    items: [],
    payments,
  } as unknown as CustomerOrderDetailResult;
}

const baseProps = {
  customerId: 'cust-1',
  accessToken: 'token-1',
  isActiveCustomer: true,
  onRefreshOrder: jest.fn().mockResolvedValue(undefined),
  onApplyVerifyResult: jest.fn(),
};

beforeEach(() => {
  jest.clearAllMocks();
  setTheme('light');
  baseProps.onRefreshOrder = jest.fn().mockResolvedValue(undefined);
  baseProps.onApplyVerifyResult = jest.fn();
  mockedOpenBrowser.mockResolvedValue({ type: 'opened' } as any);
  mockedInitiate.mockResolvedValue({
    tx_ref: 'tx-new-1',
    checkout_url: 'https://checkout.chapa.co/pay/123',
  } as any);
  mockedVerify.mockResolvedValue({
    tx_ref: 'tx-ref-123',
    payment_status: 'pending',
    order_status: 'pending',
    is_server_verified: false,
    requires_refund_review: false,
  } as any);
});

afterEach(() => {
  cleanup();
});

describe('OrderPaymentSection theme migration', () => {
  it('renders pending pay-now banner and primary button in light and dark modes', async () => {
    setTheme('light');
    const view = await render(<OrderPaymentSection {...baseProps} detail={makeDetail('pending', [])} />);

    expect(flatStyle(screen.getByTestId('payment-pending-banner'))).toMatchObject({
      backgroundColor: '#FFFBEB',
      borderColor: '#F3D695',
    });
    expect(flatStyle(screen.getByText('Payment Pending'))).toMatchObject({ color: '#8A5B14' });
    expect(flatStyle(screen.getByTestId('payment-primary-button'))).toMatchObject({
      backgroundColor: Palette.forestGreen,
    });
    expect(flatStyle(screen.getByText('Pay Now'))).toMatchObject({ color: Palette.surface });

    setTheme('dark');
    await view.rerender(<OrderPaymentSection {...baseProps} detail={makeDetail('pending', [])} />);

    expect(flatStyle(screen.getByTestId('payment-pending-banner'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.accent,
    });
    expect(flatStyle(screen.getByText('Payment Pending'))).toMatchObject({ color: darkColors.accent });
    expect(flatStyle(screen.getByTestId('payment-primary-button'))).toMatchObject({
      backgroundColor: darkColors.secondaryAccent,
    });
    expect(flatStyle(screen.getByText('Pay Now'))).toMatchObject({ color: Palette.surface });
  });

  it('renders active pending banner and secondary verify button in light and dark modes', async () => {
    const detail = makeDetail('pending', [makePayment({ payment_status: 'pending' })]);
    setTheme('light');
    const view = await render(<OrderPaymentSection {...baseProps} detail={detail} />);

    expect(flatStyle(screen.getByTestId('payment-secondary-button'))).toMatchObject({
      backgroundColor: '#FFFFFF',
      borderColor: Palette.forestGreen,
    });
    expect(flatStyle(screen.getByText('Verify Payment Status'))).toMatchObject({
      color: Palette.forestGreen,
    });

    setTheme('dark');
    await view.rerender(<OrderPaymentSection {...baseProps} detail={detail} />);

    expect(flatStyle(screen.getByTestId('payment-pending-banner'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.accent,
    });
    expect(flatStyle(screen.getByTestId('payment-secondary-button'))).toMatchObject({
      backgroundColor: darkColors.backgroundElement,
      borderColor: darkColors.secondaryAccent,
    });
    expect(flatStyle(screen.getByText('Verify Payment Status'))).toMatchObject({
      color: darkColors.secondaryAccent,
    });
  });

  it('renders failed banner and failure reason text in light and dark modes', async () => {
    const detail = makeDetail('pending', [
      makePayment({ payment_status: 'failed', failure_reason: 'Insufficient funds' }),
    ]);
    setTheme('light');
    const view = await render(<OrderPaymentSection {...baseProps} detail={detail} />);

    expect(flatStyle(screen.getByTestId('payment-failed-banner'))).toMatchObject({
      backgroundColor: '#FEF3F2',
      borderColor: '#FECDCA',
    });
    expect(flatStyle(screen.getByText('Previous Payment Failed'))).toMatchObject({ color: Palette.error });
    expect(flatStyle(screen.getByText('Insufficient funds'))).toMatchObject({ color: '#7A271A' });
    expect(flatStyle(screen.getByText('Failure reason: Insufficient funds'))).toMatchObject({ color: Palette.error });

    setTheme('dark');
    await view.rerender(<OrderPaymentSection {...baseProps} detail={detail} />);

    expect(flatStyle(screen.getByTestId('payment-failed-banner'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.error,
    });
    expect(flatStyle(screen.getByText('Previous Payment Failed'))).toMatchObject({ color: darkColors.error });
    expect(flatStyle(screen.getByText('Insufficient funds'))).toMatchObject({ color: darkColors.textSecondary });
    expect(flatStyle(screen.getByText('Failure reason: Insufficient funds'))).toMatchObject({ color: darkColors.error });
  });

  it('renders success banner and meta box divider in light and dark modes', async () => {
    const detail = makeDetail('confirmed', [
      makePayment({
        payment_status: 'succeeded',
        is_server_verified: true,
        provider_reference: 'prov-1',
        verified_at: '2026-01-01T12:00:00.000Z',
      }),
    ]);
    setTheme('light');
    const view = await render(<OrderPaymentSection {...baseProps} detail={detail} />);

    expect(flatStyle(screen.getByTestId('payment-success-banner'))).toMatchObject({
      backgroundColor: '#F2FAF4',
      borderColor: '#B8DEC4',
    });
    expect(flatStyle(screen.getByText('Payment Successful'))).toMatchObject({ color: Palette.forestGreen });
    expect(flatStyle(screen.getByTestId('payment-banner-meta-box'))).toMatchObject({
      borderTopColor: '#C9E6D2',
    });

    setTheme('dark');
    await view.rerender(<OrderPaymentSection {...baseProps} detail={detail} />);

    expect(flatStyle(screen.getByTestId('payment-success-banner'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.secondaryAccent,
    });
    expect(flatStyle(screen.getByText('Payment Successful'))).toMatchObject({ color: darkColors.secondaryAccent });
    expect(flatStyle(screen.getByTestId('payment-banner-meta-box'))).toMatchObject({
      borderTopColor: darkColors.border,
    });
  });

  it('renders refund review banner and refund-flagged pill in light and dark modes', async () => {
    const detail = makeDetail('cancelled', [
      makePayment({
        id: 'pay-refund',
        payment_status: 'succeeded',
        is_server_verified: true,
        requires_refund_review: true,
        refund_review_reason: 'Late payment after cancellation',
      }),
    ]);
    setTheme('light');
    const view = await render(<OrderPaymentSection {...baseProps} detail={detail} />);

    expect(flatStyle(screen.getByTestId('payment-refund-review-banner'))).toMatchObject({
      backgroundColor: '#FFF7ED',
      borderColor: '#FDBA74',
    });
    expect(flatStyle(screen.getByText('Refund Review Required'))).toMatchObject({ color: '#9A3412' });
    expect(flatStyle(screen.getByText('Late payment after cancellation'))).toMatchObject({ color: '#7C2D12' });
    expect(flatStyle(screen.getByTestId('payment-status-pill-pay-refund'))).toMatchObject({
      backgroundColor: '#FFEDD5',
    });
    expect(flatStyle(screen.getByText('Refund Review'))).toMatchObject({ color: '#9A3412' });

    setTheme('dark');
    await view.rerender(<OrderPaymentSection {...baseProps} detail={detail} />);

    expect(flatStyle(screen.getByTestId('payment-refund-review-banner'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.accent,
    });
    expect(flatStyle(screen.getByText('Refund Review Required'))).toMatchObject({ color: darkColors.accent });
    expect(flatStyle(screen.getByText('Late payment after cancellation'))).toMatchObject({
      color: darkColors.textSecondary,
    });
    expect(flatStyle(screen.getByTestId('payment-status-pill-pay-refund'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
    });
    expect(flatStyle(screen.getByText('Refund Review'))).toMatchObject({ color: darkColors.accent });
  });

  it('renders cancelled neutral banner in light and dark modes', async () => {
    const detail = makeDetail('cancelled', []);
    setTheme('light');
    const view = await render(<OrderPaymentSection {...baseProps} detail={detail} />);

    expect(flatStyle(screen.getByTestId('payment-neutral-banner'))).toMatchObject({
      backgroundColor: Palette.surface,
      borderColor: Palette.border,
    });
    expect(flatStyle(screen.getByText('Order Cancelled'))).toMatchObject({ color: Palette.error });

    setTheme('dark');
    await view.rerender(<OrderPaymentSection {...baseProps} detail={detail} />);

    expect(flatStyle(screen.getByTestId('payment-neutral-banner'))).toMatchObject({
      backgroundColor: darkColors.backgroundElement,
      borderColor: darkColors.border,
    });
    expect(flatStyle(screen.getByText('Order Cancelled'))).toMatchObject({ color: darkColors.error });
  });

  it('renders paid, pending, failed, and refunded history pills in dark mode', async () => {
    setTheme('dark');
    const detail = makeDetail('confirmed', [
      makePayment({ id: 'p-paid', payment_status: 'succeeded', is_server_verified: true }),
      makePayment({ id: 'p-pend', payment_status: 'pending' }),
      makePayment({ id: 'p-fail', payment_status: 'failed' }),
      makePayment({ id: 'p-ref', payment_status: 'refunded' }),
    ]);

    await render(<OrderPaymentSection {...baseProps} detail={detail} />);

    expect(flatStyle(screen.getByTestId('payment-history-card-p-paid'))).toMatchObject({
      backgroundColor: darkColors.backgroundElement,
      borderColor: darkColors.border,
    });
    expect(flatStyle(screen.getByTestId('payment-status-pill-p-paid'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
    });
    expect(flatStyle(screen.getByText('Paid'))).toMatchObject({ color: darkColors.secondaryAccent });

    expect(flatStyle(screen.getByTestId('payment-status-pill-p-pend'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
    });
    expect(flatStyle(screen.getAllByText('Payment Pending')[0])).toMatchObject({ color: darkColors.accent });

    expect(flatStyle(screen.getByTestId('payment-status-pill-p-fail'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
    });
    expect(flatStyle(screen.getByText('Payment Failed'))).toMatchObject({ color: darkColors.error });

    expect(flatStyle(screen.getByTestId('payment-status-pill-p-ref'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
    });
    expect(flatStyle(screen.getByText('Refunded'))).toMatchObject({ color: darkColors.textSecondary });
  });

  it('renders themed info and error feedback banners and preserves verify API behavior', async () => {
    setTheme('dark');
    const detail = makeDetail('pending', [makePayment({ payment_status: 'pending' })]);
    await render(<OrderPaymentSection {...baseProps} detail={detail} />);

    fireEvent.press(screen.getByTestId('payment-secondary-button'));
    await waitFor(() => expect(screen.getByTestId('payment-info-banner')).toBeTruthy());

    expect(mockedVerify).toHaveBeenCalledWith('token-1', 'tx-ref-123', expect.any(AbortSignal));
    expect(
      flatStyle(
        screen.getByText(
          'Payment is still awaiting confirmation from Chapa. Verify again shortly or resume checkout if available.'
        )
      )
    ).toMatchObject({ color: darkColors.secondaryAccent });

    mockedVerify.mockRejectedValueOnce(new Error('Verification failed'));
    fireEvent.press(screen.getByTestId('payment-secondary-button'));
    await waitFor(() => expect(screen.getByTestId('payment-error-banner')).toBeTruthy());

    expect(flatStyle(screen.getByTestId('payment-error-banner'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.error,
    });
    expect(flatStyle(screen.getByText('Verification failed'))).toMatchObject({
      color: darkColors.error,
    });
  });
});
