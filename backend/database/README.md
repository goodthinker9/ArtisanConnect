# ArtisanConnect Ethiopia — PostgreSQL & Supabase Database Documentation

This directory contains the version-controlled SQL migrations, execution scripts, and verification tests for **ArtisanConnect Ethiopia**'s PostgreSQL database hosted on **Supabase**.

---

## 1. Architecture Overview

- **Database Engine:** PostgreSQL 17 (Supabase)
- **Authentication Integration:** Linked 1:1 with `auth.users` via `public.users(id)` (`ON DELETE CASCADE`) and Supabase Auth JWKS (`SUPABASE_JWKS_URL`). No duplicate password authentication table is created.
- **Connection Strategy:**
  - `DATABASE_URL` (port `6543`, `?pgbouncer=true`): Shared IPv4 transaction-mode pooler for runtime backend API queries.
  - `DIRECT_URL` (port `5432`): Shared session-mode pooler for SQL migrations, DDL, and transactional verification.
- **Currency Precision:** All Ethiopian Birr (`ETB`) amounts use `NUMERIC(12, 2)` with non-negative / positive `CHECK` constraints.
- **Security:** Row-Level Security (RLS) is enabled on all 21 application tables, reinforced by anti-escalation triggers on user roles, artisan verification status, publication eligibility, payment server-verification, and verified-delivery reviews.

---

## 2. Environment Variables (`backend/.env`)

