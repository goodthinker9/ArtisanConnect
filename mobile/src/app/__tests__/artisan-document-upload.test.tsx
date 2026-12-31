/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import ArtisanDocumentUploadScreen from '@/app/artisan/document-upload';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: ({ name }: any) => {
    const React = require('react');
    return React.createElement('Text', { testID: `icon-${name}` }, name);
  },
}));

jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), push: jest.fn() },
}));

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(),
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
  uploadArtisanDocument: jest.fn(),
}));

import { useAuth } from '@/context/AuthContext';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';
import { ApiError, ApiNetworkError, uploadArtisanDocument } from '@/services/artisanApi';
import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';

const mockedUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockedUseThemeContext = useThemeContext as jest.MockedFunction<typeof useThemeContext>;
const mockedUseThemeColors = useThemeColors as jest.MockedFunction<typeof useThemeColors>;
const mockedPicker = DocumentPicker.getDocumentAsync as jest.MockedFunction<typeof DocumentPicker.getDocumentAsync>;
const mockedUpload = uploadArtisanDocument as jest.MockedFunction<typeof uploadArtisanDocument>;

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
const darkColors = { ...lightColors, background: '#171512', backgroundElement: '#24201A', backgroundSelected: '#2F2A23', text: '#F4EFE4', textSecondary: '#C8C0B2', accent: '#D47A56', secondaryAccent: '#6FA08F', border: '#3A342C', error: '#E07A7A' };

function setTheme(colors: any, resolvedTheme: 'light' | 'dark') {
  mockedUseThemeColors.mockReturnValue(colors);
  mockedUseThemeContext.mockReturnValue({ preference: resolvedTheme, setPreference: jest.fn(), resolvedTheme, isThemeReady: true } as any);
}

function flatStyle(node: { props: { style?: any } }) {
  return StyleSheet.flatten(node.props.style) ?? {};
}

beforeEach(() => {
  jest.resetAllMocks();
  const refreshArtisanProfile = jest.fn().mockResolvedValue(undefined);
  mockedUseAuth.mockReturnValue({ isAuthenticated: true, accessToken: 'test-token', refreshArtisanProfile } as any);
  setTheme(lightColors, 'light');
  mockedPicker.mockResolvedValue({ canceled: true } as any);
  mockedUpload.mockResolvedValue({
    id: 'doc-1',
    artisan_profile_id: 'profile-1',
    submission_round: 1,
    document_type: 'national_id',
    file_name: 'uploaded.pdf',
    mime_type: 'application/pdf',
    file_size_bytes: 100,
    document_status: 'submitted',
    notes: null,
    uploaded_by: 'user-1',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  } as any);
});

afterEach(() => cleanup());

