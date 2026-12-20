import { Link } from 'react-router-dom';

import { TibebStrip } from '../components/TibebStrip';
import { useAuth } from '../context/AuthContext';

export function NotFoundPage() {
  const { isAuthenticatedAdmin } = useAuth();
  const target = isAuthenticatedAdmin ? '/dashboard' : '/login';
  const label = isAuthenticatedAdmin ? 'Go to Dashboard' : 'Go to Sign In';

  return (
    <main className="auth-shell">
      <section className="auth-card" aria-labelledby="not-found-title">
        <div>
          <p className="brand-overline">404 — Page Not Found</p>
          <h1 id="not-found-title" className="auth-title">
            Page Not Found
          </h1>
        </div>

        <TibebStrip />

        <p className="auth-subtitle">
          The requested admin route does not exist in this application.
        </p>

        <div className="actions-row">
          <Link to={target} className="btn btn--primary">
            {label}
          </Link>
        </div>
      </section>
    </main>
  );
}
