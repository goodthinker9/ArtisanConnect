/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import { EditProfileModal } from '@/components/profile/EditProfileModal';
import { Colors } from '@/constants/theme';
import { AppUser } from '@/types/auth';

let mockTheme: 'light' | 'dark' = 'light';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return { SafeAreaView: View };
});

jest.mock('@/context/ThemeContext', () => ({
  useThemeColors: () => {
    const { Colors: ThemeColors } = require('@/constants/theme');
    return mockTheme === 'dark' ? ThemeColors.dark : ThemeColors.light;
  },
}));

const sampleUser: AppUser = {
  id: 'user-1',
  email: 'buyer@example.com',
  full_name: 'Selam Tadesse',
  phone_number: '+251911223344',
  role: 'customer',
  account_status: 'active',
  avatar_path: null,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-02T00:00:00.000Z',
};

describe('EditProfileModal', () => {
  beforeEach(() => {
    mockTheme = 'light';
  });

  afterEach(() => {
    cleanup();
  });

  it('prepopulates current values and validates full name and phone before submit', async () => {
    const onSubmit = jest.fn().mockResolvedValue(null);
    const onClose = jest.fn();

    await render(
      <EditProfileModal
        visible
        user={sampleUser}
        onClose={onClose}
        onSubmit={onSubmit}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('edit-profile-name-input').props.value).toBe('Selam Tadesse');
      expect(screen.getByTestId('edit-profile-phone-input').props.value).toBe('+251911223344');
    });
    expect(screen.getByText('buyer@example.com')).toBeTruthy();

    await act(async () => {
      fireEvent.changeText(screen.getByTestId('edit-profile-name-input'), 'A');
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('edit-profile-save-button'));
    });
    expect(screen.getByTestId('edit-profile-validation-error')).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.changeText(screen.getByTestId('edit-profile-name-input'), 'Selam Updated');
      fireEvent.changeText(screen.getByTestId('edit-profile-phone-input'), 'abc');
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('edit-profile-save-button'));
    });
    expect(screen.getByTestId('edit-profile-validation-error')).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();

    // Clearing phone submits null
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('edit-profile-phone-input'), '   ');
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('edit-profile-save-button'));
    });
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({
        full_name: 'Selam Updated',
        phone_number: null,
      })
    );
  });

  it('keeps form open on API error and applies dark theme colors', async () => {
    mockTheme = 'dark';
    const onSubmit = jest
      .fn()
      .mockResolvedValue('Something went wrong on the server while saving your profile.');
    const onClose = jest.fn();

    await render(
      <EditProfileModal
        visible
        user={sampleUser}
        onClose={onClose}
        onSubmit={onSubmit}
      />
    );

    expect(
      StyleSheet.flatten(screen.getByTestId('edit-profile-modal').props.style)
    ).toMatchObject({ backgroundColor: Colors.dark.background });

    await act(async () => {
      fireEvent.press(screen.getByTestId('edit-profile-save-button'));
    });

    await waitFor(() =>
      expect(screen.getByTestId('edit-profile-submit-error')).toBeTruthy()
    );
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.press(screen.getByTestId('edit-profile-cancel-button'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
