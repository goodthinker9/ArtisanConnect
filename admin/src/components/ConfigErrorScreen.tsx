import { envConfigErrors, missingEnvVars } from '../config/env';
import { TibebStrip } from './TibebStrip';

export function ConfigErrorScreen() {
  return (
    <main className="auth-shell">
      <section className="auth-card auth-card--wide" aria-labelledby="config-title">
        <div>
          <p className="brand-overline">ArtisanConnect Admin</p>
          <h1 id="config-title" className="auth-title">
            Environment Configuration Required
          </h1>
        </div>

        <TibebStrip />

        <p className="auth-subtitle">
          Copy <code>admin/.env.example</code> to <code>admin/.env</code> and set the
          required Vite environment variables before starting the admin dashboard.
        </p>

        {missingEnvVars.length > 0 ? (
          <div className="banner banner--warning">
            <strong>Missing environment variables:</strong>
            <ul className="code-list" style={{ marginTop: 8 }}>
              {missingEnvVars.map((name) => (
                <li key={name}>
                  <code>{name}</code>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {envConfigErrors.length > 0 ? (
          <div className="banner banner--error">
            <strong>Configuration errors:</strong>
            <ul className="code-list" style={{ marginTop: 8 }}>
              {envConfigErrors.map((msg) => (
                <li key={msg}>{msg}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <p className="auth-subtitle">
          Never expose Supabase secret keys or database credentials in <code>VITE_</code>{' '}
          variables. Restart the Vite dev server after updating <code>admin/.env</code>.
        </p>
      </section>
    </main>
  );
}
