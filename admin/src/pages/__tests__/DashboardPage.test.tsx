import { render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockListAdminOrders = vi.fn();
const mockListAdminPayments = vi.fn();
const mockListAdminReviews = vi.fn();
const mockGetProductStatusTotal = vi.fn();
const mockGetVerificationStatusTotal = vi.fn();

vi.mock('../../components/AdminShell', () => ({
  AdminShell: ({ title, children }: { title: string; children: ReactNode }) => (
    <div>
      <h1>{title}</h1>
      {children}
    </div>
  ),
}));

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'admin-1', full_name: 'Admin User', email: 'admin@test.local', role: 'admin' },
    signOut: vi.fn(),
  }),
}));

vi.mock('../../services/ordersApi', () => ({
  formatOrderError: (err: unknown) => (err instanceof Error ? err.message : 'Order error'),
  listAdminOrders: (...args: unknown[]) => mockListAdminOrders(...args),
}));

vi.mock('../../services/paymentsApi', () => ({
  formatPaymentError: (err: unknown) => (err instanceof Error ? err.message : 'Payment error'),
  listAdminPayments: (...args: unknown[]) => mockListAdminPayments(...args),
}));

vi.mock('../../services/productsApi', () => ({
  formatProductError: (err: unknown) => (err instanceof Error ? err.message : 'Product error'),
  getProductStatusTotal: (...args: unknown[]) => mockGetProductStatusTotal(...args),
}));

vi.mock('../../services/reviewsApi', () => ({
  formatAdminReviewError: (err: unknown) => (err instanceof Error ? err.message : 'Review error'),
  listAdminReviews: (...args: unknown[]) => mockListAdminReviews(...args),
}));

vi.mock('../../services/verificationsApi', () => ({
  formatVerificationError: (err: unknown) => (err instanceof Error ? err.message : 'Verification error'),
  getVerificationStatusTotal: (...args: unknown[]) => mockGetVerificationStatusTotal(...args),
}));

import { DashboardPage } from '../DashboardPage';

describe('DashboardPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetVerificationStatusTotal.mockResolvedValue(3);
    mockGetProductStatusTotal.mockResolvedValue(8);
    mockListAdminOrders.mockResolvedValue({ orders: [], pagination: { page: 1, limit: 1, total: 5, total_pages: 5 } });
    mockListAdminPayments.mockResolvedValue({ payments: [], pagination: { page: 1, limit: 1, total: 2, total_pages: 2 } });
    mockListAdminReviews.mockResolvedValue({ reviews: [], pagination: { page: 1, limit: 1, total: 4, total_pages: 4 } });
  });

  it('renders loaded counts for operations summary cards', async () => {
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Pending Orders')).toBeInTheDocument();
      expect(screen.getByText('5')).toBeInTheDocument();
      expect(screen.getByText('Refunds Awaiting Review')).toBeInTheDocument();
      expect(screen.getByText('2')).toBeInTheDocument();
      expect(screen.getByText('Hidden Reviews')).toBeInTheDocument();
      expect(screen.getByText('4')).toBeInTheDocument();
    });
  });

  it('isolates an error on one summary card without blocking others', async () => {
    mockListAdminReviews.mockRejectedValueOnce(new Error('Reviews API failed'));

    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('5')).toBeInTheDocument();
      expect(screen.getByText('2')).toBeInTheDocument();
      expect(screen.getByText('Reviews API failed')).toBeInTheDocument();
    });
  });
});
