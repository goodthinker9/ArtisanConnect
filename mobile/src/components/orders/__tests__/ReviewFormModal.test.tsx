/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import { ReviewFormModal } from '@/components/orders/ReviewFormModal';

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
    return ThemeColors.light;
  },
}));

describe('ReviewFormModal', () => {
  afterEach(() => {
    cleanup();
  });

  it('validates missing rating and submits selected star rating with trimmed values', async () => {
    const onSubmit = jest.fn().mockResolvedValue(null);
    const onClose = jest.fn();

    await render(
      <ReviewFormModal
        visible
        productName="Woven Basket"
        editingReview={null}
        onClose={onClose}
        onSubmit={onSubmit}
      />
    );

    await act(async () => {
      fireEvent.press(screen.getByTestId('review-submit-button'));
    });
    expect(screen.getByTestId('review-validation-error')).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.press(screen.getByTestId('review-star-4'));
      fireEvent.changeText(screen.getByTestId('review-title-input'), '  Lovely  ');
      fireEvent.changeText(screen.getByTestId('review-comment-input'), '  Great finish!  ');
    });

    await act(async () => {
      fireEvent.press(screen.getByTestId('review-submit-button'));
    });

    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({
        rating: 4,
        title: 'Lovely',
        comment: 'Great finish!',
      })
    );
  });

  it('shows backend submit error and allows cancelling', async () => {
    const onSubmit = jest
      .fn()
      .mockResolvedValue('You have already submitted a review for this item.');
    const onClose = jest.fn();

    await render(
      <ReviewFormModal
        visible
        productName="Clay Pot"
        editingReview={{
          id: 'rev-1',
          order_item_id: 'oi-1',
          product_id: 'prod-1',
          rating: 5,
          title: 'Old title',
          comment: 'Old comment',
          is_visible: true,
          created_at: '2026-12-20T00:00:00.000Z',
          updated_at: '2026-12-20T00:00:00.000Z',
        }}
        onClose={onClose}
        onSubmit={onSubmit}
      />
    );

    expect(screen.getByText('Edit Review')).toBeTruthy();
    expect(screen.getByTestId('review-title-input').props.value).toBe('Old title');

    await act(async () => {
      fireEvent.press(screen.getByTestId('review-submit-button'));
    });

    await waitFor(() =>
      expect(screen.getByText('You have already submitted a review for this item.')).toBeTruthy()
    );

    fireEvent.press(screen.getByLabelText('Cancel review'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
