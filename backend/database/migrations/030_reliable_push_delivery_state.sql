-- 030_reliable_push_delivery_state.sql
-- Phase 5.5.2A: database foundation for reliable, recoverable push delivery.

-- =========================================================
-- 1. DELIVERY STATUS
-- =========================================================

ALTER TABLE public.notification_push_deliveries
  DROP CONSTRAINT IF EXISTS notification_push_deliveries_status_check;

ALTER TABLE public.notification_push_deliveries
  ADD CONSTRAINT notification_push_deliveries_status_check
  CHECK (status IN ('pending', 'processing', 'sent', 'failed'));

-- =========================================================
-- 2. LEASE, TICKET, RECEIPT, AND RETRY COLUMNS
-- =========================================================

ALTER TABLE public.notification_push_deliveries
  ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ;

ALTER TABLE public.notification_push_deliveries
  ADD COLUMN IF NOT EXISTS claim_expires_at TIMESTAMPTZ;

ALTER TABLE public.notification_push_deliveries
  ADD COLUMN IF NOT EXISTS worker_id TEXT
    CHECK (worker_id IS NULL OR char_length(btrim(worker_id)) BETWEEN 1 AND 128);

ALTER TABLE public.notification_push_deliveries
  ADD COLUMN IF NOT EXISTS expo_push_ticket_id TEXT
    CHECK (expo_push_ticket_id IS NULL OR char_length(btrim(expo_push_ticket_id)) BETWEEN 1 AND 255);

ALTER TABLE public.notification_push_deliveries
  ADD COLUMN IF NOT EXISTS receipt_checked_at TIMESTAMPTZ;

ALTER TABLE public.notification_push_deliveries
  ADD COLUMN IF NOT EXISTS receipt_status TEXT
    DEFAULT 'pending'
    CHECK (receipt_status IS NULL OR receipt_status IN ('pending', 'ok', 'error', 'expired'));

ALTER TABLE public.notification_push_deliveries
  ADD COLUMN IF NOT EXISTS next_retry_at TIMESTAMPTZ;

ALTER TABLE public.notification_push_deliveries
  ADD COLUMN IF NOT EXISTS last_error_code TEXT
    CHECK (last_error_code IS NULL OR char_length(btrim(last_error_code)) BETWEEN 1 AND 128);

ALTER TABLE public.notification_push_deliveries
  ADD COLUMN IF NOT EXISTS last_http_status INTEGER
    CHECK (last_http_status IS NULL OR (last_http_status BETWEEN 100 AND 599));

-- A claimed row must carry its worker and lease. An unclaimed row must not
-- retain stale claim data.
ALTER TABLE public.notification_push_deliveries
  ADD CONSTRAINT notification_push_deliveries_processing_lease_check
  CHECK (
    (
      status = 'processing'
      AND worker_id IS NOT NULL
      AND claimed_at IS NOT NULL
      AND claim_expires_at IS NOT NULL
      AND claim_expires_at > claimed_at
    )
    OR
    (
      status <> 'processing'
      AND worker_id IS NULL
      AND claimed_at IS NULL
      AND claim_expires_at IS NULL
    )
  );

-- =========================================================
-- 3. INDEXES FOR CLAIMING AND RECOVERY
-- =========================================================

CREATE INDEX IF NOT EXISTS idx_notification_push_deliveries_claimable
  ON public.notification_push_deliveries (status, next_retry_at, claim_expires_at, created_at)
  WHERE status IN ('pending', 'failed', 'processing');

CREATE INDEX IF NOT EXISTS idx_notification_push_deliveries_expired_lease
  ON public.notification_push_deliveries (claim_expires_at)
  WHERE status = 'processing';

CREATE INDEX IF NOT EXISTS idx_notification_push_deliveries_ticket
  ON public.notification_push_deliveries (expo_push_ticket_id)
  WHERE expo_push_ticket_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_notification_push_deliveries_receipt_pending
  ON public.notification_push_deliveries (receipt_checked_at, created_at)
  WHERE status = 'sent'
    AND expo_push_ticket_id IS NOT NULL
    AND receipt_checked_at IS NULL;

-- =========================================================
-- 4. OWNERSHIP AND GRANTS
-- =========================================================

ALTER TABLE public.notification_push_deliveries OWNER TO postgres;

-- Existing service-role-only access remains unchanged. No anon or authenticated
-- policy is added.