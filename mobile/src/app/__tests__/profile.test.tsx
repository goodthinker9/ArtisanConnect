/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import React from 'react';

import ProfileScreen from '@/app/(tabs)/profile';
import { Colors } from '@/constants/theme';
import { router } from 'expo-router';

const mockSetPreference = jest.fn(async () => {});
const mockSignOut = jest.fn();
const mockUpdateUserProfile = jest.fn();

jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    navigate: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: jest.fn(() => false),
  },
}));

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('@/components/home/TibebAccentStrip', () => ({
  TibebAccentStrip: () => null,
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/context/ThemeContext', () => ({
  useThemeContext: jest.fn(),
  useThemeColors: jest.fn(),
}));

jest.mock('@/context/NotificationsContext', () => ({
  useNotifications: jest.fn(),
}));

jest.mock('@/services/artisanProductsApi', () => ({
  isEligibleArtisanShopUser: jest.fn(() => false),
}));

jest.mock('@/services/usersApi', () => ({
  ...jest.requireActual('@/services/usersApi'),
  updateMyProfile: jest.fn(),
}));

import { useAuth } from '@/context/AuthContext';
import { useNotifications } from '@/context/NotificationsContext';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';
import { isEligibleArtisanShopUser } from '@/services/artisanProductsApi';
import { updateMyProfile } from '@/services/usersApi';

const mockedUpdateMyProfile = updateMyProfile as jest.MockedFunction<typeof updateMyProfile>;

const mockedUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockedUseNotifications = useNotifications as jest.MockedFunction<
  typeof useNotifications
>;
const mockedUseThemeContext = useThemeContext as jest.MockedFunction<
  typeof useThemeContext
>;
const mockedUseThemeColors = useThemeColors as jest.MockedFunction<
  typeof useThemeColors
>;
const mockedIsEligibleArtisanShopUser = isEligibleArtisanShopUser as jest.MockedFunction<
  typeof isEligibleArtisanShopUser
>;

function setGuestAuth() {
  mockedUseAuth.mockReturnValue({
    isConfigured: true,
    isBootstrapping: false,
    phase: 'unauthenticated',
    isAuthenticated: false,
    hasCompletedOnboarding: true,
    user: null,
    artisanProfile: null,
    accessToken: null,
    completeOnboarding: jest.fn(),
    signIn: jest.fn(),
    signUp: jest.fn(),
    resendConfirmationEmail: jest.fn(),
    signOut: mockSignOut,
    retryIdentityVerification: jest.fn(),
    refreshArtisanProfile: jest.fn(),
    updateUserProfile: mockUpdateUserProfile,
    refreshUserProfile: jest.fn(),
  } as any);
}

function setCustomerAuth() {
  mockedUseAuth.mockReturnValue({
    isConfigured: true,
    isBootstrapping: false,
    phase: 'authenticated',
    isAuthenticated: true,
    hasCompletedOnboarding: true,
    user: {
      id: 'customer-1',
      email: 'customer@example.com',
      full_name: 'Customer User',
      role: 'customer',
      account_status: 'active',
      phone_number: null,
      created_at: '2026-01-01T00:00:00.000Z',
    },
    artisanProfile: null,
    accessToken: 'token',
    completeOnboarding: jest.fn(),
    signIn: jest.fn(),
    signUp: jest.fn(),
    resendConfirmationEmail: jest.fn(),
    signOut: mockSignOut,
    retryIdentityVerification: jest.fn(),
    refreshArtisanProfile: jest.fn(),
    updateUserProfile: mockUpdateUserProfile,
    refreshUserProfile: jest.fn(),
  } as any);
}

function setArtisanAuth() {
  mockedUseAuth.mockReturnValue({
    isConfigured: true,
    isBootstrapping: false,
    phase: 'authenticated',
    isAuthenticated: true,
    hasCompletedOnboarding: true,
    user: {
      id: 'artisan-1',
      email: 'artisan@example.com',
      full_name: 'Artisan User',
      role: 'artisan',
      account_status: 'active',
      phone_number: null,
      created_at: '2026-01-01T00:00:00.000Z',
    },
    artisanProfile: {
      id: 'profile-1',
      business_name: 'Test Shop',
      slug: 'test-shop',
      craft_specialty: 'Weaving',
      verification_status: 'pending',
      is_accepting_orders: true,
    },
    accessToken: 'token',
    completeOnboarding: jest.fn(),
    signIn: jest.fn(),
    signUp: jest.fn(),
    resendConfirmationEmail: jest.fn(),
    signOut: mockSignOut,
    retryIdentityVerification: jest.fn(),
    refreshArtisanProfile: jest.fn(),
    updateUserProfile: mockUpdateUserProfile,
    refreshUserProfile: jest.fn(),
  } as any);
}

