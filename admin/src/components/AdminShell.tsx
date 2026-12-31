import React, { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';

import { useAuth } from '../context/AuthContext';
import { TibebStrip } from './TibebStrip';

interface AdminShellProps {
  title: string;
  children: React.ReactNode;
}

export function AdminShell({ title, children }: AdminShellProps) {
  const { user, signOut } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    if (!sidebarOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [sidebarOpen]);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  };

  if (!user) {
    return null;
  }

  return (
    <div className="admin-shell">
      <div
        className={`sidebar-backdrop ${sidebarOpen ? 'sidebar-backdrop--open' : ''}`}
        onClick={() => setSidebarOpen(false)}
        aria-hidden="true"
      />

      <aside
        id="admin-sidebar"
        className={`admin-sidebar ${sidebarOpen ? 'admin-sidebar--open' : ''}`}
        aria-label="Administrator sidebar">
        <div className="sidebar-top">
          <div className="sidebar-brand-row">
            <div className="sidebar-brand">
              <span className="brand-overline">ArtisanConnect</span>
              <span className="font-heading sidebar-brand-title">Admin Console</span>
            </div>
            <button
              type="button"
              className="sidebar-close-btn"
              onClick={() => setSidebarOpen(false)}
              aria-label="Close navigation menu">
              ×
            </button>
          </div>

          <TibebStrip />

          <nav className="sidebar-nav" aria-label="Main navigation">
            <span className="sidebar-section-label">Workspace</span>

            <NavLink
              to="/dashboard"
              end
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `sidebar-link ${isActive ? 'sidebar-link--active' : ''}`
              }>
              <span className="sidebar-link-main">Overview</span>
            </NavLink>

            <span className="sidebar-section-label">Moderation &amp; Catalog</span>

            <NavLink
              to="/verifications"
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `sidebar-link ${isActive ? 'sidebar-link--active' : ''}`
              }>
              <span className="sidebar-link-main">Artisan Verification</span>
            </NavLink>

            <NavLink
              to="/products"
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `sidebar-link ${isActive ? 'sidebar-link--active' : ''}`
              }>
              <span className="sidebar-link-main">Product Moderation</span>
            </NavLink>

            <NavLink
              to="/reviews"
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `sidebar-link ${isActive ? 'sidebar-link--active' : ''}`
              }>
              <span className="sidebar-link-main">Reviews</span>
            </NavLink>

            <NavLink
              to="/categories"
              end
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `sidebar-link ${isActive ? 'sidebar-link--active' : ''}`
              }>
              <span className="sidebar-link-main">Categories</span>
            </NavLink>

            <NavLink
              to="/orders"
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `sidebar-link ${isActive ? 'sidebar-link--active' : ''}`
              }>
              <span className="sidebar-link-main">Orders</span>
            </NavLink>

            <NavLink
              to="/payments"
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `sidebar-link ${isActive ? 'sidebar-link--active' : ''}`
              }>
              <span className="sidebar-link-main">Payments</span>
            </NavLink>

            <span className="sidebar-section-label">Account</span>

            <NavLink
              to="/account"
              end
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `sidebar-link ${isActive ? 'sidebar-link--active' : ''}`
              }>
              <span className="sidebar-link-main">Admin Account</span>
            </NavLink>
          </nav>
        </div>

        <div className="sidebar-footer">
          Phase 7B — Read-Only Orders Management. Protected by backend admin
          authorization.
        </div>
      </aside>

      <div className="admin-workspace">
        <header className="admin-header">
          <div className="admin-header-inner">
            <div className="admin-header-left">
              <button
                type="button"
                className="menu-toggle-btn"
                onClick={() => setSidebarOpen((prev) => !prev)}
                aria-expanded={sidebarOpen}
                aria-controls="admin-sidebar"
                aria-label="Toggle navigation menu">
                ☰
              </button>
              <h1 className="admin-header-title">{title}</h1>
            </div>

            <div className="admin-header-actions">
              <span className="admin-user-chip" title={user.email}>
                {user.full_name}
              </span>
              <span className="pill pill--forest">Role: {user.role}</span>
              <span className="pill pill--gold">Status: {user.account_status}</span>
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                onClick={() => void handleSignOut()}
                disabled={signingOut}>
                {signingOut ? 'Signing Out...' : 'Sign Out'}
              </button>
            </div>
          </div>
        </header>

        <main className="admin-main">{children}</main>
      </div>
    </div>
  );
}
