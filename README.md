# ArtisanConnect Ethiopia

ArtisanConnect Ethiopia is a mobile marketplace that connects Ethiopian artisans directly with customers. Artisans can showcase handmade goods, and buyers can browse products, manage a cart, and sign in to their accounts.

## Architecture

ArtisanConnect is a monorepo with a mobile app, an API backend, and shared project documentation.

```text
ArtisanConnect/
├── mobile/                  # Expo + React Native + TypeScript app
│   ├── src/app/             # Expo Router screens ((auth), (tabs), cart, checkout, product, etc.)
│   ├── src/components/      # Auth, cart, checkout, product, home, and order UI components
│   ├── src/context/         # Auth, cart, and favorites state
│   ├── src/lib/             # API client, Supabase client, and secure session storage
│   ├── src/data/            # Local sample catalog and order data
│   └── .env.example         # Public mobile environment template (no real keys)
├── backend/                 # Node.js + Express + TypeScript API
│   ├── src/modules/         # Auth, users, addresses, and categories endpoints
│   ├── src/middleware/      # JWT/JWKS authentication, validation, and error handling
│   ├── src/tests/           # Live Phase 1 and Phase 2A API tests
│   └── database/            # PostgreSQL migrations, scripts, and database docs
├── docs/                    # Reserved for project documentation
├── README.md                # Project overview and architecture
└── .gitignore               # Root rules for dependencies, env files, builds, and secrets
```

### Mobile application (`mobile/`)
- **Framework:** React Native with Expo (SDK 58)
- **Language:** TypeScript
- **Navigation:** Expo Router with protected route groups
- **Authentication client:** Supabase Auth (`@supabase/supabase-js`)
- **Session storage:** `expo-secure-store` on native devices; browser `localStorage` fallback on web
- **Current backend integration:** Authentication only (`GET /api/v1/auth/me`)
- **Catalog, cart, wishlist, and order screens:** Use local sample data or placeholder UI. They are not connected to backend catalog, cart, orders, or payment APIs.

### Backend API (`backend/`)
- **Runtime and framework:** Node.js, Express 5, TypeScript
- **Database:** Supabase PostgreSQL with row-level security (RLS), triggers, and migrations (`001` to `011`)
- **Media storage:** Supabase Storage buckets configured by migrations. Upload flows are not part of the mobile app yet.
- **Authentication:** Supabase Auth JWTs verified with the project JWKS endpoint; account role and status are read from `public.users`
- **Validation and security:** Zod validation, Helmet, CORS allow-list configuration, and sanitized error responses
- **Implemented API areas:** Health check, `/api/v1/auth/me`, user profile read/update, saved addresses CRUD, public categories, admin category management, artisan profile read/create/update, and artisan verification document upload/list/download

### Planned integrations (not implemented yet)
- Product catalog API and product management flows in mobile
- Orders, checkout submission, deliveries, reviews, and payments APIs
- Chapa payment integration
- Firebase Cloud Messaging (FCM) notifications
- Artisan and administrator mobile tools

## Completed milestones

- **Phase 0 — Repository and environment foundation:** Monorepo layout, Git ignore rules, Expo mobile project, backend TypeScript project, and database tooling.
- **Phase 1 — Database and core backend API:** PostgreSQL schema, RLS policies, storage buckets, and migrations. Implemented backend endpoints for health, authenticated account verification, user profiles, and saved addresses, plus live API tests.
- **Phase 1 — Mobile marketplace UI foundation:** Onboarding, home, explore/search, product details, cart, wishlist, profile, checkout form, and order placeholder screens. Catalog and order content use local sample data where backend APIs are not connected.
- **Phase 2A — Categories API:** Public active-category endpoints and admin-only category management with role checks, pagination, and soft deactivation.
- **Authentication milestone (in final review):** Supabase email/password sign-up and sign-in, email confirmation and resend, persistent sessions, backend account verification on startup, customer role assignment, suspended and unavailable account states, guest access, protected checkout routes, profile account details, and account-scoped cart and favorites reset.

## Getting started

### Mobile app
See [`mobile/README.md`](mobile/README.md) for prerequisites, Expo Go setup, Supabase environment variables, physical Android testing, authentication behavior, and protected routes.

### Backend API and database
See [`backend/README.md`](backend/README.md) for backend environment variables, API endpoints, and API tests. See [`backend/database/README.md`](backend/database/README.md) for the database schema, migrations, RLS policies, and Storage setup.

### Environment and secret rules
- Never commit `mobile/.env`, `backend/.env`, access tokens, passwords, database URLs, or server secret keys.
- Only the Supabase Project URL and publishable key belong in `mobile/.env`. Never put `SUPABASE_SECRET_KEY`, `service_role` keys, `DATABASE_URL`, or `DIRECT_URL` in mobile variables.
- `mobile/.env.example` and `backend/.env.example` contain placeholders only.
