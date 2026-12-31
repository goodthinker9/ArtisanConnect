import assert from 'assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { resolveDatabaseSslConfig } from '../config/dbTls';

const FAKE_VALID_PEM =
  '-----BEGIN CERTIFICATE-----\nMIIBFAKECERTDATA==\n-----END CERTIFICATE-----';

async function main(): Promise<void> {
  // Production defaults to strict certificate verification.
  {
    const cfg = resolveDatabaseSslConfig({ NODE_ENV: 'production' });
    assert.deepStrictEqual(cfg, { rejectUnauthorized: true });
  }

  // Production accepts inline PEM (including escaped newlines).
  {
    const escaped = FAKE_VALID_PEM.replace(/\n/g, '\\n');
    const cfg = resolveDatabaseSslConfig({
      NODE_ENV: 'production',
      DATABASE_CA_CERT: escaped,
    });
    assert.deepStrictEqual(cfg, {
      rejectUnauthorized: true,
      ca: FAKE_VALID_PEM,
    });
  }

  // Production accepts a readable CA certificate file path.
  {
    const tmpFile = path.join(os.tmpdir(), `artisanconnect-ca-test-${process.pid}.pem`);
    fs.writeFileSync(tmpFile, FAKE_VALID_PEM, 'utf8');
    try {
      const cfg = resolveDatabaseSslConfig({
        NODE_ENV: 'production',
        DATABASE_CA_CERT_PATH: tmpFile,
      });
      assert.deepStrictEqual(cfg, {
        rejectUnauthorized: true,
        ca: FAKE_VALID_PEM,
      });
    } finally {
      fs.unlinkSync(tmpFile);
    }
  }

  // Production refuses disabling SSL.
  {
    assert.throws(
      () =>
        resolveDatabaseSslConfig({
          NODE_ENV: 'production',
          DATABASE_SSL_MODE: 'disable',
        }),
      /forbidden in production/
    );
  }

  // Rejects malformed PEM certificate.
  {
    assert.throws(
      () =>
        resolveDatabaseSslConfig({
          NODE_ENV: 'production',
          DATABASE_CA_CERT: 'not-a-valid-certificate',
        }),
      /malformed/
    );
  }

  // Rejects missing certificate file path.
  {
    assert.throws(
      () =>
        resolveDatabaseSslConfig({
          NODE_ENV: 'production',
          DATABASE_CA_CERT_PATH: path.join(os.tmpdir(), 'definitely-missing-ca-file.pem'),
        }),
      /does not exist/
    );
  }

  // Rejects providing both inline cert and file path.
  {
    assert.throws(
      () =>
        resolveDatabaseSslConfig({
          NODE_ENV: 'production',
          DATABASE_CA_CERT: FAKE_VALID_PEM,
          DATABASE_CA_CERT_PATH: '/some/path.pem',
        }),
      /not both/
    );
  }

  // Rejects invalid SSL mode value.
  {
    assert.throws(
      () =>
        resolveDatabaseSslConfig({
          NODE_ENV: 'development',
          DATABASE_SSL_MODE: 'insecure',
        }),
      /Invalid DATABASE_SSL_MODE/
    );
  }

  // Non-production allows explicit disable for local unencrypted Postgres.
  {
    const cfg = resolveDatabaseSslConfig({
      NODE_ENV: 'development',
      DATABASE_SSL_MODE: 'disable',
    });
    assert.strictEqual(cfg, false);
  }

  // Non-production preserves local dev usability when no CA cert is configured.
  {
    const cfg = resolveDatabaseSslConfig({ NODE_ENV: 'development' });
    assert.deepStrictEqual(cfg, { rejectUnauthorized: false });
  }

  // Non-production enforces strict verification when a CA cert is provided.
  {
    const cfg = resolveDatabaseSslConfig({
      NODE_ENV: 'development',
      DATABASE_CA_CERT: FAKE_VALID_PEM,
    });
    assert.deepStrictEqual(cfg, {
      rejectUnauthorized: true,
      ca: FAKE_VALID_PEM,
    });
  }

  console.log('All database TLS tests passed cleanly.');
}

main().catch((err) => {
  console.error('Database TLS test suite failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
