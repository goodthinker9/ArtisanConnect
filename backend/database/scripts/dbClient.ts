import dotenv from 'dotenv';
import path from 'path';
import { Client, Pool } from 'pg';

const envPath = path.resolve(__dirname, '../../.env');
dotenv.config({ path: envPath });

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value || !value.trim()) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value.trim();
}

export function createDirectClient(): Client {
  const directUrl = requireEnv('DIRECT_URL');
  return new Client({
    connectionString: directUrl,
    ssl: { rejectUnauthorized: false },
  });
}

export function createRuntimePool(): Pool {
  const databaseUrl = requireEnv('DATABASE_URL');
  return new Pool({
    connectionString: databaseUrl,
    ssl: { rejectUnauthorized: false },
    max: 5,
  });
}
