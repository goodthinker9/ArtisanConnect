-- 027_device_push_tokens_and_push_delivery_tracking.sql
-- Additive Phase 5.2 storage for Expo push device tokens and push-delivery tracking.
-- In-app notifications remain unchanged. Actual Expo network delivery is not implemented here.

-- =========================================================
-- 1. DEVICE PUSH TOKENS
-- =========================================================

CREATE TABLE IF NOT EXISTS public.device_push_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  expo_push_token TEXT NOT NULL
    CHECK (char_length(btrim(expo_push_token)) BETWEEN 1 AND 512),
  platform TEXT NOT NULL
    CHECK (platform IN ('ios', 'android', 'web')),
  device_id TEXT
    CHECK (device_id IS NULL OR char_length(btrim(device_id)) BETWEEN 1 AND 255),
  app_version TEXT
    CHECK (app_version IS NULL OR char_length(btrim(app_version)) BETWEEN 1 AND 64),
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_registered_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  last_success_at TIMESTAMPTZ,
  last_failure_at TIMESTAMPTZ,
  failure_count INTEGER NOT NULL DEFAULT 0
    CHECK (failure_count >= 0),
  disabled_reason TEXT
    CHECK (disabled_reason IS NULL OR char_length(btrim(disabled_reason)) BETWEEN 1 AND 255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT uq_device_push_tokens_user_token
    UNIQUE (user_id, expo_push_token)
);

CREATE INDEX IF NOT EXISTS idx_device_push_tokens_token
  ON public.device_push_tokens (expo_push_token);

CREATE INDEX IF NOT EXISTS idx_device_push_tokens_user_active
  ON public.device_push_tokens (user_id, is_active);

DROP TRIGGER IF EXISTS trg_device_push_tokens_set_updated_at ON public.device_push_tokens;
CREATE TRIGGER trg_device_push_tokens_set_updated_at
  BEFORE UPDATE ON public.device_push_tokens
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- =========================================================
-- 2. PUSH DELIVERY TRACKING (TRANSACTIONAL OUTBOX)
-- =========================================================

CREATE TABLE IF NOT EXISTS public.notification_push_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id UUID NOT NULL REFERENCES public.notifications(id) ON DELETE CASCADE,
  device_push_token_id UUID NOT NULL REFERENCES public.device_push_tokens(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sent', 'failed')),
  attempt_count INTEGER NOT NULL DEFAULT 0
    CHECK (attempt_count >= 0),
  last_attempt_at TIMESTAMPTZ,
  error_message TEXT
    CHECK (error_message IS NULL OR char_length(btrim(error_message)) BETWEEN 1 AND 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT uq_notification_push_deliveries_notification_token
    UNIQUE (notification_id, device_push_token_id)
);

CREATE INDEX IF NOT EXISTS idx_notification_push_deliveries_pending
  ON public.notification_push_deliveries (status, created_at)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_notification_push_deliveries_token
  ON public.notification_push_deliveries (device_push_token_id);

CREATE INDEX IF NOT EXISTS idx_notification_push_deliveries_notification
  ON public.notification_push_deliveries (notification_id);

DROP TRIGGER IF EXISTS trg_notification_push_deliveries_set_updated_at ON public.notification_push_deliveries;
CREATE TRIGGER trg_notification_push_deliveries_set_updated_at
  BEFORE UPDATE ON public.notification_push_deliveries
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- =========================================================
-- 3. ROW-LEVEL SECURITY
-- =========================================================

ALTER TABLE public.device_push_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS device_push_tokens_select_own ON public.device_push_tokens;
CREATE POLICY device_push_tokens_select_own
  ON public.device_push_tokens
  FOR SELECT
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS device_push_tokens_insert_own ON public.device_push_tokens;
CREATE POLICY device_push_tokens_insert_own
  ON public.device_push_tokens
  FOR INSERT
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS device_push_tokens_update_own ON public.device_push_tokens;
CREATE POLICY device_push_tokens_update_own
  ON public.device_push_tokens
  FOR UPDATE
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS device_push_tokens_delete_own ON public.device_push_tokens;
CREATE POLICY device_push_tokens_delete_own
  ON public.device_push_tokens
  FOR DELETE
  USING (user_id = auth.uid());

ALTER TABLE public.notification_push_deliveries ENABLE ROW LEVEL SECURITY;

-- No policies for anon or authenticated users. Only trusted backend roles
-- (postgres / service_role / supabase_admin) can read or modify delivery rows.

-- =========================================================
-- 4. GRANTS (LEAST PRIVILEGE)
-- =========================================================

REVOKE ALL ON TABLE public.device_push_tokens FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.device_push_tokens TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.device_push_tokens TO service_role;

REVOKE ALL ON TABLE public.notification_push_deliveries FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.notification_push_deliveries TO service_role;
