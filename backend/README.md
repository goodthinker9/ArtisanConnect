# ArtisanConnect Ethiopia — Backend API & Database

Node.js, Express.js, TypeScript, and PostgreSQL (Supabase) backend for **ArtisanConnect Ethiopia**.

For the PostgreSQL schema, ER diagram, RLS policies, and Storage bucket details, see [database/README.md](file:///c:/Users/kalid/mobileAppProject/ArtisanConnect/backend/database/README.md).

---

## 1. Prerequisites & Installation

From `C:\Users\kalid\mobileAppProject\ArtisanConnect\backend`:

```powershell
npm install
```

---

## 2. Environment Variables

Copy `.env.example` to `.env` inside `backend/` and fill in your local credentials:

```powershell
Copy-Item .env.example .env
```

Required variables (never commit `backend/.env` and never expose secret keys or database URLs to `mobile/`):

| Variable | Description |
| :--- | :--- |
| `NODE_ENV` | `development`, `test`, or `production` |
| `PORT` | Express HTTP port (default `4000`) |
| `CORS_ORIGINS` | Comma-separated allowed browser origins |
| `DATABASE_URL` | Supabase transaction-mode pooler URL (`:6543`, `?pgbouncer=true`) |
| `DIRECT_URL` | Supabase session-mode pooler URL (`:5432`, used by migrations/inspect) |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_PUBLISHABLE_KEY` | Supabase publishable client key |
| `SUPABASE_SECRET_KEY` | Supabase server-only secret key |
| `SUPABASE_JWKS_URL` | Supabase Auth JWKS public key URL |

---

## 3. Running the Express Server

```powershell
# Development (watch mode)
npm run dev

# Production build & start
npm run build
npm start
```

---

## 4. Available Endpoints (Phase 1)

All `/api/v1/*` routes require a valid Supabase Auth access token (`Authorization: Bearer <access_token>`), verified against `SUPABASE_JWKS_URL` and checked against `public.users` for `account_status = 'active'`.

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Public | Returns service health and PostgreSQL connectivity |
| `GET` | `/api/v1/auth/me` | Required | Verifies JWT and returns authoritative user role, status, and artisan profile summary |
| `GET` | `/api/v1/users/me` | Required | Retrieves authenticated user profile |
| `PATCH` | `/api/v1/users/me` | Required | Updates `full_name`, `phone_number`, or `avatar_path` (blocks `role`/`account_status` edits) |
| `GET` | `/api/v1/addresses` | Required | Lists the authenticated user's saved delivery addresses |
| `GET` | `/api/v1/addresses/:id` | Required | Retrieves a single owned delivery address |
| `POST` | `/api/v1/addresses` | Required | Creates a delivery address (atomically updates `is_default`) |
| `PATCH` | `/api/v1/addresses/:id` | Required | Updates an owned delivery address |
| `DELETE` | `/api/v1/addresses/:id` | Required | Deletes an owned delivery address |

---

## 5. Database & API Verification Tests

```powershell
# TypeScript check
npm run typecheck

# Inspect Supabase database tables, grants, and Storage buckets
npm run db:inspect

# Run SQL migrations (idempotent)
npm run db:migrate

# Run PostgreSQL constraint, transaction, Storage, and RLS tests (rolled back)
npm run db:test

# Run live Phase 1 Express API tests (health, JWKS auth, users, addresses, cross-user isolation)
npm run api:test
```

Postman collection & environment templates are located in `backend/postman/`:
- `backend/postman/ArtisanConnect_Phase1.postman_collection.json`
- `backend/postman/ArtisanConnect_Local.postman_environment.json`
