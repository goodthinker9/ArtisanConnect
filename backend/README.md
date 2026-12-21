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
| `CHAPA_PRIVATE_KEY` | Server-only Chapa API v2 private key (never expose to mobile/admin clients) |
| `CHAPA_WEBHOOK_SECRET` | Server-only Chapa webhook HMAC-SHA256 signing secret |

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

## 4. Available Endpoints

All protected `/api/v1/*` routes require a valid Supabase Auth access token (`Authorization: Bearer <access_token>`), verified against `SUPABASE_JWKS_URL` and checked against `public.users` for `account_status = 'active'`.

### Phase 1 — Core, Auth, Users & Addresses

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

### Phase 2A — Categories

| Method | Path | Auth / Role | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/categories` | Public (`anon` RLS) | Lists active categories (`is_active = true`) ordered by `display_order, name` with `page` & `limit` pagination |
| `GET` | `/api/v1/categories/:id` | Public (`anon` RLS) | Retrieves an active category by UUID (`404` if missing or inactive) |
| `GET` | `/api/v1/admin/categories` | Required (`admin`) | Lists both active and inactive categories with optional `is_active`, `page`, and `limit` filters |
| `POST` | `/api/v1/admin/categories` | Required (`admin`) | Creates a new category (`409` on duplicate name or slug) |
| `PATCH` | `/api/v1/admin/categories/:id` | Required (`admin`) | Updates allowed category fields (`403` on protected fields, `409` on duplicate name/slug) |
| `DELETE` | `/api/v1/admin/categories/:id` | Required (`admin`) | Soft-deactivates a category (`is_active = false`), preserving product references |

### Phase 2B Task 1 — Artisan Profile API

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/artisans/me` | Required | Creates the authenticated user's artisan profile (`409` if one already exists) |
| `GET` | `/api/v1/artisans/me` | Required | Retrieves the authenticated user's artisan profile (`404` if none exists) |
| `PATCH` | `/api/v1/artisans/me` | Required | Updates permitted artisan profile fields (`403` for protected fields) |

### Phase 2B Task 2 — Artisan Verification Document API

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/artisans/me/documents` | Required | Uploads one verification document (multipart, max 10 MB, JPEG/PNG/WebP/PDF) |
| `GET` | `/api/v1/artisans/me/documents` | Required | Lists the authenticated artisan's documents (paginated) |
| `GET` | `/api/v1/artisans/me/documents/:id` | Required | Retrieves one document's metadata (`404` if not owned) |
| `GET` | `/api/v1/artisans/me/documents/:id/download` | Required | Returns a 60-second signed URL for a private document |

### Phase 2B Task 3 — Admin Artisan Verification API

Base path: `/api/v1/admin/artisans/verifications` (all endpoints require `admin` role)

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/` | Lists artisan verification profiles (filters: `verification_status`, `search`, `page`, `limit`) |
| `GET` | `/:profileId` | Returns profile, owner summary, documents with 60-second signed URLs, and review history |
| `POST` | `/:profileId/approve` | Approves a pending profile, sets owner role to `artisan`, inserts an `approved` review |
| `POST` | `/:profileId/reject` | Rejects a pending profile and stores `review_notes` and `rejection_reasons` |
| `POST` | `/:profileId/suspend` | Suspends a pending or approved profile and inserts a `suspended` review |
| `POST` | `/:profileId/reopen` | Reopens a rejected or suspended profile to `pending` and inserts a `reopened_pending` review |

Allowed transitions: `pending→approved`, `pending→rejected`, `pending→suspended`, `approved→suspended`, `rejected→pending`, `suspended→pending`. Profile and role changes and audit records are committed in one transaction. Admins cannot review their own artisan profile.

### Phase 2C Task 1 � Artisan Product Management API

Base path: `/api/v1/artisans/me/products` (all endpoints require an approved, active artisan)

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/` | Lists the authenticated artisan's products (paginated) |
| `POST` | `/` | Creates a product in `draft` status |
| `GET` | `/:id` | Retrieves one owned product with its default `Standard` variant |
| `PATCH` | `/:id` | Updates an editable (`draft` or `rejected`) product |
| `POST` | `/:id/submit` | Submits a `draft` or `rejected` product for review (`pending`) |
| `PATCH` | `/:id/archive` | Archives an eligible (`draft`, `rejected`, or `published`) product |

Product lifecycle: `draft -> pending`, `rejected -> pending`, `rejected -> editable`, `draft/rejected/published -> archived`. Artisans cannot publish directly. Pending products are not editable.

Protected fields (rejected with `403`): `id`, `artisan_profile_id`, `status`, `rejection_reason`, `published_at`, `created_at`, `updated_at`.

Validation: active category required; name min 2 chars; description required; price >= 0; origin region min 2 chars. Updating `base_price_etb` also updates the default `Standard` variant price. Stock and availability are preserved.

### Phase 2C Task 2 — Admin Product Moderation API

Base path: `/api/v1/admin/products` (all endpoints require `admin` role)

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/` | Lists products with optional `status`, `artisan_profile_id`, `category_id`, `search`, `page`, and `limit` filters |
| `GET` | `/:id` | Returns full product detail, category, variants, images, artisan owner, and moderation history |
| `POST` | `/:id/approve` | Approves a `pending` product and publishes it (`409` for other statuses) |
| `POST` | `/:id/reject` | Rejects a `pending` product with `rejection_reason` (`409` for other statuses) |

