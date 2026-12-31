/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import { ProductReviewsSection } from '@/components/product/ProductReviewsSection';
import { Colors } from '@/constants/theme';
import { listProductReviews } from '@/services/reviewsApi';

let mockResolvedTheme: 'light' | 'dark' = 'light';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('@/context/ThemeContext', () => ({
  useThemeColors: () => {
    const { Colors: ThemeColors } = require('@/constants/theme');
    return mockResolvedTheme === 'dark' ? ThemeColors.dark : ThemeColors.light;
  },
}));

jest.mock('@/services/reviewsApi', () => ({
  ...jest.requireActual('@/services/reviewsApi'),
  listProductReviews: jest.fn(),
}));

const mockedListReviews = listProductReviews as jest.MockedFunction<typeof listProductReviews>;

const sampleReview = {
  id: 'rev-1',
  rating: 5,
  title: 'Authentic handwoven scarf',
  comment: 'Beautiful quality and fast delivery.',
  reviewer_name: 'Verified Buyer',
  is_verified_purchase: true,
  created_at: '2026-12-20T00:00:00.000Z',
  updated_at: '2026-12-20T00:00:00.000Z',
};

describe('ProductReviewsSection', () => {
  beforeEach(() => {
    mockResolvedTheme = 'light';
    mockedListReviews.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('shows empty state when a product has zero reviews', async () => {
    mockedListReviews.mockResolvedValueOnce({
      reviews: [],
      summary: { average_rating: 0, review_count: 0 },
      pagination: { page: 1, limit: 10, total: 0, total_pages: 0 },
    });

    await render(<ProductReviewsSection productId="prod-1" />);

    await waitFor(() => expect(screen.getByTestId('product-reviews-empty')).toBeTruthy());
    expect(screen.getByText('No Reviews Yet')).toBeTruthy();
    expect(screen.queryByTestId('product-reviews-summary')).toBeNull();
  });

  it('shows error state and retries on press', async () => {
    mockedListReviews
      .mockRejectedValueOnce(new Error('Server down'))
      .mockResolvedValueOnce({
        reviews: [sampleReview],
        summary: { average_rating: 5, review_count: 1 },
        pagination: { page: 1, limit: 10, total: 1, total_pages: 1 },
      });

    await render(<ProductReviewsSection productId="prod-1" />);

    await waitFor(() => expect(screen.getByTestId('product-reviews-error')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Retry loading reviews'));

    await waitFor(() => expect(screen.getByText('Authentic handwoven scarf')).toBeTruthy());
    expect(mockedListReviews).toHaveBeenCalledTimes(2);
  });

  it('renders summary, verified purchase badge, and loads more pages', async () => {
    const secondReview = {
      ...sampleReview,
      id: 'rev-2',
      rating: 4,
      title: 'Lovely gift',
      comment: 'Really nice texture.',
    };
    mockedListReviews
      .mockResolvedValueOnce({
        reviews: [sampleReview],
        summary: { average_rating: 4.5, review_count: 2 },
        pagination: { page: 1, limit: 10, total: 2, total_pages: 2 },
      })
      .mockResolvedValueOnce({
        reviews: [sampleReview, secondReview],
        summary: { average_rating: 4.5, review_count: 2 },
        pagination: { page: 2, limit: 10, total: 2, total_pages: 2 },
      });

    await render(<ProductReviewsSection productId="prod-1" />);

    await waitFor(() => expect(screen.getByTestId('product-reviews-summary')).toBeTruthy());
    expect(screen.getByText('4.5')).toBeTruthy();
    expect(screen.getByText('(2)')).toBeTruthy();
    expect(screen.getByText('Verified Purchase')).toBeTruthy();

    fireEvent.press(screen.getByTestId('product-reviews-load-more'));
    await waitFor(() => expect(screen.getByText('Lovely gift')).toBeTruthy());
    expect(screen.getAllByText('Authentic handwoven scarf')).toHaveLength(1);
  });

  it('applies dark theme colors properly', async () => {
    mockResolvedTheme = 'dark';
    mockedListReviews.mockResolvedValueOnce({
      reviews: [sampleReview],
      summary: { average_rating: 5, review_count: 1 },
      pagination: { page: 1, limit: 10, total: 1, total_pages: 1 },
    });

    await render(<ProductReviewsSection productId="prod-1" />);
    await waitFor(() => expect(screen.getByTestId('product-review-card-rev-1')).toBeTruthy());

    expect(
      StyleSheet.flatten(screen.getByTestId('product-reviews-section').props.style)
    ).toMatchObject({
      backgroundColor: Colors.dark.backgroundElement,
      borderColor: Colors.dark.border,
    });
    expect(StyleSheet.flatten(screen.getByText('Customer Reviews').props.style)).toMatchObject({
      color: Colors.dark.text,
    });
  });
});
