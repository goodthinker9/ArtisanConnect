/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import React from 'react';

import ArtisanProfileScreen from '@/app/artisan/profile';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('expo-image', () => ({
  Image: () => null,
}));

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(),
}));

jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: jest.fn(() => false),
  },
}));

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children, ...props }: any) => {
    const React = require('react');
    return React.createElement('View', props, children);
  },
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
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

jest.mock('@/services/artisanApi', () => ({
  ...jest.requireActual('@/services/artisanApi'),
  getArtisanProfile: jest.fn(),
  createArtisanProfile: jest.fn(),
  updateArtisanProfile: jest.fn(),
  uploadArtisanProfileImage: jest.fn(),
}));

import { useAuth } from '@/context/AuthContext';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';
import {
  ApiError,
  ApiNetworkError,
  createArtisanProfile,
  getArtisanProfile,
  updateArtisanProfile,
  uploadArtisanProfileImage,
} from '@/services/artisanApi';
import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';

const mockedUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockedUseThemeContext = useThemeContext as jest.MockedFunction<typeof useThemeContext>;
const mockedUseThemeColors = useThemeColors as jest.MockedFunction<typeof useThemeColors>;
const mockedGetProfile = getArtisanProfile as jest.MockedFunction<typeof getArtisanProfile>;
const mockedCreateProfile = createArtisanProfile as jest.MockedFunction<typeof createArtisanProfile>;
const mockedUpdateProfile = updateArtisanProfile as jest.MockedFunction<typeof updateArtisanProfile>;
const mockedUploadImage = uploadArtisanProfileImage as jest.MockedFunction<typeof uploadArtisanProfileImage>;
const mockedPicker = DocumentPicker.getDocumentAsync as jest.MockedFunction<typeof DocumentPicker.getDocumentAsync>;

const lightColors = {
  background: '#F7F3EA',
  backgroundElement: '#FFFFFF',
  backgroundSelected: '#F3E3DA',
  text: '#292824',
  textSecondary: '#666259',
  accent: '#B85C38',
  secondaryAccent: '#244A3D',
  border: '#E4DDD0',
  error: '#B33A3A',
};
const darkColors = {
  ...lightColors,
  background: '#171512',
  backgroundElement: '#24201A',
  backgroundSelected: '#2F2A23',
  text: '#F4EFE4',
  textSecondary: '#C8C0B2',
  accent: '#D47A56',
  secondaryAccent: '#6FA08F',
  border: '#3A342C',
  error: '#E07A7A',
};

