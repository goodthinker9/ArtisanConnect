-- 028_global_unique_expo_push_tokens.sql
-- Additive Phase 5.2 hardening: one Expo push token can belong to only one user.
-- The existing (user_id, expo_push_token) constraint remains in place.

-- =========================================================
-- 1. GLOBAL UNIQUE INDEX
-- =========================================================

CREATE UNIQUE INDEX IF NOT EXISTS uq_device_push_tokens_expo_push_token
  ON public.device_push_tokens (expo_push_token);

-- =========================================================
-- 2. DOCUMENTATION
-- =========================================================

COMMENT ON INDEX public.uq_device_push_tokens_expo_push_token IS
  'Ensures a single Expo push token is owned by at most one user.';

