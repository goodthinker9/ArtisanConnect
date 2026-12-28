# ArtisanConnect Ethiopia

ArtisanConnect Ethiopia is a marketplace application for Ethiopian artisans and customers. It includes a mobile app, a Node.js backend API, an admin dashboard, a PostgreSQL database on Supabase, and a dedicated push-notification worker.

## Architecture

```text
ArtisanConnect/
├── mobile/                  # Expo + React Native + TypeScript app
├── backend/                 # Node.js + Express + TypeScript API
├── admin/                   # React + Vite admin dashboard
├── docs/                    # Project documentation
└── backend/database/        # SQL migrations, scripts, and database docs
```

## Implemented areas

- Authentication with Supabase Auth and backend account verification.
- User profiles, addresses, categories, artisan profiles, and verification documents.
- Product catalog, variants, images, cart, orders, payments, deliveries, reviews, and notifications.
- Device push-token registration and transactional push delivery.
- Dedicated push worker with retry, lease, and completion handling.
- Chapa payment verification and webhook handling.
- Admin order, payment, refund, delivery, product, and artisan verification management.

## Current limitations

- Real-device push delivery has not been verified. No development device push token is registered.
- The push worker is disabled by default.
- Some mobile screens still use local sample data. Backend service modules exist for products, cart, orders, payments, addresses, notifications, and push registration.
- The admin bundle build emits a large chunk size warning.
- Several README files were written during earlier phases and are being aligned with the implemented application.

## Testing

Backend:

```bash
cd backend
npm run typecheck
npm run build
npm run db:test
PORT=4000 npm run api:test
PORT=4000 npx tsx src/tests/pushWorkerTest.ts
PORT=4000 npx tsx src/tests/expoPushClientTest.ts
PORT=4000 npx tsx src/tests/pushDeliveryServiceTest.ts
git diff --check
```

Mobile:

```bash
cd mobile
npm test
npx tsc --noEmit
npx expo export --platform web
```

Admin:

```bash
cd admin
npm run typecheck
npm run build
```

Verified results include passing backend database tests, API phase suites, focused push tests, mobile Jest tests, mobile TypeScript validation, mobile web export, admin typecheck, and admin build.

## Deployment notes

- Backend and worker are separate processes.
- Apply database migrations through `032` before starting the backend.
- Set production environment variables before deployment.
- Set the mobile production API URL in `expo.extra.apiUrl`.
- Set the admin production API URL in `VITE_API_BASE_URL`.
- Keep `PUSH_WORKER_ENABLED=false` until push testing and worker supervision are ready.

## Documentation

- Backend setup: `backend/README.md`
- Database setup: `backend/database/README.md`
- Mobile setup: `mobile/README.md`
- Admin setup: `admin/README.md`