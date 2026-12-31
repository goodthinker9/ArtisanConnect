/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { Platform, StyleSheet } from 'react-native';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('expo-router', () => ({
  router: {
    back: jest.fn(),
    replace: jest.fn(),
    canGoBack: jest.fn(() => true),
  },
  useFocusEffect: () => {},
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

jest.mock('@/components/addresses/SavedAddressFormModal', () => ({
  SavedAddressFormModal: () => null,
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/context/ThemeContext', () => ({
  useThemeContext: jest.fn(),
  useThemeColors: jest.fn(),
}));

jest.mock('@/services/addressesApi', () => ({
  createAddress: jest.fn(),
  deleteAddress: jest.fn(),
  formatAddressError: jest.fn((err: any) => err?.message || 'Address error'),
  listAddresses: jest.fn(),
  updateAddress: jest.fn(),
}));

import SavedAddressesScreen from '@/app/addresses';
import { Colors, Palette } from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';
import { deleteAddress, listAddresses, updateAddress } from '@/services/addressesApi';
import { AddressRecord } from '@/types/address';

const mockedUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockedUseThemeContext = useThemeContext as jest.MockedFunction<typeof useThemeContext>;
const mockedUseThemeColors = useThemeColors as jest.MockedFunction<typeof useThemeColors>;
const mockedListAddresses = listAddresses as jest.MockedFunction<typeof listAddresses>;
const mockedUpdateAddress = updateAddress as jest.MockedFunction<typeof updateAddress>;
const mockedDeleteAddress = deleteAddress as jest.MockedFunction<typeof deleteAddress>;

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

const defaultAddress: AddressRecord = {
  id: 'addr-1',
  user_id: 'user-1',
  label: 'Home',
  recipient_name: 'Abebe Kebede',
  phone_number: '+251911223344',
  street_address: 'Bole Road 12',
  city: 'Addis Ababa',
  region: 'Addis Ababa',
  delivery_instructions: 'Ring the bell',
  is_default: true,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

const secondaryAddress: AddressRecord = {
  ...defaultAddress,
  id: 'addr-2',
  label: 'Office',
  recipient_name: 'Sara Tesfaye',
  phone_number: '+251922334455',
  street_address: 'Kazanchis 5',
  delivery_instructions: null,
  is_default: false,
};

const originalPlatformOS = Platform.OS;

beforeEach(() => {
  jest.clearAllMocks();
  Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
  setTheme('light');
  mockedUseAuth.mockReturnValue({
    isAuthenticated: true,
    user: { id: 'user-1', role: 'customer' },
    accessToken: 'token-1',
  } as any);
  mockedListAddresses.mockResolvedValue([defaultAddress, secondaryAddress]);
  mockedUpdateAddress.mockResolvedValue({ ...secondaryAddress, is_default: true });
  mockedDeleteAddress.mockResolvedValue({ deleted_address_id: 'addr-2' } as any);
});

afterEach(() => {
  Object.defineProperty(Platform, 'OS', { value: originalPlatformOS, configurable: true });
  cleanup();
});

describe('SavedAddressesScreen theme migration', () => {
  it('styles loading state in light and dark modes', async () => {
    mockedListAddresses.mockReturnValue(new Promise(() => {}) as any);
    setTheme('light');
    const view = await render(<SavedAddressesScreen />);

    expect(flatStyle(screen.getByTestId('addresses-screen'))).toMatchObject({
      backgroundColor: Palette.warmIvory,
    });
    expect(flatStyle(screen.getByTestId('addresses-back-button'))).toMatchObject({
      backgroundColor: Palette.surface,
      borderColor: Palette.border,
    });
    expect(flatStyle(screen.getByText('Saved Addresses'))).toMatchObject({
      color: Palette.charcoal,
    });
    expect(flatStyle(screen.getByTestId('addresses-add-button'))).toMatchObject({
      backgroundColor: Palette.forestGreen,
    });
    expect(flatStyle(screen.getByTestId('addresses-loading-card'))).toMatchObject({
      backgroundColor: Palette.surface,
      borderColor: Palette.border,
    });

    setTheme('dark');
    await view.rerender(<SavedAddressesScreen />);

    expect(flatStyle(screen.getByTestId('addresses-screen'))).toMatchObject({
      backgroundColor: darkColors.background,
    });
    expect(flatStyle(screen.getByTestId('addresses-back-button'))).toMatchObject({
      backgroundColor: darkColors.backgroundElement,
      borderColor: darkColors.border,
    });
    expect(flatStyle(screen.getByText('Saved Addresses'))).toMatchObject({
      color: darkColors.text,
    });
    expect(flatStyle(screen.getByTestId('addresses-add-button'))).toMatchObject({
      backgroundColor: darkColors.secondaryAccent,
    });
    expect(flatStyle(screen.getByTestId('addresses-loading-card'))).toMatchObject({
      backgroundColor: darkColors.backgroundElement,
      borderColor: darkColors.border,
    });
    expect(flatStyle(screen.getByText('Loading Saved Addresses'))).toMatchObject({
      color: darkColors.text,
    });
    expect(flatStyle(screen.getByText('Syncing your delivery addresses...'))).toMatchObject({
      color: darkColors.textSecondary,
    });
  });

  it('styles initial error state and retry action in light and dark modes', async () => {
    mockedListAddresses.mockRejectedValueOnce(new Error('Could not load addresses.'));
    setTheme('light');
    const view = await render(<SavedAddressesScreen />);
    await waitFor(() => expect(screen.getByTestId('addresses-error-card')).toBeTruthy());

    expect(flatStyle(screen.getByTestId('addresses-error-card'))).toMatchObject({
      backgroundColor: Palette.surface,
      borderColor: Palette.border,
    });
    expect(flatStyle(screen.getByTestId('addresses-retry-button'))).toMatchObject({
      backgroundColor: Palette.terracotta,
    });
    expect(flatStyle(screen.getByText('Retry'))).toMatchObject({ color: Palette.surface });

    setTheme('dark');
    await view.rerender(<SavedAddressesScreen />);

    expect(flatStyle(screen.getByTestId('addresses-error-card'))).toMatchObject({
      backgroundColor: darkColors.backgroundElement,
      borderColor: darkColors.border,
    });
    expect(flatStyle(screen.getByTestId('addresses-retry-button'))).toMatchObject({
      backgroundColor: darkColors.accent,
    });
    expect(flatStyle(screen.getByText('Retry'))).toMatchObject({ color: Palette.surface });

    mockedListAddresses.mockResolvedValueOnce([defaultAddress]);
    fireEvent.press(screen.getByTestId('addresses-retry-button'));
    await waitFor(() => expect(screen.getByTestId('address-card-addr-1')).toBeTruthy());
  });

  it('styles empty state in light and dark modes', async () => {
    mockedListAddresses.mockResolvedValue([]);
    setTheme('light');
    const view = await render(<SavedAddressesScreen />);
    await waitFor(() => expect(screen.getByTestId('addresses-empty-card')).toBeTruthy());

    expect(flatStyle(screen.getByTestId('addresses-empty-card'))).toMatchObject({
      backgroundColor: Palette.surface,
      borderColor: Palette.border,
    });
    expect(flatStyle(screen.getByTestId('addresses-empty-add-button'))).toMatchObject({
      backgroundColor: Palette.terracotta,
    });

    setTheme('dark');
    await view.rerender(<SavedAddressesScreen />);

    expect(flatStyle(screen.getByTestId('addresses-empty-card'))).toMatchObject({
      backgroundColor: darkColors.backgroundElement,
      borderColor: darkColors.border,
    });
    expect(flatStyle(screen.getByText('No Saved Addresses'))).toMatchObject({
      color: darkColors.text,
    });
    expect(flatStyle(screen.getByTestId('addresses-empty-add-button'))).toMatchObject({
      backgroundColor: darkColors.accent,
    });
  });

  it('styles populated address cards, badges, chips, and switches live Light -> Dark -> Light', async () => {
    setTheme('light');
    const view = await render(<SavedAddressesScreen />);
    await waitFor(() => expect(screen.getByTestId('address-card-addr-1')).toBeTruthy());

    expect(flatStyle(screen.getByTestId('address-card-addr-1'))).toMatchObject({
      backgroundColor: Palette.surface,
      borderColor: Palette.border,
    });
    expect(flatStyle(screen.getByTestId('address-label-pill-addr-1'))).toMatchObject({
      backgroundColor: Palette.surfaceMuted,
    });
    expect(flatStyle(screen.getByTestId('address-default-pill-addr-1'))).toMatchObject({
      backgroundColor: Palette.forestGreenSoft,
    });
    expect(flatStyle(screen.getByText('Default Address'))).toMatchObject({
      color: Palette.forestGreen,
    });
    expect(flatStyle(screen.getByTestId('address-set-default-addr-2'))).toMatchObject({
      backgroundColor: Palette.warmIvory,
      borderColor: Palette.border,
    });
    expect(flatStyle(screen.getByTestId('address-delete-addr-1'))).toMatchObject({
      backgroundColor: '#FDF6F6',
      borderColor: '#E8B8B8',
    });

    setTheme('dark');
    await view.rerender(<SavedAddressesScreen />);

    expect(flatStyle(screen.getByTestId('address-card-addr-1'))).toMatchObject({
      backgroundColor: darkColors.backgroundElement,
      borderColor: darkColors.border,
    });
    expect(flatStyle(screen.getByTestId('address-label-pill-addr-1'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
    });
    expect(flatStyle(screen.getByText('Home'))).toMatchObject({ color: darkColors.text });
    expect(flatStyle(screen.getByTestId('address-default-pill-addr-1'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
    });
    expect(flatStyle(screen.getByText('Default Address'))).toMatchObject({
      color: darkColors.secondaryAccent,
    });
    expect(flatStyle(screen.getByText('Abebe Kebede'))).toMatchObject({ color: darkColors.text });
    expect(flatStyle(screen.getByText('+251911223344'))).toMatchObject({
      color: darkColors.textSecondary,
    });
    expect(flatStyle(screen.getByText('Bole Road 12, Addis Ababa, Addis Ababa'))).toMatchObject({
      color: darkColors.text,
    });
    expect(flatStyle(screen.getByText('Note: Ring the bell'))).toMatchObject({
      color: darkColors.textSecondary,
    });
    expect(flatStyle(screen.getByTestId('address-actions-row-addr-1'))).toMatchObject({
      borderTopColor: darkColors.border,
    });
    expect(flatStyle(screen.getByTestId('address-set-default-addr-2'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.border,
    });
    expect(flatStyle(screen.getByTestId('address-edit-addr-1'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.border,
    });
    expect(flatStyle(screen.getByTestId('address-delete-addr-1'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.error,
    });

    setTheme('light');
    await view.rerender(<SavedAddressesScreen />);

    expect(flatStyle(screen.getByTestId('addresses-screen'))).toMatchObject({
      backgroundColor: Palette.warmIvory,
    });
    expect(flatStyle(screen.getByTestId('address-card-addr-1'))).toMatchObject({
      backgroundColor: Palette.surface,
      borderColor: Palette.border,
    });
  });

  it('styles success and error feedback banners in light and dark modes', async () => {
    setTheme('light');
    const view = await render(<SavedAddressesScreen />);
    await waitFor(() => expect(screen.getByTestId('address-set-default-addr-2')).toBeTruthy());

    fireEvent.press(screen.getByTestId('address-set-default-addr-2'));
    await waitFor(() => expect(screen.getByTestId('addresses-feedback-banner')).toBeTruthy());

    expect(flatStyle(screen.getByTestId('addresses-feedback-banner'))).toMatchObject({
      backgroundColor: Palette.forestGreenSoft,
      borderColor: Palette.forestGreen,
    });
    expect(flatStyle(screen.getByText('Default delivery address updated.'))).toMatchObject({
      color: Palette.forestGreenDark,
    });

    setTheme('dark');
    await view.rerender(<SavedAddressesScreen />);

    expect(flatStyle(screen.getByTestId('addresses-feedback-banner'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.secondaryAccent,
    });
    expect(flatStyle(screen.getByText('Default delivery address updated.'))).toMatchObject({
      color: darkColors.secondaryAccent,
    });

    mockedUpdateAddress.mockRejectedValueOnce(new Error('Update failed.'));
    fireEvent.press(screen.getByTestId('address-set-default-addr-2'));
    await waitFor(() => expect(screen.getByText('Update failed.')).toBeTruthy());

    expect(flatStyle(screen.getByTestId('addresses-feedback-banner'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.error,
    });
    expect(flatStyle(screen.getByText('Update failed.'))).toMatchObject({
      color: darkColors.error,
    });
  });

  it('styles web delete confirmation row in light and dark modes and calls deleteAddress on confirm', async () => {
    setTheme('light');
    const view = await render(<SavedAddressesScreen />);
    await waitFor(() => expect(screen.getByTestId('address-delete-addr-2')).toBeTruthy());

    fireEvent.press(screen.getByTestId('address-delete-addr-2'));
    await waitFor(() => expect(screen.getByTestId('address-confirm-row-addr-2')).toBeTruthy());

    expect(flatStyle(screen.getByTestId('address-confirm-row-addr-2'))).toMatchObject({
      backgroundColor: '#FBEAEA',
    });
    expect(flatStyle(screen.getByTestId('address-confirm-cancel-addr-2'))).toMatchObject({
      backgroundColor: Palette.surface,
      borderColor: Palette.border,
    });
    expect(flatStyle(screen.getByTestId('address-confirm-delete-addr-2'))).toMatchObject({
      backgroundColor: Palette.error,
    });

    setTheme('dark');
    await view.rerender(<SavedAddressesScreen />);

    expect(flatStyle(screen.getByTestId('address-confirm-row-addr-2'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
    });
    expect(flatStyle(screen.getByText('Delete this address?'))).toMatchObject({
      color: darkColors.error,
    });
    expect(flatStyle(screen.getByTestId('address-confirm-cancel-addr-2'))).toMatchObject({
      backgroundColor: darkColors.backgroundElement,
      borderColor: darkColors.border,
    });
    expect(flatStyle(screen.getByText('Cancel'))).toMatchObject({ color: darkColors.text });
    expect(flatStyle(screen.getByTestId('address-confirm-delete-addr-2'))).toMatchObject({
      backgroundColor: darkColors.error,
    });
    expect(flatStyle(screen.getByText('Confirm'))).toMatchObject({ color: Palette.surface });

    fireEvent.press(screen.getByTestId('address-confirm-delete-addr-2'));
    await waitFor(() => {
      expect(mockedDeleteAddress).toHaveBeenCalledWith('token-1', 'addr-2');
    });
  });
});
