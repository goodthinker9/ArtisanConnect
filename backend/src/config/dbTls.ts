import fs from 'node:fs';
import type { ConnectionOptions } from 'node:tls';

export interface DatabaseTlsSource {
  NODE_ENV?: string;
  DATABASE_CA_CERT?: string;
  DATABASE_CA_CERT_PATH?: string;
  DATABASE_SSL_MODE?: string;
}

const PEM_CERT_REGEX = /-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----/;

function normalizePem(raw: string): string {
  return raw.replace(/\\n/g, '\n').trim();
}

function validatePemCertificate(pem: string, sourceName: string): string {
  const normalized = normalizePem(pem);
  if (!PEM_CERT_REGEX.test(normalized)) {
    throw new Error(
      `${sourceName} is malformed: expected a PEM-encoded X.509 certificate.`
    );
  }
  return normalized;
}

function loadCaCertificate(source: DatabaseTlsSource): string | undefined {
  const inlineCert = source.DATABASE_CA_CERT?.trim();
  const certPath = source.DATABASE_CA_CERT_PATH?.trim();

  if (inlineCert && certPath) {
    throw new Error(
      'Specify either DATABASE_CA_CERT or DATABASE_CA_CERT_PATH, not both.'
    );
  }

  if (inlineCert) {
    return validatePemCertificate(inlineCert, 'DATABASE_CA_CERT');
  }

  if (certPath) {
    if (!fs.existsSync(certPath)) {
      throw new Error(`DATABASE_CA_CERT_PATH file does not exist: ${certPath}`);
    }
    const contents = fs.readFileSync(certPath, 'utf8');
    return validatePemCertificate(contents, 'DATABASE_CA_CERT_PATH');
  }

  return undefined;
}

/**
 * Resolves PostgreSQL TLS options safely.
 *
 * - Production ALWAYS enforces `rejectUnauthorized: true` and refuses
 *   `DATABASE_SSL_MODE=disable`. Supply `DATABASE_CA_CERT` (PEM string) or
 *   `DATABASE_CA_CERT_PATH` when connecting to hosts signed by a custom CA
 *   (for example, Supabase's downloaded CA certificate).
 * - Non-production (development/test) verifies strictly when a CA certificate
 *   is provided, allows `DATABASE_SSL_MODE=disable` for local unencrypted
 *   Postgres, and otherwise falls back to encrypted dev connectivity without
 *   weakening production security.
 */
export function resolveDatabaseSslConfig(
  source: DatabaseTlsSource
): false | ConnectionOptions {
  const isProduction = source.NODE_ENV === 'production';
  const mode = source.DATABASE_SSL_MODE?.trim().toLowerCase();

  if (mode && mode !== 'verify-full' && mode !== 'require' && mode !== 'disable') {
    throw new Error(
      `Invalid DATABASE_SSL_MODE "${source.DATABASE_SSL_MODE}". Expected verify-full, require, or disable.`
    );
  }

  const ca = loadCaCertificate(source);

  if (isProduction) {
    if (mode === 'disable') {
      throw new Error('DATABASE_SSL_MODE=disable is forbidden in production.');
    }
    return ca
      ? { rejectUnauthorized: true, ca }
      : { rejectUnauthorized: true };
  }

  if (mode === 'disable') {
    if (ca) {
      throw new Error(
        'Cannot combine DATABASE_SSL_MODE=disable with a CA certificate.'
      );
    }
    return false;
  }

  if (ca || mode === 'verify-full') {
    return ca
      ? { rejectUnauthorized: true, ca }
      : { rejectUnauthorized: true };
  }

  return { rejectUnauthorized: false };
}
