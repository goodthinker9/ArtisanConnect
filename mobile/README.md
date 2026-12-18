# ArtisanConnect Mobile

Expo + React Native + TypeScript mobile app for ArtisanConnect Ethiopia. The app uses Expo Router for navigation and Supabase Auth for email/password authentication. The backend API verifies the signed-in account and provides the authoritative role and account status.

## Prerequisites

- Node.js 22 or newer and npm. Some installed Supabase packages require Node.js 22+.
- A Supabase project with Email authentication enabled.
- The ArtisanConnect backend running for verified sign-in. See [`../backend/README.md`](../backend/README.md).
- Expo Go on an Android or iOS phone, or an emulator/simulator, or a web browser.
- For physical-phone development, the phone and the laptop must be on the same local network.

## Environment setup

1. Install dependencies:

   ```bash
   cd mobile
   npm install
   ```

2. Create a local environment file from the example:

   ```bash
   cp .env.example .env
   ```

   On Windows PowerShell, use `Copy-Item .env.example .env`.

3. Fill in the required public values in `mobile/.env`:

   ```dotenv
   EXPO_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
   EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
   ```

   Use the Supabase **Project URL** and **publishable key** from the Supabase project settings. A legacy `anon` key also works as the publishable key.

4. For physical Android development against the local backend, add:

   ```dotenv
   EXPO_PUBLIC_API_URL=http://YOUR_LAPTOP_LAN_IP:4000
   ```

   Replace `YOUR_LAPTOP_LAN_IP` with the laptop's current LAN IPv4 address. Do not use `localhost` for a phone, because `localhost` points to the phone itself.

### Security rules

- `mobile/.env` is gitignored and must never be committed.
- `mobile/.env.example` is a tracked placeholder template. It contains no real credentials.
- Only the Supabase Project URL and publishable key belong in `mobile/.env`.
- Never put `SUPABASE_SECRET_KEY`, a `service_role` key, `DATABASE_URL`, `DIRECT_URL`, or any private server key in `mobile/.env` or any `EXPO_PUBLIC_*` variable. Values with an `EXPO_PUBLIC_` prefix are included in the app bundle.
- Restart Expo with a clear cache after changing `.env` values:

  ```bash
  npx expo start --clear
  ```

## Run with Expo Go

Start the backend first on port `4000` (see the backend README). Then start Expo:

```bash
npm install
npx expo start --clear
```

Scan the QR code with Expo Go. For LAN mode explicitly, use:

```bash
npx expo start --clear --lan
```

Other available scripts:

```bash
npm run android   # Open on an Android emulator/device
npm run web       # Run in a web browser
```

### Physical Android backend URL

`EXPO_PUBLIC_API_URL` is used only in development native builds (`__DEV__` and not web). It is ignored on web and in production builds.

- The backend must be reachable from the phone on port `4000`. Check `http://YOUR_LAPTOP_LAN_IP:4000/health` from the phone browser; it should return status `ok` and database `connected`.
- Allow port `4000` through the laptop firewall if needed.
- If the laptop's LAN IP changes, update `EXPO_PUBLIC_API_URL`, restart Expo with `--clear`, and fully reload the project in Expo Go. A running app keeps the old bundle URL until it reloads.
- Without `EXPO_PUBLIC_API_URL`, the app uses the Expo development server host as the backend address.

### API URL resolution

The app resolves the backend URL in this order:

1. `expo.extra.apiUrl` in `mobile/app.json`, when set.
2. Web browser: `http://<current-browser-hostname>:4000`.
3. Development native app: `EXPO_PUBLIC_API_URL` from `mobile/.env`, when set.
4. Expo development server host (`hostUri`) with port `4000`.
5. Fallback: `http://localhost:4000`.

### Standalone and production builds

`EXPO_PUBLIC_API_URL` is for local development only. For a standalone or production build, set `expo.extra.apiUrl` in `mobile/app.json` to the deployed HTTPS backend URL, for example:

```json
"extra": {
  "apiUrl": "https://api.example.com"
}
```

`extra.apiUrl` is empty in this repository now. A standalone build will not use the local phone `.env` override, so configure `extra.apiUrl` before building for release. Production builds should not use a laptop LAN IP or HTTP localhost.

## Authentication flow

Authentication uses Supabase Auth in the app and the ArtisanConnect backend for account verification.

