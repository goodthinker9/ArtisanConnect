/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import ArtisanDocumentsScreen from '@/app/artisan/documents';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: ({ name }: any) => {
    const React = require('react');
    return React.createElement('Text', { testID: `icon-${name}` }, name);
  },
}));

jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), push: jest.fn() },
  useFocusEffect: (cb: any) => {
    const React = require('react');
    React.useEffect(() => cb(), []);
  },
}));

jest.mock('expo-web-browser', () => ({
  openBrowserAsync: jest.fn(),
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
  listArtisanDocuments: jest.fn(),
  getArtisanDocumentDownload: jest.fn(),
}));

import { useAuth } from '@/context/AuthContext';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';
import { getArtisanDocumentDownload, listArtisanDocuments } from '@/services/artisanApi';
import * as WebBrowser from 'expo-web-browser';
import { router } from 'expo-router';

const mockedUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockedUseThemeContext = useThemeContext as jest.MockedFunction<typeof useThemeContext>;
const mockedUseThemeColors = useThemeColors as jest.MockedFunction<typeof useThemeColors>;
const mockedListDocuments = listArtisanDocuments as jest.MockedFunction<typeof listArtisanDocuments>;
const mockedGetDownload = getArtisanDocumentDownload as jest.MockedFunction<typeof getArtisanDocumentDownload>;
const mockedOpenBrowser = WebBrowser.openBrowserAsync as jest.MockedFunction<typeof WebBrowser.openBrowserAsync>;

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
  mockedUseThemeContext.mockReturnValue({ preference: resolvedTheme, setPreference: jest.fn(), resolvedTheme, isThemeReady: true } as any);
}

function flatStyle(node: { props: { style?: any } }) {
  return StyleSheet.flatten(node.props.style) ?? {};
}

const sampleDocuments = [
  {
    id: 'doc-1',
    artisan_profile_id: 'profile-1',
    submission_round: 1,
    document_type: 'national_id' as const,
    file_name: 'id.pdf',
    mime_type: 'application/pdf',
    file_size_bytes: 1024,
    document_status: 'accepted' as const,
    notes: null,
    uploaded_by: 'user-1',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'doc-2',
    artisan_profile_id: 'profile-1',
    submission_round: 1,
    document_type: 'business_license' as const,
    file_name: 'license.pdf',
    mime_type: 'application/pdf',
    file_size_bytes: 2048,
    document_status: 'rejected' as const,
    notes: null,
    uploaded_by: 'user-1',
    created_at: '2026-01-02T00:00:00.000Z',
    updated_at: '2026-01-02T00:00:00.000Z',
  },
  {
    id: 'doc-3',
    artisan_profile_id: 'profile-1',
    submission_round: 1,
    document_type: 'craft_certificate' as const,
    file_name: 'cert.pdf',
    mime_type: 'application/pdf',
    file_size_bytes: 3072,
    document_status: 'superseded' as const,
    notes: null,
    uploaded_by: 'user-1',
    created_at: '2026-01-03T00:00:00.000Z',
    updated_at: '2026-01-03T00:00:00.000Z',
  },
  {
    id: 'doc-4',
    artisan_profile_id: 'profile-1',
    submission_round: 1,
    document_type: 'workshop_photo' as const,
    file_name: 'photo.jpg',
    mime_type: 'image/jpeg',
    file_size_bytes: 4096,
    document_status: 'submitted' as const,
    notes: null,
    uploaded_by: 'user-1',
    created_at: '2026-01-04T00:00:00.000Z',
    updated_at: '2026-01-04T00:00:00.000Z',
  },
];

beforeEach(() => {
  jest.resetAllMocks();
  mockedUseAuth.mockReturnValue({ isAuthenticated: true, accessToken: 'test-token' } as any);
  setTheme(lightColors, 'light');
  mockedListDocuments.mockResolvedValue({
    documents: sampleDocuments,
    pagination: { page: 1, limit: 20, total: 4, total_pages: 1 },
  } as any);
  mockedGetDownload.mockResolvedValue({
    signed_url: 'https://example.com/signed',
    expires_in: 60,
    document: sampleDocuments[0],
  } as any);
  mockedOpenBrowser.mockResolvedValue({ type: 'opened' } as any);
});

afterEach(() => {
  cleanup();
});