Copy [backend/.env.example](file:///c:/Users/kalid/mobileAppProject/ArtisanConnect/backend/.env.example) to `backend/.env` and provide real credentials locally. **Never commit `backend/.env`** and **never expose `SUPABASE_SECRET_KEY`, `DATABASE_URL`, or `DIRECT_URL` to the React Native mobile app**.

| Variable | Purpose | Access Scope |
| :--- | :--- | :--- |
| `DATABASE_URL` | Transaction-mode pooler (`:6543`, `?pgbouncer=true`) for runtime queries | Backend only |
| `DIRECT_URL` | Session-mode pooler (`:5432`) for SQL migrations | Backend / Migrations only |
| `SUPABASE_URL` | Supabase project base URL | Backend / Public URL |
| `SUPABASE_PUBLISHABLE_KEY` | Publishable client key (`sb_publishable_...`) | Safe for client Auth |
| `SUPABASE_SECRET_KEY` | Privileged server key (`sb_secret_...`) | Backend only (never expose) |
| `SUPABASE_JWKS_URL` | JWT public key verification endpoint (`/auth/v1/.well-known/jwks.json`) | Backend Auth verification |

---

## 3. Migration Files (`backend/database/migrations/`)

| File | Scope |
| :--- | :--- |
| `001_initial_user_and_artisan_schema.sql` | `users`, `auth.users` signup trigger (`handle_new_auth_user`), `artisan_profiles`, `artisan_verification_documents`, `artisan_verification_reviews` (append-only), and resubmission status trigger |
| `002_product_catalog_schema.sql` | `categories` (with 8 Ethiopian craft categories seeded), `products` (approved+active publish guard), `product_images`, `product_options`, `product_option_values`, `product_variants` (auto `Standard` variant + unique `combination_key`), `variant_option_values` |
| `003_cart_schema.sql` | `carts` (1 active cart per customer), `cart_items` (unique variant per cart + stock/availability trigger), and atomic `upsert_cart_item()` RPC |
| `004_order_and_address_schema.sql` | `addresses`, `orders`, `order_items` (immutable snapshots), `order_addresses` (immutable snapshot), and transactional `create_order_from_cart()` |
| `005_payment_and_delivery_schema.sql` | `payments` (Chapa-ready, server-verification constraint, 1 succeeded payment per order), `deliveries`, `delivery_tracking_events` |
| `006_reviews_and_indexes.sql` | `reviews` (1–5 rating, verified-delivered-purchase trigger, 1 review per `order_item_id`) and B-tree indexes |
| `007_security_and_policies.sql` | Role/admin helpers, anti-escalation triggers, RLS enabled and policies configured across all 21 tables |
| `008_storage_buckets_and_policies.sql` | Supabase Storage buckets (`product-images`, `artisan-profiles`, private `artisan-verification-documents`) and `storage.objects` policies |
| `009_fix_orders_rls_recursion.sql` | Non-recursive `SECURITY DEFINER` order/artisan ownership helpers (`customer_owns_order`, `artisan_has_order`) for `orders`, `order_items`, `order_addresses`, `deliveries`, and `delivery_tracking_events` |
| `010_table_grants_and_permissions.sql` | Explicit least-privilege `GRANT`/`REVOKE` table, sequence, and function permissions for `anon`, `authenticated`, and `service_role` |
| `011_fix_trusted_actor_check.sql` | Sets `is_trusted_backend_actor()` to `SECURITY INVOKER` so `current_user` accurately enforces anti-escalation triggers |
| `012_product_rls_approved_artisan.sql` | Product RLS and approved artisan access rules |
| `013_product_moderation_reviews.sql` | Product moderation review records |
| `014_product_moderation_history_fk.sql` | Product moderation history foreign key correction |
| `015_public_catalog_rls.sql` | Public catalog RLS rules |
| `016_fix_cart_trigger_rls.sql` | Cart trigger RLS correction |
| `017_customer_orders_rpc_and_idempotency.sql` | Customer order creation RPC and idempotency |
| `018_chapa_payments_rpc_and_guards.sql` | Chapa payment RPC and verification guards |
| `019_admin_order_payment_delivery_management.sql` | Admin order, payment, and delivery management |
| `020_delivery_assignment_and_append_only_events.sql` | Delivery assignment and append-only tracking events |
| `021_fix_admin_assign_delivery_conflict.sql` | Admin delivery assignment conflict fix |
| `022_fix_delivery_delete_guard.sql` | Delivery delete guard fix |
| `023_artisan_order_item_fulfillment.sql` | Artisan order item fulfillment |
| `024_artisan_order_item_fulfillment_transition.sql` | Artisan fulfillment transition rules |
| `025_notifications_foundation.sql` | In-app notification foundation and RLS |
| `026_secure_notification_creation.sql` | Secure notification creation functions |
| `027_device_push_tokens_and_push_delivery_tracking.sql` | Device push tokens and push delivery tracking |
| `028_global_unique_expo_push_tokens.sql` | Global uniqueness for Expo push tokens |
| `029_transactional_push_delivery_outbox.sql` | Transactional push delivery outbox |
| `030_reliable_push_delivery_state.sql` | Reliable push delivery state, lease, retry, ticket, and receipt fields |
| `031_push_delivery_claim_operations.sql` | Atomic service-role push delivery claim operations |
| `032_push_delivery_completion_operations.sql` | Push delivery completion, failure, deactivation, attempt limits, and expired-lease reap |

---

## 4. Entity-Relationship (ER) Diagram

```mermaid
erDiagram
    AUTH_USERS ||--|| USERS : "1:1 identity"
    USERS ||--o| ARTISAN_PROFILES : "optional artisan profile"
    USERS ||--o{ ADDRESSES : "saved addresses"
    USERS ||--o{ CARTS : "carts (1 active)"
    USERS ||--o{ ORDERS : "places orders"
    USERS ||--o{ PAYMENTS : "initiates payments"
    USERS ||--o{ REVIEWS : "writes reviews"

    ARTISAN_PROFILES ||--o{ ARTISAN_VERIFICATION_DOCUMENTS : "submits docs"
    ARTISAN_PROFILES ||--o{ ARTISAN_VERIFICATION_REVIEWS : "admin decisions"
    ARTISAN_PROFILES ||--o{ PRODUCTS : "creates products"
    ARTISAN_PROFILES ||--o{ ORDER_ITEMS : "fulfills items"

    CATEGORIES ||--o{ PRODUCTS : "categorizes"
    PRODUCTS ||--o{ PRODUCT_IMAGES : "has images"
    PRODUCTS ||--o{ PRODUCT_OPTIONS : "has options"
    PRODUCTS ||--o{ PRODUCT_VARIANTS : "has purchasable variants"

    PRODUCT_OPTIONS ||--o{ PRODUCT_OPTION_VALUES : "defines values"
    PRODUCT_VARIANTS ||--o{ VARIANT_OPTION_VALUES : "selects option values"
    PRODUCT_OPTION_VALUES ||--o{ VARIANT_OPTION_VALUES : "mapped to variants"

    CARTS ||--o{ CART_ITEMS : "contains"
    PRODUCT_VARIANTS ||--o{ CART_ITEMS : "selected variant"

    ORDERS ||--|| ORDER_ADDRESSES : "delivery address snapshot"
    ORDERS ||--o{ ORDER_ITEMS : "contains snapshots"
    ORDERS ||--o{ PAYMENTS : "payment attempts"
    ORDERS ||--o| DELIVERIES : "delivery record"

    PRODUCT_VARIANTS ||--o{ ORDER_ITEMS : "purchased variant"
    ORDER_ITEMS ||--o| REVIEWS : "verified purchase review"
    DELIVERIES ||--o{ DELIVERY_TRACKING_EVENTS : "tracking history"
```

---

## 5. Table Relationships & Key Constraints Summary

### A. User & Artisan Management
- **`users`**: `id` references `auth.users(id)` (`ON DELETE CASCADE`). `role` in `('customer', 'artisan', 'admin')`; `account_status` in `('active', 'suspended', 'deactivated')`. Trigger `trg_protect_user_sensitive_fields` blocks non-admin role/status changes.
- **`artisan_profiles`**: `verification_status` (`not_submitted`, `pending`, `approved`, `rejected`, `suspended`) is strictly separated from `users.account_status`. Self-approval is blocked by `trg_protect_artisan_verification_fields`.
- **`artisan_verification_documents`**: Stores private document bucket metadata and `submission_round`. Inserting docs when `not_submitted` or `rejected` transitions `artisan_profiles.verification_status` to `pending` for re-review.
- **`artisan_verification_reviews`**: Append-only audit log (`trg_prevent_verification_review_mutation` blocks `UPDATE` and `DELETE`).

### B. Product Catalog
- **`products`**: Trigger `trg_enforce_artisan_can_publish` blocks `status = 'published'` unless the artisan's `verification_status = 'approved'` and user `account_status = 'active'`.
- **`product_images`**: Enforces at most one `is_primary = TRUE` per product via partial unique index.
- **`product_variants`**: Enforces `price_etb >= 0` and `stock_quantity >= 0`. Trigger `trg_products_create_default_variant` automatically creates a default `Standard` variant when a product is inserted.
- **`variant_option_values`**: Validates same-product option/value ownership and updates `product_variants.combination_key` so duplicate option combinations on the same product are rejected.

### C. Shopping Cart
- **`carts`**: Partial unique index ensures at most one `'active'` cart per customer.
- **`cart_items`**: `UNIQUE (cart_id, product_variant_id)` prevents duplicate variant lines; `upsert_cart_item()` atomically adds or increments quantity while checking published status and stock.

### D. Orders & Addresses
- **`orders` / `order_items` / `order_addresses`**: `ON DELETE RESTRICT` protects historical orders from cascading deletions. `order_items` stores name, artisan, variation, and ETB price snapshots; `order_addresses` stores a delivery address snapshot.
- **`create_order_from_cart()`**: Locks variants with `FOR UPDATE`, checks stock/eligibility, snapshots items/address, decrements `stock_quantity`, computes `NUMERIC(12, 2)` totals, and marks the cart `'converted'` in one transaction.

### E. Payments, Delivery & Reviews
- **`payments`**: Allows multiple failed/cancelled attempts per order while enforcing at most one `'succeeded'` payment (`idx_payments_one_succeeded_per_order`) and requiring `is_server_verified = TRUE AND verified_at IS NOT NULL` for `'succeeded'`.
- **`deliveries` & `delivery_tracking_events`**: Tracks partner metadata, tracking number, status, and chronological tracking events.
- **`reviews`**: `UNIQUE (order_item_id)` prevents duplicate reviews per purchased item; `trg_enforce_verified_delivered_review` requires ownership (`orders.customer_id = customer_id`), product match, and `orders.order_status = 'delivered'`.

---

## 6. Supabase Storage Configuration

| Bucket ID | Visibility | Size Limit | Allowed MIME Types | Access Policy |
| :--- | :--- | :--- | :--- | :--- |
| `product-images` | Public | 5 MB | `image/jpeg`, `image/png`, `image/webp` | Public read; authenticated artisans write under `{auth.uid()}/` |
| `artisan-profiles` | Public | 5 MB | `image/jpeg`, `image/png`, `image/webp` | Public read; authenticated owners write under `{auth.uid()}/` |
| `artisan-verification-documents` | **Private** | 10 MB | `image/jpeg`, `image/png`, `image/webp`, `application/pdf` | No public access; owner artisan & active admins only under `{auth.uid()}/` |

---

## 7. Running Migrations & Database Verification

From `C:\Users\kalid\mobileAppProject\ArtisanConnect\backend`:

```powershell
# 1. Install backend dependencies
npm install

# 2. Typecheck TypeScript database scripts
npm run typecheck

# 3. Inspect current Supabase database state (read-only)
npm run db:inspect

# 4. Apply pending SQL migrations safely via DIRECT_URL (port 5432)
npm run db:migrate

# 5. Run the automated constraint, RLS, transaction, and Storage test suite
# (executes write tests inside a rolled-back transaction — zero test rows persisted)
npm run db:test
```
