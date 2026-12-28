# ArtisanConnect Admin Web Dashboard

React + TypeScript + Vite admin dashboard for ArtisanConnect Ethiopia.

## Prerequisites

- Node.js 22 or newer.
- npm.

## Environment variables

Copy `.env.example` to `.env`.

Required variables:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`
- `VITE_API_BASE_URL`

Only public Supabase values belong in the admin environment. Never put secret keys in `VITE_` variables.

## Commands

```bash
npm install
npm run dev
npm run typecheck
npm run build
npm run preview
```

## Production build

```bash
npm run typecheck
npm run build
```

The production build output is written to `dist/`.

## Deployment notes

- Set `VITE_API_BASE_URL` to the deployed HTTPS backend URL before building.
- The admin app requires an active admin account.
- Keep Supabase secret keys and database URLs server-side only.