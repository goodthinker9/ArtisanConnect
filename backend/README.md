# ArtisanConnect Ethiopia — Backend API & Database

Node.js, Express.js, TypeScript, and PostgreSQL (Supabase) backend for ArtisanConnect Ethiopia.

For the PostgreSQL schema, migrations, RLS policies, and Storage setup, see [database/README.md](database/README.md).

## 1. Prerequisites

- Node.js 22 or newer is recommended.
- npm.
- A Supabase project with the required database migrations applied.

From `ArtisanConnect/backend`:

```bash
npm install
```

## 2. Environment variables

Copy `.env.example` to `.env` and fill in local or production values. Never commit `.env`.

Required variables:

| Variable | Description |
| :--- | :--- |
| `NODE_ENV` | `development`, `test`, or `production` |
| `PORT` | Express HTTP port. Default `4000` |
| `CORS_ORIGINS` | Comma-separated allowed browser origins |
| `DATABASE_URL` | Supabase transaction-mode pooler URL |
| `DIRECT_URL` | Supabase session-mode pooler URL for migrations and inspection |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key |
| `SUPABASE_SECRET_KEY` | Server-only Supabase secret key |
| `SUPABASE_JWKS_URL` | Supabase Auth JWKS URL |
| `CHAPA_PRIVATE_KEY` | Server-only Chapa API v2 private key |
| `CHAPA_WEBHOOK_SECRET` | Server-only Chapa webhook signing secret |

Optional variables:

| Variable | Description |
| :--- | :--- |
| `EXPO_ACCESS_TOKEN` | Server-only Expo push access token |
| `PUSH_WORKER_ENABLED` | Enables the dedicated push worker. Default `false` |
| `PUSH_WORKER_POLL_INTERVAL_MS` | Worker poll interval. Default `5000` |
| `PUSH_WORKER_BATCH_SIZE` | Worker claim batch size. Default `50` |
| `PUSH_WORKER_LEASE_SECONDS` | Worker lease duration. Default `300` |

## 3. Running the backend

Development:

```bash
npm run dev
```

Production build and start:

```bash
npm run build
npm start
```

Health check:

```bash
GET /health
```

## 4. Push worker

The push worker is a separate process. It is disabled by default.

Development:

```bash
npm run worker:dev
```

Production:

```bash
npm run build
npm run worker
```

The worker uses recursive polling, an in-process overlap guard, graceful shutdown, and a 10-second force-shutdown timeout. It processes pending, retry-due, and expired push deliveries.

## 5. Database commands

From `ArtisanConnect/backend`:

```bash
npm run db:inspect
npm run db:migrate
npm run db:test
npm run db:test:fulfillment
npm run db:test:artisan-fulfillment
```

Migrations currently run through `032`.

## 6. Test commands

```bash
npm run typecheck
npm run build
npm run db:test
PORT=4000 npm run api:test
PORT=4000 npx tsx src/tests/pushWorkerTest.ts
PORT=4000 npx tsx src/tests/expoPushClientTest.ts
PORT=4000 npx tsx src/tests/pushDeliveryServiceTest.ts
git diff --check
```

The full API suite is long. Use a longer timeout in CI.

## 7. API areas

Implemented backend API areas include:

- Health check
- Authentication and account verification
- Users and addresses
- Categories
- Artisan profiles and verification documents
- Products, variants, and images
- Cart
- Orders
- Payments and Chapa webhooks
- Artisan fulfillment
- Admin orders, payments, refunds, deliveries, products, and artisan verifications
- Notifications
- Device push tokens

## 8. Security notes

- Never commit `.env`.
- Never expose `SUPABASE_SECRET_KEY`, database URLs, Chapa keys, or `EXPO_ACCESS_TOKEN` to mobile or admin clients.
- Only the Supabase project URL and publishable key belong in client applications.
- Production CORS origins must be restricted.