function setTheme(colors: any, resolvedTheme: 'light' | 'dark') {
  mockedUseThemeColors.mockReturnValue(colors);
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

const baseProfile = {
  id: 'profile-1',
  user_id: 'user-1',
  business_name: 'Test Shop',
  slug: 'test-shop',
  craft_specialty: 'Weaving',
  bio: 'Bio text',
  region: 'Addis Ababa',
  city: 'Gullele',
  profile_image_bucket: 'bucket',
  profile_image_path: null,
  profile_image_metadata: {},
  verification_status: 'pending' as const,
  is_accepting_orders: false,
  verified_at: null,
  verified_by: null,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

const updatedProfile = {
  ...baseProfile,
  business_name: 'Updated Shop',
};

const imageProfile = {
  ...baseProfile,
  profile_image_path: 'profiles/test.png',
};

function setAuth(authenticated = true, refreshImpl?: jest.Mock) {
  const refreshArtisanProfile = refreshImpl ?? jest.fn().mockResolvedValue(undefined);
  mockedUseAuth.mockReturnValue({
    isAuthenticated: authenticated,
    accessToken: authenticated ? 'test-token' : null,
    refreshArtisanProfile,
  } as any);
}

beforeEach(() => {
  jest.resetAllMocks();
  setAuth(true);
  setTheme(lightColors, 'light');
  mockedGetProfile.mockResolvedValue({ ...baseProfile } as any);
  mockedCreateProfile.mockResolvedValue({ ...baseProfile } as any);
  mockedUpdateProfile.mockResolvedValue({ ...baseProfile } as any);
  mockedUploadImage.mockResolvedValue({ ...imageProfile } as any);
  mockedPicker.mockResolvedValue({ canceled: true } as any);
});

afterEach(() => {
  cleanup();
});

async function fillValidForm() {
  fireEvent.changeText(screen.getByLabelText('Business Name *'), 'Test Shop');
  await waitFor(() => expect(screen.getByDisplayValue('Test Shop')).toBeTruthy());
  fireEvent.changeText(screen.getByLabelText('Slug *'), 'test-shop');
  await waitFor(() => expect(screen.getByDisplayValue('test-shop')).toBeTruthy());
  fireEvent.changeText(screen.getByLabelText('Craft Specialty *'), 'Weaving');
  await waitFor(() => expect(screen.getByDisplayValue('Weaving')).toBeTruthy());
  fireEvent.changeText(screen.getByLabelText('Region *'), 'Addis Ababa');
  await waitFor(() => expect(screen.getByDisplayValue('Addis Ababa')).toBeTruthy());
  fireEvent.changeText(screen.getByLabelText('City *'), 'Gullele');
  await waitFor(() => expect(screen.getByDisplayValue('Gullele')).toBeTruthy());
  fireEvent.changeText(screen.getByLabelText('Bio'), 'Bio text');
  await waitFor(() => expect(screen.getByDisplayValue('Bio text')).toBeTruthy());
}

describe('ArtisanProfileScreen', () => {
  it('renders in light theme', async () => {
    await render(<ArtisanProfileScreen />);
    await waitFor(() => expect(screen.getByText('Edit Artisan Profile')).toBeTruthy());
    const flattened = StyleSheet.flatten(
      screen.getByTestId('artisan-profile-screen').props.style
    );
    expect(flattened.backgroundColor).toBe(lightColors.background);
  });

  it('renders in dark theme', async () => {
    setTheme(darkColors, 'dark');
    await render(<ArtisanProfileScreen />);
    await waitFor(() => expect(screen.getByText('Edit Artisan Profile')).toBeTruthy());
    const flattened = StyleSheet.flatten(
      screen.getByTestId('artisan-profile-screen').props.style
    );
    expect(flattened.backgroundColor).toBe(darkColors.background);
  });

  it.each([
    ['light', lightColors],
    ['dark', darkColors],
  ] as const)('applies %s theme colors to header, main card, section title, and image preview', async (mode, theme) => {
    setTheme(theme, mode);
    await render(<ArtisanProfileScreen />);
    await waitFor(() => expect(screen.getByText('Edit Artisan Profile')).toBeTruthy());

    expect(flatStyle(screen.getByTestId('artisan-profile-screen'))).toMatchObject({
      backgroundColor: theme.background,
    });
    expect(flatStyle(screen.getByText('Edit Artisan Profile'))).toMatchObject({
      color: theme.text,
    });
    expect(
      flatStyle(
        screen.getByText('Update your workshop details. Protected fields are managed by the server.')
      )
    ).toMatchObject({ color: theme.textSecondary });
    expect(flatStyle(screen.getByTestId('artisan-profile-card'))).toMatchObject({
      backgroundColor: theme.backgroundElement,
      borderColor: theme.border,
    });
    expect(flatStyle(screen.getByText('Profile Image'))).toMatchObject({
      color: theme.text,
    });
    expect(flatStyle(screen.getByTestId('safe-image-fallback'))).toMatchObject({
      backgroundColor: theme.backgroundElement,
    });
  });

  it.each([
    ['light', lightColors],
    ['dark', darkColors],
  ] as const)('applies %s theme colors to loading card and text', async (mode, theme) => {
    setTheme(theme, mode);
    mockedGetProfile.mockReturnValueOnce(new Promise(() => {}) as any);
    await render(<ArtisanProfileScreen />);
    await waitFor(() => expect(screen.getByTestId('artisan-profile-loading-card')).toBeTruthy());

    expect(flatStyle(screen.getByTestId('artisan-profile-loading-card'))).toMatchObject({
      backgroundColor: theme.backgroundElement,
      borderColor: theme.border,
    });
    expect(flatStyle(screen.getByText('Loading profile...'))).toMatchObject({
      color: theme.textSecondary,
    });
  });

  it.each([
    ['light', lightColors],
    ['dark', darkColors],
  ] as const)('applies %s theme colors to load-error card and error text', async (mode, theme) => {
    setTheme(theme, mode);
    mockedGetProfile.mockRejectedValueOnce(new ApiNetworkError('network'));
    await render(<ArtisanProfileScreen />);
    await waitFor(() => expect(screen.getByTestId('artisan-profile-error-card')).toBeTruthy());

    expect(flatStyle(screen.getByTestId('artisan-profile-error-card'))).toMatchObject({
      backgroundColor: theme.backgroundElement,
      borderColor: theme.border,
    });
    expect(
      flatStyle(
        screen.getByText('Could not reach the ArtisanConnect server. Check your connection and retry.')
      )
    ).toMatchObject({ color: theme.error });
  });

  it.each([
    ['light', lightColors],
    ['dark', darkColors],
  ] as const)('applies %s theme colors to image validation error and upload error banner', async (mode, theme) => {
    setTheme(theme, mode);
    mockedPicker.mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file://bad.gif', name: 'bad.gif', size: 100, mimeType: 'image/gif' }],
    } as any);
    await render(<ArtisanProfileScreen />);
    await waitFor(() => expect(screen.getByText('Choose Profile Image')).toBeTruthy());
    fireEvent.press(screen.getByText('Choose Profile Image'));
    await waitFor(() =>
      expect(screen.getByText('Only JPEG, PNG, and WebP images are supported.')).toBeTruthy()
    );
    expect(flatStyle(screen.getByText('Only JPEG, PNG, and WebP images are supported.'))).toMatchObject({
      color: theme.error,
    });

    mockedPicker.mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file://profile.png', name: 'profile.png', size: 100, mimeType: 'image/png' }],
    } as any);
    mockedUploadImage.mockRejectedValueOnce(new ApiError(400, 'BAD', 'image upload failed'));
    fireEvent.press(screen.getByText('Choose Profile Image'));
    await waitFor(() => expect(screen.getByText('Upload Profile Image')).toBeTruthy());
    fireEvent.press(screen.getByText('Upload Profile Image'));
    await waitFor(() => expect(screen.getByTestId('profile-image-error-banner')).toBeTruthy());

    expect(flatStyle(screen.getByTestId('profile-image-error-banner'))).toMatchObject({
      backgroundColor: theme.backgroundSelected,
      borderColor: theme.error,
    });
    expect(flatStyle(screen.getByText('image upload failed'))).toMatchObject({
      color: theme.error,
    });
  });

  it.each([
    ['light', lightColors],
    ['dark', darkColors],
  ] as const)('applies %s theme colors to image upload success banner', async (mode, theme) => {
    setTheme(theme, mode);
    mockedPicker.mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file://profile.png', name: 'profile.png', size: 100, mimeType: 'image/png' }],
    } as any);
    mockedUploadImage.mockResolvedValueOnce({ ...imageProfile } as any);
    await render(<ArtisanProfileScreen />);
    await waitFor(() => expect(screen.getByText('Choose Profile Image')).toBeTruthy());
    fireEvent.press(screen.getByText('Choose Profile Image'));
    await waitFor(() => expect(screen.getByText('Upload Profile Image')).toBeTruthy());
    fireEvent.press(screen.getByText('Upload Profile Image'));
    await waitFor(() => expect(screen.getByTestId('profile-image-success-banner')).toBeTruthy());

    expect(flatStyle(screen.getByTestId('profile-image-success-banner'))).toMatchObject({
      backgroundColor: theme.backgroundSelected,
      borderColor: theme.secondaryAccent,
    });
    expect(flatStyle(screen.getByText('Profile image uploaded successfully.'))).toMatchObject({
      color: theme.secondaryAccent,
    });
  });

  it.each([
    ['light', lightColors],
    ['dark', darkColors],
  ] as const)('applies %s theme colors to form error and success banners', async (mode, theme) => {
    setTheme(theme, mode);
    mockedUpdateProfile.mockRejectedValueOnce(new ApiNetworkError('network'));
    await render(<ArtisanProfileScreen />);
    await waitFor(() => expect(screen.getByText('Save Changes')).toBeTruthy());
    fireEvent.press(screen.getByText('Save Changes'));
    await waitFor(() => expect(screen.getByTestId('profile-form-error-banner')).toBeTruthy());

    expect(flatStyle(screen.getByTestId('profile-form-error-banner'))).toMatchObject({
      backgroundColor: theme.backgroundSelected,
      borderColor: theme.error,
    });
    expect(
      flatStyle(
        screen.getByText('Could not reach the ArtisanConnect server. Your changes were not saved.')
      )
    ).toMatchObject({ color: theme.error });

    mockedUpdateProfile.mockResolvedValueOnce({ ...updatedProfile } as any);
    fireEvent.press(screen.getByText('Save Changes'));
    await waitFor(() => expect(screen.getByTestId('profile-form-success-banner')).toBeTruthy());

    expect(flatStyle(screen.getByTestId('profile-form-success-banner'))).toMatchObject({
      backgroundColor: theme.backgroundSelected,
      borderColor: theme.secondaryAccent,
    });
    expect(flatStyle(screen.getByText('Artisan profile updated successfully.'))).toMatchObject({
      color: theme.secondaryAccent,
    });
  });

  it('redirects when unauthenticated', async () => {
    setAuth(false);
    await render(<ArtisanProfileScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'));
  });

  it('shows loading state', async () => {
    mockedGetProfile.mockReturnValue(new Promise(() => {}) as any);
    await render(<ArtisanProfileScreen />);
    await waitFor(() => expect(screen.getByText('Loading profile...')).toBeTruthy());
  });

  it('shows load error and retries', async () => {
    mockedGetProfile.mockRejectedValueOnce(new ApiNetworkError('network'));
    await render(<ArtisanProfileScreen />);
    await waitFor(() =>
      expect(screen.getByText(/Could not reach the ArtisanConnect server/)).toBeTruthy()
    );
    mockedGetProfile.mockResolvedValue({ ...baseProfile } as any);
    fireEvent.press(screen.getByText('Retry'));
    await waitFor(() => expect(screen.getByText('Edit Artisan Profile')).toBeTruthy());
    expect(mockedGetProfile).toHaveBeenCalledTimes(2);
  });

  it('shows create mode after 404', async () => {
    mockedGetProfile.mockRejectedValue(
      new ApiError(404, 'ARTISAN_PROFILE_NOT_FOUND', 'not found')
    );
    await render(<ArtisanProfileScreen />);
    await waitFor(() => expect(screen.getByText('Create Artisan Profile')).toBeTruthy());
  });

  it('shows edit mode for existing profile', async () => {
    await render(<ArtisanProfileScreen />);
    await waitFor(() => expect(screen.getByText('Edit Artisan Profile')).toBeTruthy());
    expect(screen.getByDisplayValue('Test Shop')).toBeTruthy();
    expect(screen.getByDisplayValue('test-shop')).toBeTruthy();
  });

  it('validates required fields', async () => {
    mockedGetProfile.mockRejectedValue(
      new ApiError(404, 'ARTISAN_PROFILE_NOT_FOUND', 'not found')
    );
    await render(<ArtisanProfileScreen />);
    await waitFor(() => expect(screen.getByText('Create Profile')).toBeTruthy());
    fireEvent.press(screen.getByText('Create Profile'));
    await waitFor(() => {
      expect(screen.getByText('Business name is required.')).toBeTruthy();
      expect(screen.getByText('Slug is required.')).toBeTruthy();
      expect(screen.getByText('Craft specialty is required.')).toBeTruthy();
      expect(screen.getByText('Region is required.')).toBeTruthy();
      expect(screen.getByText('City is required.')).toBeTruthy();
    });
  });

  it('validates field length', async () => {
    mockedGetProfile.mockRejectedValue(
      new ApiError(404, 'ARTISAN_PROFILE_NOT_FOUND', 'not found')
    );
    await render(<ArtisanProfileScreen />);
    await waitFor(() => expect(screen.getByText('Create Profile')).toBeTruthy());
    fireEvent.changeText(screen.getByLabelText('Business Name *'), 'A');
    await waitFor(() => expect(screen.getByDisplayValue('A')).toBeTruthy());
    fireEvent.press(screen.getByText('Create Profile'));
    await waitFor(() =>
      expect(screen.getByText('Business name must be at least 2 characters.')).toBeTruthy()
    );
  });

  it('creates a profile', async () => {
    mockedGetProfile.mockRejectedValue(
      new ApiError(404, 'ARTISAN_PROFILE_NOT_FOUND', 'not found')
    );
    mockedCreateProfile.mockResolvedValue({ ...baseProfile } as any);
    await render(<ArtisanProfileScreen />);
    await waitFor(() => expect(screen.getByText('Create Profile')).toBeTruthy());
    await fillValidForm();
    fireEvent.press(screen.getByText('Create Profile'));
    await waitFor(() =>
      expect(screen.getByText('Artisan profile created successfully.')).toBeTruthy()
    );
    expect(mockedCreateProfile).toHaveBeenCalledWith('test-token', {
      business_name: 'Test Shop',
      slug: 'test-shop',
      craft_specialty: 'Weaving',
      region: 'Addis Ababa',
      city: 'Gullele',
      bio: 'Bio text',
    });
  });

  it('updates a profile', async () => {
    mockedUpdateProfile.mockResolvedValue({ ...updatedProfile } as any);
    await render(<ArtisanProfileScreen />);
    await waitFor(() => expect(screen.getByText('Save Changes')).toBeTruthy());
    fireEvent.changeText(screen.getByLabelText('Business Name *'), 'Updated Shop');
    await waitFor(() => expect(screen.getByDisplayValue('Updated Shop')).toBeTruthy());
    fireEvent.press(screen.getByText('Save Changes'));
    await waitFor(() =>
      expect(screen.getByText('Artisan profile updated successfully.')).toBeTruthy()
    );
    expect(mockedUpdateProfile).toHaveBeenCalledWith('test-token', {
      business_name: 'Updated Shop',
      slug: 'test-shop',
      craft_specialty: 'Weaving',
      region: 'Addis Ababa',
      city: 'Gullele',
      bio: 'Bio text',
    });
  });

  it('handles duplicate profile conflict', async () => {
    mockedGetProfile
      .mockRejectedValueOnce(new ApiError(404, 'ARTISAN_PROFILE_NOT_FOUND', 'not found'))
      .mockResolvedValueOnce({ ...baseProfile } as any);
    mockedCreateProfile.mockRejectedValue(
      new ApiError(409, 'ARTISAN_PROFILE_ALREADY_EXISTS', 'already exists')
    );
    await render(<ArtisanProfileScreen />);
    await waitFor(() => expect(screen.getByText('Create Profile')).toBeTruthy());
    await fillValidForm();
    fireEvent.press(screen.getByText('Create Profile'));
    await waitFor(() =>
      expect(screen.getByText('An artisan profile already exists. Loading it for editing.')).toBeTruthy()
    );
    await waitFor(() => expect(screen.getByText('Edit Artisan Profile')).toBeTruthy());
  });

  it('handles slug conflict', async () => {
    mockedCreateProfile.mockRejectedValue(
      new ApiError(409, 'ARTISAN_SLUG_ALREADY_EXISTS', 'slug taken')
    );
    mockedGetProfile.mockRejectedValue(
      new ApiError(404, 'ARTISAN_PROFILE_NOT_FOUND', 'not found')
    );
    await render(<ArtisanProfileScreen />);
    await waitFor(() => expect(screen.getByText('Create Profile')).toBeTruthy());
    await fillValidForm();
    fireEvent.press(screen.getByText('Create Profile'));
    await waitFor(() => {
      expect(screen.getByText('This slug is already in use.')).toBeTruthy();
      expect(screen.getByText('slug taken')).toBeTruthy();
    });
  });

  it('picks a profile image', async () => {
    mockedPicker.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file://profile.png', name: 'profile.png', size: 100, mimeType: 'image/png' }],
    } as any);
    await render(<ArtisanProfileScreen />);
    await waitFor(() => expect(screen.getByText('Choose Profile Image')).toBeTruthy());
    fireEvent.press(screen.getByText('Choose Profile Image'));
    await waitFor(() => expect(screen.getByText('Remove Selection')).toBeTruthy());
    expect(screen.getByText('Upload Profile Image')).toBeTruthy();
  });

  it('cancels profile image picking', async () => {
    mockedPicker.mockResolvedValue({ canceled: true } as any);
    await render(<ArtisanProfileScreen />);
    await waitFor(() => expect(screen.getByText('Choose Profile Image')).toBeTruthy());
    fireEvent.press(screen.getByText('Choose Profile Image'));
    await waitFor(() => expect(screen.queryByText('Remove Selection')).toBeNull());
  });

  it('validates unsupported image type', async () => {
    mockedPicker.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file://bad.gif', name: 'bad.gif', size: 100, mimeType: 'image/gif' }],
    } as any);
    await render(<ArtisanProfileScreen />);
    await waitFor(() => expect(screen.getByText('Choose Profile Image')).toBeTruthy());
    fireEvent.press(screen.getByText('Choose Profile Image'));
    await waitFor(() =>
      expect(screen.getByText('Only JPEG, PNG, and WebP images are supported.')).toBeTruthy()
    );
  });

  it('validates oversized image', async () => {
    mockedPicker.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file://big.png', name: 'big.png', size: 6 * 1024 * 1024, mimeType: 'image/png' }],
    } as any);
    await render(<ArtisanProfileScreen />);
    await waitFor(() => expect(screen.getByText('Choose Profile Image')).toBeTruthy());
    fireEvent.press(screen.getByText('Choose Profile Image'));
    await waitFor(() =>
      expect(screen.getByText('Image exceeds the 5 MB size limit.')).toBeTruthy()
    );
  });

  it('uploads profile image successfully', async () => {
    const refreshArtisanProfile = jest.fn().mockResolvedValue(undefined);
    setAuth(true, refreshArtisanProfile);
    mockedPicker.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file://profile.png', name: 'profile.png', size: 100, mimeType: 'image/png' }],
    } as any);
    mockedUploadImage.mockResolvedValue({ ...imageProfile } as any);
    await render(<ArtisanProfileScreen />);
    await waitFor(() => expect(screen.getByText('Choose Profile Image')).toBeTruthy());
    fireEvent.press(screen.getByText('Choose Profile Image'));
    await waitFor(() => expect(screen.getByText('Upload Profile Image')).toBeTruthy());
    fireEvent.press(screen.getByText('Upload Profile Image'));
    await waitFor(() =>
      expect(screen.getByText('Profile image uploaded successfully.')).toBeTruthy()
    );
    expect(mockedUploadImage).toHaveBeenCalled();
    expect(refreshArtisanProfile).toHaveBeenCalled();
  });

  it('handles profile image upload failure', async () => {
    mockedPicker.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file://profile.png', name: 'profile.png', size: 100, mimeType: 'image/png' }],
    } as any);
    mockedUploadImage.mockRejectedValueOnce(new ApiError(400, 'BAD', 'image upload failed'));
    await render(<ArtisanProfileScreen />);
    await waitFor(() => expect(screen.getByText('Choose Profile Image')).toBeTruthy());
    fireEvent.press(screen.getByText('Choose Profile Image'));
    await waitFor(() => expect(screen.getByText('Upload Profile Image')).toBeTruthy());
    fireEvent.press(screen.getByText('Upload Profile Image'));
    await waitFor(() => expect(screen.getByText('image upload failed')).toBeTruthy());
  });

  it('handles profile refresh failure during image upload', async () => {
    const refreshArtisanProfile = jest.fn().mockRejectedValue(new Error('refresh failed'));
    setAuth(true, refreshArtisanProfile);
    mockedPicker.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file://profile.png', name: 'profile.png', size: 100, mimeType: 'image/png' }],
    } as any);
    mockedUploadImage.mockResolvedValue({ ...imageProfile } as any);
    await render(<ArtisanProfileScreen />);
    await waitFor(() => expect(screen.getByText('Choose Profile Image')).toBeTruthy());
    fireEvent.press(screen.getByText('Choose Profile Image'));
    await waitFor(() => expect(screen.getByText('Upload Profile Image')).toBeTruthy());
    fireEvent.press(screen.getByText('Upload Profile Image'));
    await waitFor(() =>
      expect(screen.getByText('Could not upload the profile image. Please try again.')).toBeTruthy()
    );
  });

  it('navigates to management screens', async () => {
    await render(<ArtisanProfileScreen />);
    await waitFor(() => expect(screen.getByText('Upload Verification Document')).toBeTruthy());
    fireEvent.press(screen.getByText('Upload Verification Document'));
    expect(router.push).toHaveBeenCalledWith('/artisan/document-upload');
    fireEvent.press(screen.getByText('View Submitted Documents'));
    expect(router.push).toHaveBeenCalledWith('/artisan/documents');
    fireEvent.press(screen.getByText('Verification Status'));
    expect(router.push).toHaveBeenCalledWith('/artisan/verification');
  });
});
