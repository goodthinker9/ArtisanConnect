/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import ArtisanVerificationScreen from '@/app/artisan/verification';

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
  listArtisanDocuments: jest.fn(),
  listArtisanReviews: jest.fn(),
}));

import { useAuth } from '@/context/AuthContext';
import { useThemeColors, useThemeContext } from '@/context/ThemeContext';
import { getArtisanProfile, listArtisanDocuments, listArtisanReviews } from '@/services/artisanApi';
import { router } from 'expo-router';

const mockedUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockedUseThemeContext = useThemeContext as jest.MockedFunction<typeof useThemeContext>;
const mockedUseThemeColors = useThemeColors as jest.MockedFunction<typeof useThemeColors>;
const mockedGetProfile = getArtisanProfile as jest.MockedFunction<typeof getArtisanProfile>;
const mockedListDocs = listArtisanDocuments as jest.MockedFunction<typeof listArtisanDocuments>;
const mockedListReviews = listArtisanReviews as jest.MockedFunction<typeof listArtisanReviews>;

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

const baseProfile = {
  id: 'profile-1',
  user_id: 'user-1',
  business_name: 'Test Shop',
  slug: 'test-shop',
  craft_specialty: 'Weaving',
  bio: null,
  region: 'Region',
  city: 'City',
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

const sampleDoc = {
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
};

const sampleReview = {
  id: 'review-1',
  previous_status: 'pending',
  decision: 'rejected',
  submission_round: 1,
  review_notes: 'Fix the document.',
  rejection_reasons: ['Blurry image'],
  created_at: '2026-01-02T00:00:00.000Z',
};

beforeEach(() => {
  jest.resetAllMocks();
  mockedUseAuth.mockReturnValue({ isAuthenticated: true, accessToken: 'test-token', refreshArtisanProfile: jest.fn().mockResolvedValue(undefined) } as any);
  setTheme(lightColors, 'light');
  mockedGetProfile.mockResolvedValue({ ...baseProfile } as any);
  mockedListDocs.mockResolvedValue({ documents: [sampleDoc], pagination: { page: 1, limit: 20, total: 1, total_pages: 1 } } as any);
  mockedListReviews.mockResolvedValue({ reviews: [sampleReview], pagination: { page: 1, limit: 20, total: 1, total_pages: 1 } } as any);
});

afterEach(() => cleanup());

describe('ArtisanVerificationScreen', () => {
  it('renders in light theme', async () => {
    await render(<ArtisanVerificationScreen />);
    await waitFor(() => expect(screen.getByText('Verification Status')).toBeTruthy());
  });

  it('renders in dark theme', async () => {
    setTheme(darkColors, 'dark');
    await render(<ArtisanVerificationScreen />);
    await waitFor(() => expect(screen.getByText('Verification Status')).toBeTruthy());
  });

  it('redirects when unauthenticated', async () => {
    mockedUseAuth.mockReturnValue({ isAuthenticated: false, accessToken: null, refreshArtisanProfile: jest.fn() } as any);
    await render(<ArtisanVerificationScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'));
  });

  it('shows loading state', async () => {
    mockedGetProfile.mockReturnValue(new Promise(() => {}) as any);
    await render(<ArtisanVerificationScreen />);
    await waitFor(() => expect(screen.getByText('Loading verification status...')).toBeTruthy());
  });

  it('shows error state and retries', async () => {
    const { ApiNetworkError } = jest.requireActual('@/services/artisanApi');
    mockedGetProfile.mockRejectedValueOnce(new ApiNetworkError('network'));
    await render(<ArtisanVerificationScreen />);
    await waitFor(() => expect(screen.getByText(/Could not reach the ArtisanConnect server/)).toBeTruthy());
    mockedGetProfile.mockResolvedValue({ ...baseProfile } as any);
    mockedListDocs.mockResolvedValue({ documents: [], pagination: { page: 1, limit: 20, total: 0, total_pages: 0 } } as any);
    mockedListReviews.mockResolvedValue({ reviews: [], pagination: { page: 1, limit: 20, total: 0, total_pages: 0 } } as any);
    fireEvent.press(screen.getByText('Retry'));
    await waitFor(() => expect(mockedGetProfile).toHaveBeenCalledTimes(2));
  });

  it('shows empty document and review states', async () => {
    mockedListDocs.mockResolvedValue({ documents: [], pagination: { page: 1, limit: 20, total: 0, total_pages: 0 } } as any);
    mockedListReviews.mockResolvedValue({ reviews: [], pagination: { page: 1, limit: 20, total: 0, total_pages: 0 } } as any);
    await render(<ArtisanVerificationScreen />);
    await waitFor(() => {
      expect(screen.getByText('No documents submitted yet.')).toBeTruthy();
      expect(screen.getByText('No review history yet.')).toBeTruthy();
    });
  });

  it('renders pending status', async () => {
    await render(<ArtisanVerificationScreen />);
    await waitFor(() => expect(screen.getByText('Under Review')).toBeTruthy());
  });

  it('renders approved status', async () => {
    mockedGetProfile.mockResolvedValue({ ...baseProfile, verification_status: 'approved', verified_at: '2026-02-01T00:00:00.000Z' } as any);
    await render(<ArtisanVerificationScreen />);
    await waitFor(() => {
      expect(screen.getByText('Approved')).toBeTruthy();
      expect(screen.getByText(/Approved on/)).toBeTruthy();
    });
  });

  it('renders rejected status with feedback', async () => {
    mockedGetProfile.mockResolvedValue({ ...baseProfile, verification_status: 'rejected' } as any);
    mockedListReviews.mockResolvedValue({ reviews: [sampleReview], pagination: { page: 1, limit: 20, total: 1, total_pages: 1 } } as any);
    await render(<ArtisanVerificationScreen />);
    await waitFor(() => expect(screen.getByText('Latest review feedback')).toBeTruthy());
    expect(screen.getAllByText('Fix the document.').length).toBeGreaterThan(0);
    expect(screen.getAllByText('• Blurry image').length).toBeGreaterThan(0);
  });

  it('renders not submitted status', async () => {
    mockedGetProfile.mockResolvedValue({ ...baseProfile, verification_status: 'not_submitted' } as any);
    await render(<ArtisanVerificationScreen />);
    await waitFor(() => expect(screen.getByText('Not Submitted')).toBeTruthy());
  });

  it('renders suspended status', async () => {
    mockedGetProfile.mockResolvedValue({ ...baseProfile, verification_status: 'suspended' } as any);
    await render(<ArtisanVerificationScreen />);
    await waitFor(() => expect(screen.getByText('Suspended')).toBeTruthy());
  });

  it('loads more reviews', async () => {
    mockedListReviews
      .mockResolvedValueOnce({ reviews: [sampleReview], pagination: { page: 1, limit: 20, total: 2, total_pages: 2 } } as any)
      .mockResolvedValueOnce({ reviews: [{ ...sampleReview, id: 'review-2', decision: 'approved' }], pagination: { page: 2, limit: 20, total: 2, total_pages: 2 } } as any);
    await render(<ArtisanVerificationScreen />);
    await waitFor(() => expect(screen.getByText('Load More Reviews')).toBeTruthy());
    fireEvent.press(screen.getByText('Load More Reviews'));
    await waitFor(() => {
      expect(mockedListReviews).toHaveBeenLastCalledWith('test-token', 2, 20);
      expect(screen.getByText('Approved')).toBeTruthy();
    });
  });

  it('shows refresh warning', async () => {
    const refreshArtisanProfile = jest.fn().mockRejectedValue(new Error('refresh failed'));
    mockedUseAuth.mockReturnValue({ isAuthenticated: true, accessToken: 'test-token', refreshArtisanProfile } as any);
    await render(<ArtisanVerificationScreen />);
    await waitFor(() => expect(screen.getByText(/could not be refreshed/i)).toBeTruthy());
  });

  it('navigates to upload and documents', async () => {
    mockedGetProfile.mockResolvedValue({ ...baseProfile, verification_status: 'rejected' } as any);
    await render(<ArtisanVerificationScreen />);
    await waitFor(() => expect(screen.getByText('Upload Corrected Documents')).toBeTruthy());
    fireEvent.press(screen.getByText('Upload Corrected Documents'));
    expect(router.push).toHaveBeenCalledWith('/artisan/document-upload');
    fireEvent.press(screen.getByText('View Submitted Documents'));
    expect(router.push).toHaveBeenCalledWith('/artisan/documents');
  });
});