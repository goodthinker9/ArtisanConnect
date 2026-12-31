import { Pool, PoolClient } from 'pg';

import { resolveDatabaseSslConfig } from './dbTls';
import { env } from './env';

export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  ssl: resolveDatabaseSslConfig(env),
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

pool.on('error', (err) => {
  console.error('Unexpected PostgreSQL pool error:', err.message);
});

export async function checkDbHealth(): Promise<boolean> {
  const result = await pool.query<{ ok: number }>('SELECT 1 AS ok');
  return result.rows[0]?.ok === 1;
}

/**
 * Executes a callback inside a transaction scoped to Supabase's `authenticated`
 * role and the verified user's JWT `sub` claim, ensuring existing PostgreSQL
 * Row-Level Security (RLS) policies are strictly enforced on every API query.
 */
export async function withAuthenticatedUser<T>(
  userId: string,
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE authenticated');
    await client.query(
      `SELECT set_config(
        'request.jwt.claims',
        json_build_object('sub', $1::text, 'role', 'authenticated')::text,
        true
      )`,
      [userId]
    );
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Executes a read-only callback inside a transaction scoped to Supabase's `anon`
 * role so public-facing queries strictly respect PostgreSQL RLS policies.
 */
export async function withAnonymousUser<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE anon');
    await client.query(`SELECT set_config('request.jwt.claims', '{}', true)`);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Executes a narrowly scoped server-side transaction as `service_role`
 * exclusively for trusted backend payment verification and webhook reconciliation.
 */
export async function withServiceRolePaymentTransaction<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE service_role');
    await client.query(
      `SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true)`
    );
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
