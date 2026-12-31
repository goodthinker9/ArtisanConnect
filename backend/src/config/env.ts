import dotenv from 'dotenv';
import path from 'path';
import { z } from 'zod';

const envPath = path.resolve(__dirname, '../../.env');
dotenv.config({ path: envPath });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ORIGINS: z.string().optional(),
  DATABASE_URL: z
    .string()
    .min(1, 'DATABASE_URL is required')
    .refine(
      (val) => val.startsWith('postgres://') || val.startsWith('postgresql://'),
      'DATABASE_URL must be a valid PostgreSQL connection string'
    ),
  DIRECT_URL: z.string().optional(),
  SUPABASE_URL: z.string().url('SUPABASE_URL must be a valid URL'),
  SUPABASE_PUBLISHABLE_KEY: z.string().min(1, 'SUPABASE_PUBLISHABLE_KEY is required'),
  SUPABASE_SECRET_KEY: z.string().min(1, 'SUPABASE_SECRET_KEY is required'),
  SUPABASE_JWKS_URL: z.string().url('SUPABASE_JWKS_URL must be a valid URL'),
  CHAPA_PRIVATE_KEY: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().trim().min(1, 'CHAPA_PRIVATE_KEY cannot be blank').optional()
  ),
  CHAPA_WEBHOOK_SECRET: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().trim().min(1, 'CHAPA_WEBHOOK_SECRET cannot be blank').optional()
  ),
  EXPO_ACCESS_TOKEN: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().trim().min(1, 'EXPO_ACCESS_TOKEN cannot be blank').optional()
  ),
  PUSH_WORKER_ENABLED: z.preprocess(
    (val) => {
      if (val === undefined) return false;
      if (typeof val === 'boolean') return val;
      if (typeof val === 'string') return val.trim().toLowerCase() === 'true';
      return val;
    },
    z.boolean().default(false)
  ),
  PUSH_WORKER_POLL_INTERVAL_MS: z.coerce
    .number()
    .int()
    .min(1)
    .max(300000)
    .default(5000),
  PUSH_WORKER_BATCH_SIZE: z.coerce
    .number()
    .int()
    .min(1)
    .max(100)
    .default(50),
  PUSH_WORKER_LEASE_SECONDS: z.coerce
    .number()
    .int()
    .min(1)
    .max(3600)
    .default(300),
  DATABASE_CA_CERT: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().min(1).optional()
  ),
  DATABASE_CA_CERT_PATH: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().trim().min(1).optional()
  ),
  DATABASE_SSL_MODE: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.enum(['verify-full', 'require', 'disable']).optional()
  ),
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  RATE_LIMIT_ENABLED: z.preprocess(
    (val) => {
      if (val === undefined) return true;
      if (typeof val === 'boolean') return val;
      if (typeof val === 'string') return val.trim().toLowerCase() !== 'false';
      return val;
    },
    z.boolean().default(true)
  ),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(3_600_000).default(60_000),
  RATE_LIMIT_GENERAL_MAX: z.coerce.number().int().min(1).max(10_000).default(120),
  RATE_LIMIT_AUTH_MAX: z.coerce.number().int().min(1).max(1000).default(20),
  RATE_LIMIT_MUTATION_MAX: z.coerce.number().int().min(1).max(1000).default(40),
  RATE_LIMIT_WEBHOOK_MAX: z.coerce.number().int().min(1).max(5000).default(120),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues
    .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
    .join('; ');
  throw new Error(`Invalid backend environment configuration: ${issues}`);
}

const rawOrigins = parsed.data.CORS_ORIGINS?.trim();
const allowedOrigins = rawOrigins
  ? rawOrigins
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean)
  : [];

export const env = {
  ...parsed.data,
  SUPABASE_URL: parsed.data.SUPABASE_URL.replace(/\/+$/, ''),
  allowedOrigins,
} as const;