Moderation creates an immutable `product_moderation_reviews` record. Admins cannot moderate their own product. Concurrent moderation requests are serialized with row locking. Approval and rejection run in one transaction.

### Phase 2C Task 3 — Public Product Catalog API

Base path: `/api/v1/products` (public, executes through `anon` RLS via `withAnonymousUser`)

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/` | Public (`anon` RLS) | Lists eligible published products with optional `category_id`, `search`, `min_price`, `max_price`, `sort` (`newest`, `price_asc`, `price_desc`), `page`, and `limit` |
| `GET` | `/:id` | Public (`anon` RLS) | Retrieves full public product detail, category, artisan shop summary, ordered images, options, and variants (`404` if missing or ineligible) |

Only `published` products owned by `approved`, `active` artisans/admins in `is_active = TRUE` categories are visible. Private/internal fields (`storage_path`, `storage_bucket`, `rejection_reason`, moderation history, verification status, user contact info, and `sku`) are never exposed.

### Phase 3 — Customer Orders API

Base path: `/api/v1/orders` (all endpoints require an active `customer` account)

| Method | Path | Description |
| :--- | :--- | :--- |
| `POST` | `/` | Creates an order atomically from the customer's active cart using either `address_id` or inline `delivery_address` (with optional `idempotency_key`), returning full order details (`201 Created`) |
| `GET` | `/` | Lists the authenticated customer's order history (filters: `status`, `search`, `page`, `limit`) |
| `GET` | `/:id` | Retrieves one owned order with item, address, payment, delivery, and tracking snapshots (`404` if missing or not owned) |

Order totals, prices, item images, and delivery snapshots are computed server-side inside `create_customer_order_from_cart()` with RLS enforcement and row-level variant locking. Sensitive internal fields (`payments.raw_verification_payload`, `orders.idempotency_request_hash`, unverified `provider_reference`, internal `deliveries.notes`, and `recorded_by`) are never exposed.

### Phase 3 — Customer Payments & Chapa API v2 Webhook

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/payments/initiate` | Required (`customer`) | Calls `initiate_order_payment()` for an owned pending ETB order, creates a Chapa v2 hosted checkout session (`https://api.chapa.global/v2/payments/hosted`) using authoritative DB minor units, and returns `{ payment_id, order_id, order_reference, tx_ref, amount_etb, amount_minor, currency, payment_status, checkout_url, is_replay, created_at }` |
| `POST` | `/api/v1/payments/:txRef/verify` | Required (`customer`) | Verifies transaction ownership, calls Chapa v2 `GET /payments/:txRef/verify` server-to-server, validates `merchant_reference`, `currency`, and minor-unit `amount`, and calls `record_verified_payment_result()` via `service_role` |
| `POST` | `/api/v1/webhooks/chapa` | HMAC (`x-chapa-signature` / `chapa-signature`) | Buffers exact raw request bytes before `express.json()`, verifies `x-chapa-signature` (`HMAC-SHA256(secret, rawBody)`) and/or `chapa-signature` (`HMAC-SHA256(secret, secret)`) independently via `crypto.timingSafeEqual`, validates payload, performs server-to-server Chapa verify, and updates payment/order state idempotently |

Payment integrity rules:
- Checkout redirects (`return_url`) are **never** treated as proof of payment; confirmation happens only after server-to-server Chapa v2 verification and `record_verified_payment_result()` validation.
- Webhook setup in Chapa Dashboard: point the webhook URL to `POST /api/v1/webhooks/chapa` (using an HTTPS tunnel such as ngrok or Cloudflare Tunnel during local development) and set the matching `CHAPA_WEBHOOK_SECRET` and `CHAPA_PRIVATE_KEY` values in `backend/.env`.
- Run payment API tests (uses mocked Chapa HTTP calls; never charges real accounts): `npx tsx src/tests/phase3CustomerPaymentsApiTest.ts`.

---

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

# Run live Phase 1 & Phase 2A Express API tests (health, JWKS auth, users, addresses, categories)
npm run api:test
```

Postman collection & environment templates are located in `backend/postman/`:
- `backend/postman/ArtisanConnect_Phase1.postman_collection.json`
- `backend/postman/ArtisanConnect_Phase2A_Categories.postman_collection.json`
- `backend/postman/ArtisanConnect_Local.postman_environment.json`