1. **Onboarding:** First launch shows onboarding. Completion is stored in secure storage on native devices, or `localStorage` on web.
2. **Sign up:** The user enters full name, email, password, and password confirmation. Passwords must be at least 6 characters. The app calls Supabase `signUp` with the full name in user metadata.
3. **Email confirmation:** If Supabase requires email confirmation, no session is returned. The app shows **Check Your Email** with a resend action. The user opens the confirmation link from the email, then returns to the app and signs in. If email confirmation is disabled in Supabase and a session is returned, the app verifies the account immediately. Email delivery is configured in the Supabase dashboard.
4. **Sign in:** The app signs in with Supabase email/password. After Supabase returns a session, the app calls `GET /api/v1/auth/me` with the access token.
5. **Backend verification:** The backend verifies the JWT against the Supabase JWKS endpoint, loads the user from `public.users`, and returns the authoritative role, account status, and optional artisan profile summary.
6. **Session restore:** On app launch, the app restores the stored Supabase session and verifies it with the backend before opening protected screens. The splash screen stays visible while this check runs.
7. **Token and error handling:**
   - Expired or invalid backend token: the app refreshes the session once and retries verification.
   - Missing user profile: the local session is cleared.
   - Inactive account: the app shows the **Account Suspended** screen with retry and sign-out actions.
   - Network or temporary server failure: the stored session is kept and the app shows **We Could Not Verify Your Account** with **Try Again** and **Sign Out**.
   - Active account: the app opens the signed-in experience.
8. **Sign out:** Sign-out clears the Supabase session and local user state. The app tries remote sign-out and falls back to local sign-out if needed.

Native session storage uses `expo-secure-store` with chunking for larger session values. On web, the app uses `localStorage`, which is not encrypted; production web use needs HTTPS, a strict Content Security Policy, and short session lifetimes.

The mobile app currently calls only `GET /api/v1/auth/me` on the backend. Password reset, social sign-in, account deletion, and profile editing screens are not implemented in mobile yet.

## Roles and permissions

- Roles are `customer`, `artisan`, and `admin`. Account statuses are `active`, `suspended`, and `deactivated`.
- New sign-ups are always created as **customer** accounts. The backend database ignores role data sent in sign-up metadata.
- Artisan and administrator roles are assigned by the marketplace team through backend-controlled operations. The mobile app does not assign or change roles.
- The app displays the role, account status, and artisan profile data returned by `GET /api/v1/auth/me`.
- Backend `PATCH /api/v1/users/me` blocks changes to `role` and `account_status`. Permissions are enforced by the backend and database, not by the mobile UI.
- Suspended or deactivated accounts cannot use protected account features and are shown the suspended screen.
- Artisan and administrator mobile management tools are not implemented yet.

## Guest access and protected routes

### Guest access

Guests do not need an account to browse the app after onboarding:

- Onboarding, Home, Explore, Product Details, Cart, and Wishlist are available to guests.
- Profile and Orders show a guest panel with **Sign In** and **Create Account** actions.
- Home, product, wishlist, cart, and order screens use local sample data or placeholder content. Backend catalog, cart, orders, and payment APIs are not connected yet.

### Protected routes

These routes require a verified, active signed-in account:

- `checkout`
- `payment`
- `order/[id]`

When a guest opens a protected route, Expo Router redirects to the auth stack with a safe checkout return target. After sign-in and backend verification, the user returns to checkout. Only the internal `/checkout` return target is accepted.

### Account states and data reset

- **Onboarding:** Shown only until onboarding is completed on the device.
- **Authenticated:** Full tab navigation, account profile, and checkout routes are available.
- **Suspended:** Shows `account-suspended`; checkout and main routes are blocked.
- **Identity unavailable:** Shows the full-screen identity verification error screen while keeping the saved session.
- **Sign-out or account switch:** Cart and favorites are cleared. A guest's cart and favorites are kept on their first sign-in.

## Current limitations

- Orders are not connected to a backend API. The Orders screen shows **Order History Coming Soon**, and Order Details is a placeholder.
- Payment is a placeholder UI. Chapa is not integrated.
- Product lists, product details, search, and wishlist use local sample data in `src/data/homeData.ts`.
- Backend product, order, payment, delivery, review, and notification endpoints are not implemented yet.
- The Categories API exists in the backend, but the mobile app does not consume it yet.

## Checks

Run TypeScript checks before submitting changes:

```bash
npx tsc --noEmit
```

ESLint and automated mobile tests are not configured in this milestone.

## Troubleshooting sign-in verification

If a physical phone shows **We Could Not Verify Your Account**:

1. Confirm the backend is running on port `4000`.
2. Open `http://YOUR_LAPTOP_LAN_IP:4000/health` in the phone browser.
3. Confirm `EXPO_PUBLIC_API_URL` in `mobile/.env` uses the laptop's current LAN IP.
4. Restart Expo with `npx expo start --clear --lan`.
5. Fully close and reopen the project in Expo Go, then tap **Try Again**.
