import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockUseAuth = vi.fn();
let mockIsEnvConfigured = true;

vi.mock('../../config/env', () => ({
  get isEnvConfigured() {
    return mockIsEnvConfigured;
  },
}));

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

import { ProtectedRoute } from '../ProtectedRoute';

function renderProtected(initialEntry = '/dashboard') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/login" element={<div>Login Page</div>} />
        <Route element={<ProtectedRoute />}>
          <Route path="/dashboard" element={<div>Protected Dashboard</div>} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
}

describe('ProtectedRoute', () => {
  beforeEach(() => {
    mockIsEnvConfigured = true;
    mockUseAuth.mockReset();
  });

  it('shows verifying screen while initializing', () => {
    mockUseAuth.mockReturnValue({
      phase: 'initializing',
      isAuthenticatedAdmin: false,
      verificationError: null,
      retryVerification: vi.fn(),
      signOut: vi.fn(),
    });

    renderProtected();
    expect(screen.getByText('Verifying Session')).toBeInTheDocument();
  });

  it('renders UnauthorizedPage when phase is unauthorized', () => {
    mockUseAuth.mockReturnValue({
      phase: 'unauthorized',
      isAuthenticatedAdmin: false,
      verificationError: null,
      retryVerification: vi.fn(),
      signOut: vi.fn(),
    });

    renderProtected();
    expect(screen.queryByText('Protected Dashboard')).not.toBeInTheDocument();
    expect(screen.queryByText('Login Page')).not.toBeInTheDocument();
  });

  it('shows verification error with retry and sign out actions', () => {
    const retryVerification = vi.fn().mockResolvedValue(undefined);
    const signOut = vi.fn().mockResolvedValue(undefined);
    mockUseAuth.mockReturnValue({
      phase: 'verification_error',
      isAuthenticatedAdmin: false,
      verificationError: 'Backend temporarily unavailable.',
      retryVerification,
      signOut,
    });

    renderProtected();
    expect(screen.getByText('Unable to Verify Admin Access')).toBeInTheDocument();
    expect(screen.getByText('Backend temporarily unavailable.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry Verification' }));
    expect(retryVerification).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Sign Out' }));
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('redirects unauthenticated users to /login', () => {
    mockUseAuth.mockReturnValue({
      phase: 'unauthenticated',
      isAuthenticatedAdmin: false,
      verificationError: null,
      retryVerification: vi.fn(),
      signOut: vi.fn(),
    });

    renderProtected();
    expect(screen.getByText('Login Page')).toBeInTheDocument();
    expect(screen.queryByText('Protected Dashboard')).not.toBeInTheDocument();
  });

  it('renders protected child route for verified admins', () => {
    mockUseAuth.mockReturnValue({
      phase: 'authenticated',
      isAuthenticatedAdmin: true,
      verificationError: null,
      retryVerification: vi.fn(),
      signOut: vi.fn(),
    });

    renderProtected();
    expect(screen.getByText('Protected Dashboard')).toBeInTheDocument();
  });
});