describe('ArtisanDocumentsScreen', () => {
  it('renders in light theme', async () => {
    const { toJSON } = await render(<ArtisanDocumentsScreen />);
    await waitFor(() => {
      expect(screen.getByText('Submitted Documents')).toBeTruthy();
    });
    expect(JSON.stringify(toJSON())).toContain(lightColors.background);
  });

  it('renders in dark theme', async () => {
    setTheme(darkColors, 'dark');
    const { toJSON } = await render(<ArtisanDocumentsScreen />);
    await waitFor(() => {
      expect(screen.getByText('Submitted Documents')).toBeTruthy();
    });
    expect(JSON.stringify(toJSON())).toContain(darkColors.background);
  });

  it('shows loading state', async () => {
    mockedListDocuments.mockReturnValue(new Promise(() => {}) as any);
    await render(<ArtisanDocumentsScreen />);
    await waitFor(() => {
      expect(screen.getByText('Loading documents...')).toBeTruthy();
    });
  });

  it('shows empty state', async () => {
    mockedListDocuments.mockResolvedValue({
      documents: [],
      pagination: { page: 1, limit: 20, total: 0, total_pages: 0 },
    } as any);
    await render(<ArtisanDocumentsScreen />);
    await waitFor(() => {
      expect(screen.getByText('No documents submitted yet')).toBeTruthy();
    });
  });

  it('shows error state and retries', async () => {
    const { ApiNetworkError } = jest.requireActual('@/services/artisanApi');
    mockedListDocuments.mockRejectedValueOnce(new ApiNetworkError('network'));
    await render(<ArtisanDocumentsScreen />);
    await waitFor(() => {
      expect(screen.getByText(/Could not reach the ArtisanConnect server/)).toBeTruthy();
    });
    mockedListDocuments.mockResolvedValue({
      documents: [],
      pagination: { page: 1, limit: 20, total: 0, total_pages: 0 },
    } as any);
    fireEvent.press(screen.getByText('Retry'));
    await waitFor(() => {
      expect(mockedListDocuments).toHaveBeenCalledTimes(2);
    });
  });

  it('renders document list and statuses', async () => {
    await render(<ArtisanDocumentsScreen />);
    await waitFor(() => {
      expect(screen.getByText('id.pdf')).toBeTruthy();
      expect(screen.getByText('license.pdf')).toBeTruthy();
      expect(screen.getByText('accepted')).toBeTruthy();
      expect(screen.getByText('rejected')).toBeTruthy();
      expect(screen.getByText('superseded')).toBeTruthy();
      expect(screen.getByText('submitted')).toBeTruthy();
    });
  });

  it('navigates to upload screen', async () => {
    await render(<ArtisanDocumentsScreen />);
    await waitFor(() => {
      expect(screen.getByText('Upload Document')).toBeTruthy();
    });
    fireEvent.press(screen.getByText('Upload Document'));
    expect(router.push).toHaveBeenCalledWith('/artisan/document-upload');
  });

  it('opens document in browser on tap', async () => {
    await render(<ArtisanDocumentsScreen />);
    await waitFor(() => {
      expect(screen.getByText('id.pdf')).toBeTruthy();
    });
    fireEvent.press(screen.getByText('id.pdf'));
    await waitFor(() => {
      expect(mockedGetDownload).toHaveBeenCalledWith('test-token', 'doc-1');
      expect(mockedOpenBrowser).toHaveBeenCalledWith('https://example.com/signed');
    });
  });

  it('loads more documents', async () => {
    mockedListDocuments
      .mockResolvedValueOnce({
        documents: [sampleDocuments[0]],
        pagination: { page: 1, limit: 20, total: 2, total_pages: 2 },
      } as any)
      .mockResolvedValueOnce({
        documents: [sampleDocuments[1]],
        pagination: { page: 2, limit: 20, total: 2, total_pages: 2 },
      } as any);
    await render(<ArtisanDocumentsScreen />);
    await waitFor(() => {
      expect(screen.getByText('Load More')).toBeTruthy();
    });
    fireEvent.press(screen.getByText('Load More'));
    await waitFor(() => {
      expect(mockedListDocuments).toHaveBeenLastCalledWith('test-token', 2, 20);
      expect(screen.getByText('license.pdf')).toBeTruthy();
    });
  });

  it.each([
    ['light', lightColors],
    ['dark', darkColors],
  ] as const)('applies %s theme colors to header, document cards, metadata, and status pills', async (mode, theme) => {
    setTheme(theme, mode);
    await render(<ArtisanDocumentsScreen />);
    await waitFor(() => expect(screen.getByText('id.pdf')).toBeTruthy());

    expect(flatStyle(screen.getByTestId('artisan-documents-screen'))).toMatchObject({
      backgroundColor: theme.background,
    });
    expect(flatStyle(screen.getByText('Submitted Documents'))).toMatchObject({
      color: theme.text,
    });
    expect(
      flatStyle(screen.getByText('These documents support your artisan verification application.'))
    ).toMatchObject({
      color: theme.textSecondary,
    });

    expect(flatStyle(screen.getByTestId('artisan-document-card-doc-1'))).toMatchObject({
      backgroundColor: theme.backgroundElement,
      borderColor: theme.border,
    });
    expect(flatStyle(screen.getByTestId('artisan-document-icon-doc-1'))).toMatchObject({
      backgroundColor: theme.backgroundSelected,
    });
    expect(flatStyle(screen.getByText('National ID'))).toMatchObject({
      color: theme.text,
    });
    expect(flatStyle(screen.getByText('id.pdf'))).toMatchObject({
      color: theme.textSecondary,
    });
    expect(flatStyle(screen.getByText('1.0 KB'))).toMatchObject({
      color: theme.textSecondary,
    });
    expect(flatStyle(screen.getAllByText('Tap to view')[0])).toMatchObject({
      color: theme.secondaryAccent,
    });

    expect(flatStyle(screen.getByTestId('artisan-document-status-pill-doc-1'))).toMatchObject({
      borderColor: theme.secondaryAccent,
    });
    expect(flatStyle(screen.getByText('accepted'))).toMatchObject({
      color: theme.secondaryAccent,
    });
    expect(flatStyle(screen.getByTestId('artisan-document-status-pill-doc-2'))).toMatchObject({
      borderColor: theme.error,
    });
    expect(flatStyle(screen.getByText('rejected'))).toMatchObject({
      color: theme.error,
    });
    expect(flatStyle(screen.getByTestId('artisan-document-status-pill-doc-3'))).toMatchObject({
      borderColor: theme.textSecondary,
    });
    expect(flatStyle(screen.getByText('superseded'))).toMatchObject({
      color: theme.textSecondary,
    });
    expect(flatStyle(screen.getByTestId('artisan-document-status-pill-doc-4'))).toMatchObject({
      borderColor: theme.accent,
    });
    expect(flatStyle(screen.getByText('submitted'))).toMatchObject({
      color: theme.accent,
    });
  });

  it.each([
    ['light', lightColors],
    ['dark', darkColors],
  ] as const)('applies %s theme colors to loading state card and text', async (mode, theme) => {
    setTheme(theme, mode);
    mockedListDocuments.mockReturnValueOnce(new Promise(() => {}) as any);
    await render(<ArtisanDocumentsScreen />);
    await waitFor(() => expect(screen.getByTestId('artisan-documents-loading-card')).toBeTruthy());

    expect(flatStyle(screen.getByTestId('artisan-documents-loading-card'))).toMatchObject({
      backgroundColor: theme.backgroundElement,
      borderColor: theme.border,
    });
    expect(flatStyle(screen.getByText('Loading documents...'))).toMatchObject({
      color: theme.textSecondary,
    });
  });

  it.each([
    ['light', lightColors],
    ['dark', darkColors],
  ] as const)('applies %s theme colors to empty state card, title, and text', async (mode, theme) => {
    setTheme(theme, mode);
    mockedListDocuments.mockResolvedValueOnce({
      documents: [],
      pagination: { page: 1, limit: 20, total: 0, total_pages: 0 },
    } as any);
    await render(<ArtisanDocumentsScreen />);
    await waitFor(() => expect(screen.getByTestId('artisan-documents-empty-card')).toBeTruthy());

    expect(flatStyle(screen.getByTestId('artisan-documents-empty-card'))).toMatchObject({
      backgroundColor: theme.backgroundElement,
      borderColor: theme.border,
    });
    expect(flatStyle(screen.getByText('No documents submitted yet'))).toMatchObject({
      color: theme.text,
    });
    expect(
      flatStyle(
        screen.getByText('Upload identity, license, certificate, or workshop photos to start verification.')
      )
    ).toMatchObject({
      color: theme.textSecondary,
    });
  });

  it.each([
    ['light', lightColors],
    ['dark', darkColors],
  ] as const)('applies %s theme colors to load error card and error text', async (mode, theme) => {
    const { ApiNetworkError } = jest.requireActual('@/services/artisanApi');
    setTheme(theme, mode);
    mockedListDocuments.mockRejectedValueOnce(new ApiNetworkError('network'));
    await render(<ArtisanDocumentsScreen />);
    await waitFor(() => expect(screen.getByTestId('artisan-documents-error-card')).toBeTruthy());

    expect(flatStyle(screen.getByTestId('artisan-documents-error-card'))).toMatchObject({
      backgroundColor: theme.backgroundElement,
      borderColor: theme.border,
    });
    expect(
      flatStyle(
        screen.getByText('Could not reach the ArtisanConnect server. Check your connection and retry.')
      )
    ).toMatchObject({
      color: theme.error,
    });
  });

  it.each([
    ['light', lightColors],
    ['dark', darkColors],
  ] as const)('applies %s theme colors to view-error banner', async (mode, theme) => {
    const { ApiNetworkError } = jest.requireActual('@/services/artisanApi');
    setTheme(theme, mode);
    mockedGetDownload.mockRejectedValueOnce(new ApiNetworkError('network'));
    await render(<ArtisanDocumentsScreen />);
    await waitFor(() => expect(screen.getByText('id.pdf')).toBeTruthy());

    fireEvent.press(screen.getByText('id.pdf'));
    await waitFor(() =>
      expect(screen.getByTestId('artisan-documents-view-error-banner')).toBeTruthy()
    );

    expect(flatStyle(screen.getByTestId('artisan-documents-view-error-banner'))).toMatchObject({
      backgroundColor: theme.backgroundSelected,
      borderColor: theme.error,
    });
    expect(
      flatStyle(screen.getByText('Could not reach the ArtisanConnect server. Try again.'))
    ).toMatchObject({
      color: theme.error,
    });
  });
});