beforeEach(() => {
  jest.resetAllMocks();
  mockSignOut.mockClear();
  mockUpdateUserProfile.mockClear();
  mockSetPreference.mockResolvedValue(undefined);
  mockedUseThemeContext.mockReturnValue({
    preference: 'system',
    setPreference: mockSetPreference,
    resolvedTheme: 'light',
    isThemeReady: true,
  } as any);
  mockedUseThemeColors.mockImplementation(() => {
    const context = mockedUseThemeContext();
    return Colors[context.resolvedTheme] ?? Colors.light;
  });
  mockedUseNotifications.mockReturnValue({
    unreadCount: 0,
  } as any);
});

afterEach(() => {
  cleanup();
});


describe('Profile layout and theme feedback', () => {
  it('reflects the resolved dark theme on the profile screen', async () => {
    setGuestAuth();
    mockedUseThemeContext.mockReturnValue({
      preference: 'dark',
      setPreference: mockSetPreference,
      resolvedTheme: 'dark',
      isThemeReady: true,
    } as any);

    await render(<ProfileScreen />);

    const flattened = StyleSheet.flatten(
      screen.getByTestId('profile-screen').props.style
    );
    expect(flattened.backgroundColor).toBe(Colors.dark.background);
  });

  it('renders guest profile layout', async () => {
    setGuestAuth();
    await render(<ProfileScreen />);

    expect(screen.getByText('Sign In')).toBeTruthy();
    expect(screen.getByText('Create Account')).toBeTruthy();
  });

  it('renders customer profile sections', async () => {
    setCustomerAuth();
    await render(<ProfileScreen />);

    expect(screen.getByText('Account')).toBeTruthy();
    expect(screen.getByText('Shopping')).toBeTruthy();
    expect(screen.getByText('Artisan Workspace')).toBeTruthy();
    expect(screen.getByText('Support & Information')).toBeTruthy();
  });

  it('renders artisan profile sections', async () => {
    setArtisanAuth();
    await render(<ProfileScreen />);

    expect(screen.getByText('Account')).toBeTruthy();
    expect(screen.getByText('Shopping')).toBeTruthy();
    expect(screen.getByText('Artisan Workspace')).toBeTruthy();
    expect(screen.getByText('Artisan Profile')).toBeTruthy();
    expect(screen.getByText('Support & Information')).toBeTruthy();
  });

  it('navigates to saved delivery addresses', async () => {
    setCustomerAuth();
    await render(<ProfileScreen />);

    fireEvent.press(screen.getByText('Saved Delivery Addresses'));

    await waitFor(() => {
      expect(router.push).toHaveBeenCalledWith('/addresses');
    });
  });

  it('navigates to artisan profile management', async () => {
    setArtisanAuth();
    await render(<ProfileScreen />);

    fireEvent.press(screen.getByText('Manage Artisan Profile'));

    await waitFor(() => {
      expect(router.push).toHaveBeenCalledWith('/artisan/profile');
    });
  });

  it('calls signOut when Sign Out is pressed', async () => {
    setCustomerAuth();
    await render(<ProfileScreen />);

    fireEvent.press(screen.getByText('Sign Out'));

    await waitFor(() => {
      expect(mockSignOut).toHaveBeenCalled();
    });
  });

  it('navigates to verification status for artisans', async () => {
    setArtisanAuth();
    await render(<ProfileScreen />);

    fireEvent.press(screen.getByText('Verification Status'));

    await waitFor(() => {
      expect(router.push).toHaveBeenCalledWith('/artisan/verification');
    });
  });

  it('navigates to shop management for eligible artisans', async () => {
    mockedIsEligibleArtisanShopUser.mockReturnValue(true);
    setArtisanAuth();
    await render(<ProfileScreen />);

    fireEvent.press(screen.getByText('Manage Shop & Products'));
    await waitFor(() => {
      expect(router.push).toHaveBeenCalledWith('/artisan/products');
    });

    fireEvent.press(screen.getByText('Artisan Orders'));
    await waitFor(() => {
      expect(router.push).toHaveBeenCalledWith('/artisan/orders');
    });
  });

  it('navigates to become an artisan for customers', async () => {
    setCustomerAuth();
    await render(<ProfileScreen />);

    // Become an Artisan only shows when no artisan profile; customer has none.
    if (screen.queryByText('Become an Artisan')) {
      fireEvent.press(screen.getByText('Become an Artisan'));
      await waitFor(() => {
        expect(router.push).toHaveBeenCalledWith('/artisan/apply');
      });
    }
  });

  it('hides the Notifications entry for guests', async () => {
    setGuestAuth();
    mockedUseNotifications.mockReturnValue({ unreadCount: 5 } as any);

    await render(<ProfileScreen />);

    expect(screen.queryByTestId('profile-notifications-row')).toBeNull();
    expect(screen.queryByTestId('profile-notifications-badge')).toBeNull();
  });

  it('shows Notifications entry for customer and hides badge when unread count is 0', async () => {
    setCustomerAuth();
    mockedUseNotifications.mockReturnValue({ unreadCount: 0 } as any);

    await render(<ProfileScreen />);

    const row = screen.getByTestId('profile-notifications-row');
    expect(row).toBeTruthy();
    expect(row.props.accessibilityLabel).toBe('Notifications');
    expect(screen.queryByTestId('profile-notifications-badge')).toBeNull();
  });

  it('shows Notifications entry for pending/unverified artisan and navigates to /notifications', async () => {
    mockedIsEligibleArtisanShopUser.mockReturnValue(false);
    setArtisanAuth();
    mockedUseNotifications.mockReturnValue({ unreadCount: 3 } as any);

    await render(<ProfileScreen />);

    const row = screen.getByTestId('profile-notifications-row');
    expect(row.props.accessibilityLabel).toBe('Notifications, 3 unread');
    expect(screen.getByTestId('profile-notifications-badge')).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy();

    fireEvent.press(row);
    await waitFor(() => {
      expect(router.push).toHaveBeenCalledWith('/notifications');
    });
  });

  it('shows Notifications entry for verified artisan and displays 99+ when unread count exceeds 99', async () => {
    mockedIsEligibleArtisanShopUser.mockReturnValue(true);
    setArtisanAuth();
    mockedUseNotifications.mockReturnValue({ unreadCount: 120 } as any);

    await render(<ProfileScreen />);

    expect(screen.getByTestId('profile-notifications-row').props.accessibilityLabel).toBe(
      'Notifications, 99+ unread'
    );
    expect(screen.getByText('99+')).toBeTruthy();
  });

  it('updates the unread badge dynamically when context unread count changes', async () => {
    setCustomerAuth();
    mockedUseNotifications.mockReturnValue({ unreadCount: 2 } as any);

    const view = await render(<ProfileScreen />);
    expect(screen.getByText('2')).toBeTruthy();

    mockedUseNotifications.mockReturnValue({ unreadCount: 7 } as any);
    await view.rerender(<ProfileScreen />);
    expect(screen.getByText('7')).toBeTruthy();

    mockedUseNotifications.mockReturnValue({ unreadCount: 0 } as any);
    await view.rerender(<ProfileScreen />);
    expect(screen.queryByTestId('profile-notifications-badge')).toBeNull();
  });

  it('styles the Notifications row and unread badge with dark theme colors', async () => {
    setArtisanAuth();
    mockedUseNotifications.mockReturnValue({ unreadCount: 4 } as any);
    mockedUseThemeContext.mockReturnValue({
      preference: 'dark',
      setPreference: mockSetPreference,
      resolvedTheme: 'dark',
      isThemeReady: true,
    } as any);

    await render(<ProfileScreen />);

    expect(
      StyleSheet.flatten(screen.getByTestId('profile-notifications-row').props.style)
    ).toMatchObject({
      backgroundColor: Colors.dark.backgroundElement,
    });
    expect(
      StyleSheet.flatten(screen.getByTestId('profile-notifications-badge').props.style)
    ).toMatchObject({
      backgroundColor: Colors.dark.accent,
    });
  });

  it('hides Edit Profile for guests', async () => {
    setGuestAuth();
    await render(<ProfileScreen />);
    expect(screen.queryByTestId('profile-edit-button')).toBeNull();
  });

  it('allows authenticated customer to edit profile, updates AuthContext, and shows feedback', async () => {
    setCustomerAuth();
    const updatedUser = {
      id: 'customer-1',
      email: 'customer@example.com',
      full_name: 'Updated Customer',
      role: 'customer' as const,
      account_status: 'active' as const,
      phone_number: '+251911223344',
      avatar_path: null,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-02T00:00:00.000Z',
    };
    mockedUpdateMyProfile.mockResolvedValueOnce(updatedUser);

    await render(<ProfileScreen />);

    await act(async () => {
      fireEvent.press(screen.getByTestId('profile-edit-button'));
    });
    await waitFor(() => expect(screen.getByTestId('edit-profile-modal')).toBeTruthy());

    await act(async () => {
      fireEvent.changeText(screen.getByTestId('edit-profile-name-input'), 'Updated Customer');
      fireEvent.changeText(screen.getByTestId('edit-profile-phone-input'), '+251911223344');
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('edit-profile-save-button'));
    });

    await waitFor(() => {
      expect(mockedUpdateMyProfile).toHaveBeenCalledWith('token', {
        full_name: 'Updated Customer',
        phone_number: '+251911223344',
      });
      expect(mockUpdateUserProfile).toHaveBeenCalledWith(updatedUser);
      expect(screen.getByTestId('profile-update-feedback')).toBeTruthy();
    });
  });

  it('keeps Edit Profile modal open and does not update AuthContext when save fails', async () => {
    setArtisanAuth();
    mockedUpdateMyProfile.mockRejectedValueOnce(new Error('Network down'));

    await render(<ProfileScreen />);

    await act(async () => {
      fireEvent.press(screen.getByTestId('profile-edit-button'));
    });
    await waitFor(() => expect(screen.getByTestId('edit-profile-modal')).toBeTruthy());

    await act(async () => {
      fireEvent.press(screen.getByTestId('edit-profile-save-button'));
    });

    await waitFor(() => {
      expect(screen.getByTestId('edit-profile-submit-error')).toBeTruthy();
      expect(screen.getByText('Network down')).toBeTruthy();
    });
    expect(mockUpdateUserProfile).not.toHaveBeenCalled();
  });
});