describe('ArtisanDocumentUploadScreen', () => {
  it('renders in light theme', async () => {
    const { toJSON } = await render(<ArtisanDocumentUploadScreen />);
    await waitFor(() => expect(screen.getByText('Upload Verification Document')).toBeTruthy());
    expect(JSON.stringify(toJSON())).toContain(lightColors.background);
  });

  it('renders in dark theme', async () => {
    setTheme(darkColors, 'dark');
    const { toJSON } = await render(<ArtisanDocumentUploadScreen />);
    await waitFor(() => expect(screen.getByText('Upload Verification Document')).toBeTruthy());
    expect(JSON.stringify(toJSON())).toContain(darkColors.background);
  });

  it.each([
    ['light', lightColors],
    ['dark', darkColors],
  ] as const)('applies %s theme colors to screen, card, section titles, type chips, and empty file card', async (mode, theme) => {
    setTheme(theme, mode);
    await render(<ArtisanDocumentUploadScreen />);
    await waitFor(() => expect(screen.getByText('Upload Verification Document')).toBeTruthy());

    expect(flatStyle(screen.getByTestId('artisan-document-upload-screen'))).toMatchObject({
      backgroundColor: theme.background,
    });
    expect(flatStyle(screen.getByText('Upload Verification Document'))).toMatchObject({
      color: theme.text,
    });
    expect(
      flatStyle(
        screen.getByText('Upload one document at a time. Accepted files: JPEG, PNG, WebP, and PDF up to 10 MB.')
      )
    ).toMatchObject({ color: theme.textSecondary });

    expect(flatStyle(screen.getByTestId('artisan-document-upload-card'))).toMatchObject({
      backgroundColor: theme.backgroundElement,
      borderColor: theme.border,
    });
    expect(flatStyle(screen.getByText('Document Type'))).toMatchObject({ color: theme.text });
    expect(flatStyle(screen.getByText('Selected File'))).toMatchObject({ color: theme.text });

    expect(flatStyle(screen.getByTestId('document-type-chip-national_id'))).toMatchObject({
      borderColor: theme.secondaryAccent,
      backgroundColor: theme.backgroundSelected,
    });
    expect(flatStyle(screen.getByText('National ID'))).toMatchObject({
      color: theme.secondaryAccent,
    });
    expect(flatStyle(screen.getByTestId('document-type-chip-business_license'))).toMatchObject({
      borderColor: theme.border,
      backgroundColor: theme.backgroundElement,
    });
    expect(flatStyle(screen.getByText('Business License'))).toMatchObject({
      color: theme.textSecondary,
    });

    expect(flatStyle(screen.getByTestId('empty-file-card'))).toMatchObject({
      backgroundColor: theme.background,
      borderColor: theme.border,
    });
    expect(flatStyle(screen.getByText('No file selected.'))).toMatchObject({
      color: theme.textSecondary,
    });
  });

  it.each([
    ['light', lightColors],
    ['dark', darkColors],
  ] as const)('applies %s theme colors to selected file card, icon, filename, and metadata', async (mode, theme) => {
    setTheme(theme, mode);
    mockedPicker.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file://doc.pdf', name: 'doc.pdf', size: 100, mimeType: 'application/pdf' }],
    } as any);
    await render(<ArtisanDocumentUploadScreen />);
    await waitFor(() => expect(screen.getByText('Choose File')).toBeTruthy());
    fireEvent.press(screen.getByText('Choose File'));
    await waitFor(() => expect(screen.getByTestId('selected-file-card')).toBeTruthy());

    expect(flatStyle(screen.getByTestId('selected-file-card'))).toMatchObject({
      backgroundColor: theme.backgroundSelected,
      borderColor: theme.border,
    });
    expect(flatStyle(screen.getByTestId('selected-file-icon'))).toMatchObject({
      backgroundColor: theme.backgroundSelected,
    });
    expect(flatStyle(screen.getByText('doc.pdf'))).toMatchObject({ color: theme.text });
    expect(flatStyle(screen.getByText('100 B • application/pdf'))).toMatchObject({
      color: theme.textSecondary,
    });
  });

  it.each([
    ['light', lightColors],
    ['dark', darkColors],
  ] as const)('applies %s theme colors to validation error and form error banner', async (mode, theme) => {
    setTheme(theme, mode);
    mockedPicker.mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file://empty.pdf', name: 'empty.pdf', size: 0, mimeType: 'application/pdf' }],
    } as any);
    await render(<ArtisanDocumentUploadScreen />);
    await waitFor(() => expect(screen.getByText('Choose File')).toBeTruthy());
    fireEvent.press(screen.getByText('Choose File'));
    await waitFor(() => expect(screen.getByText('The selected file is empty.')).toBeTruthy());
    expect(flatStyle(screen.getByText('The selected file is empty.'))).toMatchObject({
      color: theme.error,
    });

    mockedPicker.mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file://doc.pdf', name: 'doc.pdf', size: 100, mimeType: 'application/pdf' }],
    } as any);
    mockedUpload.mockRejectedValueOnce(new ApiError(400, 'BAD', 'bad upload'));
    fireEvent.press(screen.getByText('Choose File'));
    await waitFor(() => expect(screen.getByText('doc.pdf')).toBeTruthy());
    fireEvent.press(screen.getByText('Upload Document'));
    await waitFor(() => expect(screen.getByTestId('document-upload-error-banner')).toBeTruthy());

    expect(flatStyle(screen.getByTestId('document-upload-error-banner'))).toMatchObject({
      backgroundColor: theme.backgroundSelected,
      borderColor: theme.error,
    });
    expect(flatStyle(screen.getByText('bad upload'))).toMatchObject({
      color: theme.error,
    });
  });

  it.each([
    ['light', lightColors],
    ['dark', darkColors],
  ] as const)('applies %s theme colors to success and refresh warning banners', async (mode, theme) => {
    setTheme(theme, mode);
    const refreshArtisanProfile = jest.fn().mockRejectedValue(new Error('refresh failed'));
    mockedUseAuth.mockReturnValue({ isAuthenticated: true, accessToken: 'test-token', refreshArtisanProfile } as any);
    mockedPicker.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file://doc.pdf', name: 'doc.pdf', size: 100, mimeType: 'application/pdf' }],
    } as any);
    await render(<ArtisanDocumentUploadScreen />);
    await waitFor(() => expect(screen.getByText('Choose File')).toBeTruthy());
    fireEvent.press(screen.getByText('Choose File'));
    await waitFor(() => expect(screen.getByText('doc.pdf')).toBeTruthy());
    fireEvent.press(screen.getByText('Upload Document'));
    await waitFor(() => {
      expect(screen.getByTestId('document-upload-success-banner')).toBeTruthy();
      expect(screen.getByTestId('document-upload-warning-banner')).toBeTruthy();
    });

    expect(flatStyle(screen.getByTestId('document-upload-success-banner'))).toMatchObject({
      backgroundColor: theme.backgroundSelected,
      borderColor: theme.secondaryAccent,
    });
    expect(flatStyle(screen.getByText('uploaded.pdf uploaded successfully.'))).toMatchObject({
      color: theme.secondaryAccent,
    });
    expect(flatStyle(screen.getByTestId('document-upload-warning-banner'))).toMatchObject({
      backgroundColor: theme.backgroundSelected,
      borderColor: theme.accent,
    });
    expect(
      flatStyle(
        screen.getByText(
          'Your document was uploaded successfully, but your profile could not be refreshed. Check Submitted Documents if your status does not update.'
        )
      )
    ).toMatchObject({ color: theme.accent });
  });

  it('redirects when unauthenticated', async () => {
    mockedUseAuth.mockReturnValue({ isAuthenticated: false, accessToken: null, refreshArtisanProfile: jest.fn() } as any);
    await render(<ArtisanDocumentUploadScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'));
  });

  it('selects document type', async () => {
    await render(<ArtisanDocumentUploadScreen />);
    await waitFor(() => expect(screen.getByText('Upload Verification Document')).toBeTruthy());
    fireEvent.press(screen.getByText('Business License'));
    // upload later verifies type
  });

  it('handles file picker success', async () => {
    mockedPicker.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file://doc.pdf', name: 'doc.pdf', size: 100, mimeType: 'application/pdf' }],
    } as any);
    await render(<ArtisanDocumentUploadScreen />);
    await waitFor(() => expect(screen.getByText('Choose File')).toBeTruthy());
    fireEvent.press(screen.getByText('Choose File'));
    await waitFor(() => expect(screen.getByText('doc.pdf')).toBeTruthy());
  });

  it('handles file picker cancellation', async () => {
    mockedPicker.mockResolvedValue({ canceled: true } as any);
    await render(<ArtisanDocumentUploadScreen />);
    await waitFor(() => expect(screen.getByText('Choose File')).toBeTruthy());
    fireEvent.press(screen.getByText('Choose File'));
    await waitFor(() => expect(screen.getByText('No file selected.')).toBeTruthy());
  });

  it('handles file picker error', async () => {
    mockedPicker.mockRejectedValue(new Error('picker failed'));
    await render(<ArtisanDocumentUploadScreen />);
    await waitFor(() => expect(screen.getByText('Choose File')).toBeTruthy());
    fireEvent.press(screen.getByText('Choose File'));
    await waitFor(() => expect(screen.getByText('Could not open the file picker. Try again.')).toBeTruthy());
  });

  it('validates empty file', async () => {
    mockedPicker.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file://empty.pdf', name: 'empty.pdf', size: 0, mimeType: 'application/pdf' }],
    } as any);
    await render(<ArtisanDocumentUploadScreen />);
    await waitFor(() => expect(screen.getByText('Choose File')).toBeTruthy());
    fireEvent.press(screen.getByText('Choose File'));
    await waitFor(() => expect(screen.getByText('The selected file is empty.')).toBeTruthy());
  });

  it('validates oversized file', async () => {
    mockedPicker.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file://big.pdf', name: 'big.pdf', size: 11 * 1024 * 1024, mimeType: 'application/pdf' }],
    } as any);
    await render(<ArtisanDocumentUploadScreen />);
    await waitFor(() => expect(screen.getByText('Choose File')).toBeTruthy());
    fireEvent.press(screen.getByText('Choose File'));
    await waitFor(() => expect(screen.getByText('The document exceeds the 10 MB size limit.')).toBeTruthy());
  });

  it('validates unsupported MIME type', async () => {
    mockedPicker.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file://bad.gif', name: 'bad.gif', size: 100, mimeType: 'image/gif' }],
    } as any);
    await render(<ArtisanDocumentUploadScreen />);
    await waitFor(() => expect(screen.getByText('Choose File')).toBeTruthy());
    fireEvent.press(screen.getByText('Choose File'));
    await waitFor(() => expect(screen.getByText('Only JPEG, PNG, WebP, and PDF files are supported.')).toBeTruthy());
  });

  it('validates notes over 500 characters', async () => {
    mockedPicker.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file://doc.pdf', name: 'doc.pdf', size: 100, mimeType: 'application/pdf' }],
    } as any);
    await render(<ArtisanDocumentUploadScreen />);
    await waitFor(() => expect(screen.getByText('Choose File')).toBeTruthy());
    fireEvent.press(screen.getByText('Choose File'));
    await waitFor(() => expect(screen.getByText('doc.pdf')).toBeTruthy());
    fireEvent.changeText(screen.getByLabelText('Notes'), 'a'.repeat(501));
    await waitFor(() => expect(screen.getByDisplayValue('a'.repeat(501))).toBeTruthy());
    fireEvent.press(screen.getByText('Upload Document'));
    await waitFor(() => expect(screen.getByText('Notes cannot exceed 500 characters.')).toBeTruthy());
  });

  it('uploads successfully', async () => {
    mockedPicker.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file://doc.pdf', name: 'doc.pdf', size: 100, mimeType: 'application/pdf' }],
    } as any);
    await render(<ArtisanDocumentUploadScreen />);
    await waitFor(() => expect(screen.getByText('Choose File')).toBeTruthy());
    fireEvent.press(screen.getByText('Choose File'));
    await waitFor(() => expect(screen.getByText('doc.pdf')).toBeTruthy());
    fireEvent.press(screen.getByText('Upload Document'));
    await waitFor(() => expect(screen.getByText('uploaded.pdf uploaded successfully.')).toBeTruthy());
    const auth = mockedUseAuth.mock.results[0]?.value;
    expect(auth.refreshArtisanProfile).toHaveBeenCalled();
  });

  it('handles ApiError', async () => {
    mockedUpload.mockRejectedValueOnce(new ApiError(400, 'BAD', 'bad upload'));
    mockedPicker.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file://doc.pdf', name: 'doc.pdf', size: 100, mimeType: 'application/pdf' }],
    } as any);
    await render(<ArtisanDocumentUploadScreen />);
    await waitFor(() => expect(screen.getByText('Choose File')).toBeTruthy());
    fireEvent.press(screen.getByText('Choose File'));
    await waitFor(() => expect(screen.getByText('doc.pdf')).toBeTruthy());
    fireEvent.press(screen.getByText('Upload Document'));
    await waitFor(() => expect(screen.getByText('bad upload')).toBeTruthy());
  });

  it('handles ApiNetworkError', async () => {
    mockedUpload.mockRejectedValueOnce(new ApiNetworkError('network'));
    mockedPicker.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file://doc.pdf', name: 'doc.pdf', size: 100, mimeType: 'application/pdf' }],
    } as any);
    await render(<ArtisanDocumentUploadScreen />);
    await waitFor(() => expect(screen.getByText('Choose File')).toBeTruthy());
    fireEvent.press(screen.getByText('Choose File'));
    await waitFor(() => expect(screen.getByText('doc.pdf')).toBeTruthy());
    fireEvent.press(screen.getByText('Upload Document'));
    await waitFor(() => expect(screen.getByText('Could not confirm whether your document was uploaded. Check Submitted Documents before trying again.')).toBeTruthy());
  });

  it('shows refresh warning', async () => {
    const refreshArtisanProfile = jest.fn().mockRejectedValue(new Error('refresh failed'));
    mockedUseAuth.mockReturnValue({ isAuthenticated: true, accessToken: 'test-token', refreshArtisanProfile } as any);
    mockedPicker.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file://doc.pdf', name: 'doc.pdf', size: 100, mimeType: 'application/pdf' }],
    } as any);
    await render(<ArtisanDocumentUploadScreen />);
    await waitFor(() => expect(screen.getByText('Choose File')).toBeTruthy());
    fireEvent.press(screen.getByText('Choose File'));
    await waitFor(() => expect(screen.getByText('doc.pdf')).toBeTruthy());
    fireEvent.press(screen.getByText('Upload Document'));
    await waitFor(() => expect(screen.getByText('Your document was uploaded successfully, but your profile could not be refreshed. Check Submitted Documents if your status does not update.')).toBeTruthy());
  });

  it('clears selected file', async () => {
    mockedPicker.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file://doc.pdf', name: 'doc.pdf', size: 100, mimeType: 'application/pdf' }],
    } as any);
    await render(<ArtisanDocumentUploadScreen />);
    await waitFor(() => expect(screen.getByText('Choose File')).toBeTruthy());
    fireEvent.press(screen.getByText('Choose File'));
    await waitFor(() => expect(screen.getByText('doc.pdf')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Remove selected file'));
    await waitFor(() => expect(screen.getByText('No file selected.')).toBeTruthy());
  });

  it('navigates to submitted documents', async () => {
    mockedUpload.mockResolvedValue({
      id: 'doc-1',
      artisan_profile_id: 'profile-1',
      submission_round: 1,
      document_type: 'national_id',
      file_name: 'uploaded.pdf',
      mime_type: 'application/pdf',
      file_size_bytes: 100,
      document_status: 'submitted',
      notes: null,
      uploaded_by: 'user-1',
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    } as any);
    mockedPicker.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file://doc.pdf', name: 'doc.pdf', size: 100, mimeType: 'application/pdf' }],
    } as any);
    await render(<ArtisanDocumentUploadScreen />);
    await waitFor(() => expect(screen.getByText('Choose File')).toBeTruthy());
    fireEvent.press(screen.getByText('Choose File'));
    await waitFor(() => expect(screen.getByText('doc.pdf')).toBeTruthy());
    fireEvent.press(screen.getByText('Upload Document'));
    await waitFor(() => expect(screen.getByText('View Submitted Documents')).toBeTruthy());
    fireEvent.press(screen.getByText('View Submitted Documents'));
    expect(router.push).toHaveBeenCalledWith('/artisan/documents');
  });

  it('uploads with selected type', async () => {
    mockedPicker.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file://doc.pdf', name: 'doc.pdf', size: 100, mimeType: 'application/pdf' }],
    } as any);
    await render(<ArtisanDocumentUploadScreen />);
    await waitFor(() => expect(screen.getByText('Choose File')).toBeTruthy());
    fireEvent.press(screen.getByText('Other'));
    fireEvent.press(screen.getByText('Choose File'));
    await waitFor(() => expect(screen.getByText('doc.pdf')).toBeTruthy());
    fireEvent.press(screen.getByText('Upload Document'));
    await waitFor(() => expect(mockedUpload).toHaveBeenCalled());
    expect(mockedUpload.mock.calls[0][2]).toMatchObject({ document_type: 'other' });
  });
});