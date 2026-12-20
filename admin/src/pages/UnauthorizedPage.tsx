import { Navigate, useNavigate } from 'react-router-dom';

import { TibebStrip } from '../components/TibebStrip';
import { useAuth } from '../context/AuthContext';

export function UnauthorizedPage() {
  const navigate = useNavigate();
  const { phase, isAuthenticatedAdmin, unauthorizedReason, returnToSignIn } = useAuth();

  if (isAuthenticatedAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  if (phase === 'unauthenticated' && !unauthorizedReason) {
    return <Navigate to="/login" replace />;
  }

  const handleReturn = async () => {
    await returnToSignIn();
    navigate('/login', { replace: true });
  };

  return (
    <main className="auth-shell">
      <section className="auth-card auth-card--wide" aria-labelledby="unauth-title">
        <div>
          <p className="brand-overline">Access Denied</p>
          <h1 id="unauth-title" className="auth-title">
            Administrator Access Required
          </h1>
        </div>

        <TibebStrip />

        <div className="banner banner--error" role="alert">
          {unauthorizedReason ??
            'Only active administrator accounts can access the ArtisanConnect Admin Dashboard.'}
        </div>

        <p className="auth-subtitle">
          Any ineligible session has been cleared from this browser. Sign in with an active
          account whose backend role is <code>admin</code>.
        </p>

        <div className="actions-row">
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => void handleReturn()}>
            Return to Sign In
          </button>
        </div>
      </section>
    </main>
  );
}
