import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockListAdminReviews = vi.fn();
const mockUpdateAdminReviewVisibility = vi.fn();

vi.mock('../../components/AdminShell', () => ({
  AdminShell: ({ title, children }: { title: string; children: ReactNode }) => (
    <div>
      <h1>{title}</h1>
      {children}
    </div>
  ),
}));

vi.mock('../../services/reviewsApi', () => ({
  formatAdminReviewError: (err: unknown) =>
    err instanceof Error ? err.message : 'Review error',
  listAdminReviews: (...args: unknown[]) => mockListAdminReviews(...args),
  updateAdminReviewVisibility: (...args: unknown[]) =>
    mockUpdateAdminReviewVisibility(...args),
}));

import { ReviewsPage } from '../ReviewsPage';

const sampleReview = {
  id: 'rev-1',
  product_id: 'prod-1',
  product_name: 'Handwoven Netela',
  customer_name: 'Abebe',
  rating: 5,
  comment: 'Beautiful weave.',
  is_visible: true,
  created_at: '2026-12-01T10:00:00.000Z',
  updated_at: '2026-12-01T10:00:00.000Z',
};

describe('ReviewsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAdminReviews.mockResolvedValue({
      reviews: [sampleReview],
      pagination: { page: 1, limit: 10, total: 1, total_pages: 1 },
    });
    mockUpdateAdminReviewVisibility.mockResolvedValue({
      ...sampleReview,
      is_visible: false,
    });
  });

  it('renders moderation list and hides a review after confirmation', async () => {
    render(
      <MemoryRouter>
        <ReviewsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Handwoven Netela')).toBeInTheDocument();
      expect(screen.getByText('Beautiful weave.')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Hide Review' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Confirm Hide' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Confirm Hide' }));

    await waitFor(() => {
      expect(mockUpdateAdminReviewVisibility).toHaveBeenCalledWith('rev-1', false);
      expect(
        screen.getByText(/has been hidden from the public catalog/i)
      ).toBeInTheDocument();
    });
  });

  it('displays API errors when moderation update fails', async () => {
    mockUpdateAdminReviewVisibility.mockRejectedValueOnce(new Error('Update denied'));

    render(
      <MemoryRouter>
        <ReviewsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Hide Review' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Hide Review' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Hide' }));

    await waitFor(() => {
      expect(screen.getByText('Update denied')).toBeInTheDocument();
    });
  });
});
