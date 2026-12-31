/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, render, screen } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

const mockIconCalls: Array<{ name: string; color: string }> = [];

jest.mock('@expo/vector-icons', () => ({
  Ionicons: ({ name, color }: { name: string; color: string }) => {
    mockIconCalls.push({ name, color });
    return null;
  },
}));

jest.mock('@/context/ThemeContext', () => ({
  useThemeContext: jest.fn(),
  useThemeColors: jest.fn(),
}));

import { OrderStatusBadge } from '@/components/orders/OrderStatusBadge';
import { Colors, Palette } from '@/constants/theme';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';
import { getOrderStatusMeta } from '@/utils/orderFormatting';

const mockedUseThemeContext = useThemeContext as jest.MockedFunction<typeof useThemeContext>;
const mockedUseThemeColors = useThemeColors as jest.MockedFunction<typeof useThemeColors>;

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

const KNOWN_STATUSES = [
  { status: 'pending', label: 'Pending', icon: 'time-outline', lightBg: Palette.terracottaSoft, lightText: Palette.terracottaDark, darkBg: darkColors.backgroundSelected, darkText: darkColors.accent },
  { status: 'confirmed', label: 'Confirmed', icon: 'checkmark-circle-outline', lightBg: Palette.forestGreenSoft, lightText: Palette.forestGreen, darkBg: darkColors.backgroundSelected, darkText: darkColors.secondaryAccent },
  { status: 'processing', label: 'Processing', icon: 'construct-outline', lightBg: '#F7EEDB', lightText: '#8A5B14', darkBg: darkColors.backgroundSelected, darkText: darkColors.accent },
  { status: 'shipped', label: 'Shipped', icon: 'car-outline', lightBg: Palette.forestGreenSoft, lightText: Palette.forestGreenDark, darkBg: darkColors.backgroundSelected, darkText: darkColors.secondaryAccent },
  { status: 'delivered', label: 'Delivered', icon: 'checkmark-done-circle-outline', lightBg: Palette.forestGreen, lightText: Palette.surface, darkBg: darkColors.secondaryAccent, darkText: Palette.surface },
  { status: 'cancelled', label: 'Cancelled', icon: 'close-circle-outline', lightBg: '#FBEAEA', lightText: Palette.error, darkBg: darkColors.backgroundSelected, darkText: darkColors.error },
] as const;

beforeEach(() => {
  jest.resetAllMocks();
  mockIconCalls.length = 0;
  setTheme('light');
});

afterEach(() => {
  cleanup();
});

describe('OrderStatusBadge', () => {
  it.each(KNOWN_STATUSES)(
    'renders $status with unchanged light colors, label, icon, and accessibilityLabel',
    async ({ status, label, icon, lightBg, lightText }) => {
      setTheme('light');
      await render(<OrderStatusBadge status={status} />);

      const badge = screen.getByLabelText(`Order status: ${label}`);
      const textNode = screen.getByText(label);

      expect(flatStyle(badge)).toMatchObject({
        backgroundColor: lightBg,
        borderColor: lightBg,
      });
      expect(flatStyle(textNode)).toMatchObject({ color: lightText });
      expect(mockIconCalls[mockIconCalls.length - 1]).toEqual({ name: icon, color: lightText });
    }
  );

  it.each(KNOWN_STATUSES)(
    'renders $status with semantic dark colors, label, icon, and accessibilityLabel',
    async ({ status, label, icon, darkBg, darkText }) => {
      setTheme('dark');
      await render(<OrderStatusBadge status={status} />);

      const badge = screen.getByLabelText(`Order status: ${label}`);
      const textNode = screen.getByText(label);

      expect(flatStyle(badge)).toMatchObject({
        backgroundColor: darkBg,
        borderColor: darkBg,
      });
      expect(flatStyle(textNode)).toMatchObject({ color: darkText });
      expect(mockIconCalls[mockIconCalls.length - 1]).toEqual({ name: icon, color: darkText });
    }
  );

  it('renders unknown status fallback in light mode', async () => {
    setTheme('light');
    await render(<OrderStatusBadge status="custom_state" />);

    const badge = screen.getByLabelText('Order status: Custom State');
    const textNode = screen.getByText('Custom State');

    expect(flatStyle(badge)).toMatchObject({
      backgroundColor: Palette.surfaceMuted,
      borderColor: Palette.surfaceMuted,
    });
    expect(flatStyle(textNode)).toMatchObject({ color: Palette.textSecondary });
    expect(mockIconCalls[mockIconCalls.length - 1]).toEqual({
      name: 'help-circle-outline',
      color: Palette.textSecondary,
    });
  });

  it('renders unknown status fallback in dark mode', async () => {
    setTheme('dark');
    await render(<OrderStatusBadge status="custom_state" />);

    const badge = screen.getByLabelText('Order status: Custom State');
    const textNode = screen.getByText('Custom State');

    expect(flatStyle(badge)).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.backgroundSelected,
    });
    expect(flatStyle(textNode)).toMatchObject({ color: darkColors.textSecondary });
    expect(mockIconCalls[mockIconCalls.length - 1]).toEqual({
      name: 'help-circle-outline',
      color: darkColors.textSecondary,
    });
  });

  it('falls back to Palette.error for cancelled status in dark mode when colors.error is absent', async () => {
    const { error: _error, ...darkWithoutError } = Colors.dark;
    setTheme('dark', darkWithoutError as any);
    await render(<OrderStatusBadge status="cancelled" />);

    const badge = screen.getByLabelText('Order status: Cancelled');
    const textNode = screen.getByText('Cancelled');

    expect(flatStyle(badge)).toMatchObject({
      backgroundColor: Colors.dark.backgroundSelected,
      borderColor: Colors.dark.backgroundSelected,
    });
    expect(flatStyle(textNode)).toMatchObject({ color: Palette.error });
    expect(mockIconCalls[mockIconCalls.length - 1]).toEqual({
      name: 'close-circle-outline',
      color: Palette.error,
    });
  });

  it('preserves getOrderStatusMeta(status) backward compatibility and light colors', () => {
    expect(getOrderStatusMeta('pending')).toEqual({
      label: 'Pending',
      bg: Palette.terracottaSoft,
      text: Palette.terracottaDark,
      icon: 'time-outline',
    });
    expect(getOrderStatusMeta('processing')).toEqual({
      label: 'Processing',
      bg: '#F7EEDB',
      text: '#8A5B14',
      icon: 'construct-outline',
    });
    expect(getOrderStatusMeta('cancelled')).toEqual({
      label: 'Cancelled',
      bg: '#FBEAEA',
      text: Palette.error,
      icon: 'close-circle-outline',
    });
    expect(getOrderStatusMeta('unknown_status')).toEqual({
      label: 'Unknown Status',
      bg: Palette.surfaceMuted,
      text: Palette.textSecondary,
      icon: 'help-circle-outline',
    });
  });
});
