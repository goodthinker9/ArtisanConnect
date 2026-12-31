-- 034_push_receipt_operations.sql
-- Additive schema and secure service-role RPCs for Expo push receipt polling (getReceipts).
-- Does NOT modify migrations 025-033 or alter notification_push_deliveries_processing_lease_check.

BEGIN;

-- =========================================================
-- 1. IMMUTABLE sent_at AND RECEIPT SCHEDULING COLUMNS
-- =========================================================

ALTER TABLE public.notification_push_deliveries
  ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ;

-- Approximate historical backfill for rows already marked 'sent' before this migration.
UPDATE public.notification_push_deliveries
SET sent_at = COALESCE(last_attempt_at, updated_at, created_at)
WHERE status = 'sent'
  AND sent_at IS NULL;

ALTER TABLE public.notification_push_deliveries
  ADD COLUMN IF NOT EXISTS receipt_next_check_at TIMESTAMPTZ;

ALTER TABLE public.notification_push_deliveries
  ADD COLUMN IF NOT EXISTS receipt_attempt_count INTEGER NOT NULL DEFAULT 0
    CHECK (receipt_attempt_count >= 0);

CREATE INDEX IF NOT EXISTS idx_notification_push_deliveries_receipt_claimable
  ON public.notification_push_deliveries (receipt_next_check_at, sent_at, id)
  WHERE status = 'sent'
    AND expo_push_ticket_id IS NOT NULL
    AND receipt_status = 'pending';

-- =========================================================
-- 2. MARK DELIVERY SENT (POPULATES IMMUTABLE sent_at)
-- =========================================================

CREATE OR REPLACE FUNCTION public.mark_push_delivery_sent(
  p_delivery_id UUID,
  p_worker_id TEXT,
  p_expo_ticket_id TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_delivery_id UUID;
  v_now TIMESTAMPTZ := timezone('utc', now());
BEGIN
  IF p_delivery_id IS NULL THEN
    RAISE EXCEPTION 'delivery_id is required';
  END IF;

  IF p_worker_id IS NULL OR btrim(p_worker_id) = '' OR char_length(btrim(p_worker_id)) > 128 THEN
    RAISE EXCEPTION 'worker_id is required and must be 128 characters or fewer';
  END IF;

  IF p_expo_ticket_id IS NULL OR char_length(btrim(p_expo_ticket_id)) < 1
     OR char_length(btrim(p_expo_ticket_id)) > 255 THEN
    RAISE EXCEPTION 'expo_ticket_id is required and must be 255 characters or fewer';
  END IF;

  UPDATE public.notification_push_deliveries d
  SET status = 'sent',
      sent_at = v_now,
      expo_push_ticket_id = btrim(p_expo_ticket_id),
      receipt_status = 'pending',
      receipt_checked_at = NULL,
      claimed_at = NULL,
      claim_expires_at = NULL,
      worker_id = NULL,
      next_retry_at = NULL,
      last_error_code = NULL,
      last_http_status = NULL,
      error_message = NULL,
      updated_at = v_now
  WHERE d.id = p_delivery_id
    AND d.worker_id = p_worker_id
    AND d.status = 'processing'
    AND d.claim_expires_at IS NOT NULL
    AND d.claim_expires_at >= v_now
  RETURNING d.id INTO v_delivery_id;

  IF v_delivery_id IS NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.notification_push_deliveries d WHERE d.id = p_delivery_id) THEN
      RAISE EXCEPTION 'delivery not found: %', p_delivery_id;
    END IF;
    RAISE EXCEPTION 'delivery claim is stale, expired, or not owned by worker: %', p_delivery_id;
  END IF;

  RETURN v_delivery_id;
END;
$$;

-- =========================================================
-- 3. CLAIM RECEIPT CHECKS (MULTI-WORKER SAFE)
-- =========================================================

CREATE OR REPLACE FUNCTION public.claim_push_receipt_checks(
  p_batch_size INTEGER,
  p_min_age_seconds INTEGER,
  p_lease_seconds INTEGER
)
RETURNS TABLE (
  delivery_id UUID,
  notification_id UUID,
  device_push_token_id UUID,
  expo_push_ticket_id TEXT,
  sent_at TIMESTAMPTZ,
  receipt_attempt_count INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_now TIMESTAMPTZ := timezone('utc', now());
BEGIN
  IF p_batch_size IS NULL OR p_batch_size < 1 OR p_batch_size > 1000 THEN
    RAISE EXCEPTION 'batch_size must be between 1 and 1000';
  END IF;

  IF p_min_age_seconds IS NULL OR p_min_age_seconds < 0 OR p_min_age_seconds > 86400 THEN
    RAISE EXCEPTION 'min_age_seconds must be between 0 and 86400';
  END IF;

  IF p_lease_seconds IS NULL OR p_lease_seconds < 1 OR p_lease_seconds > 3600 THEN
    RAISE EXCEPTION 'lease_seconds must be between 1 and 3600';
  END IF;

  RETURN QUERY
  WITH eligible AS (
    SELECT d.id
    FROM public.notification_push_deliveries d
    WHERE d.status = 'sent'
      AND d.expo_push_ticket_id IS NOT NULL
      AND d.receipt_status = 'pending'
      AND (
        (
          d.receipt_next_check_at IS NULL
          AND d.sent_at <= v_now - make_interval(secs => p_min_age_seconds)
        )
        OR (
          d.receipt_next_check_at IS NOT NULL
          AND d.receipt_next_check_at <= v_now
        )
      )
    ORDER BY COALESCE(d.receipt_next_check_at, d.sent_at, d.last_attempt_at, d.created_at) ASC, d.id ASC
    LIMIT p_batch_size
    FOR UPDATE OF d SKIP LOCKED
  ),
  claimed AS (
    UPDATE public.notification_push_deliveries d
    SET receipt_next_check_at = v_now + make_interval(secs => p_lease_seconds),
        receipt_attempt_count = d.receipt_attempt_count + 1
    FROM eligible e
    WHERE d.id = e.id
    RETURNING
      d.id AS delivery_id,
      d.notification_id,
      d.device_push_token_id,
      d.expo_push_ticket_id,
      COALESCE(d.sent_at, d.last_attempt_at, d.created_at) AS sent_at,
      d.receipt_attempt_count
  )
  SELECT
    c.delivery_id,
    c.notification_id,
    c.device_push_token_id,
    c.expo_push_ticket_id,
    c.sent_at,
    c.receipt_attempt_count
  FROM claimed c
  ORDER BY c.delivery_id;
END;
$$;

-- =========================================================
-- 4. RECORD RECEIPT RESULT (IDEMPOTENT NO-OP FOR LATE/DUPLICATE)
-- =========================================================

CREATE OR REPLACE FUNCTION public.mark_push_receipt_result(
  p_delivery_id UUID,
  p_receipt_status TEXT,
  p_error_code TEXT,
  p_error_message TEXT,
  p_next_check_at TIMESTAMPTZ
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_delivery_id UUID;
  v_token_id UUID;
  v_deactivate BOOLEAN;
  v_now TIMESTAMPTZ := timezone('utc', now());
BEGIN
  IF p_delivery_id IS NULL THEN
    RAISE EXCEPTION 'delivery_id is required';
  END IF;

  IF p_receipt_status IS NULL OR p_receipt_status NOT IN ('pending', 'ok', 'error', 'expired') THEN
    RAISE EXCEPTION 'invalid receipt_status: %', p_receipt_status;
  END IF;

  IF p_error_code IS NOT NULL AND (
       char_length(btrim(p_error_code)) < 1
       OR char_length(btrim(p_error_code)) > 128
     ) THEN
    RAISE EXCEPTION 'error_code must be between 1 and 128 characters';
  END IF;

  IF p_error_message IS NOT NULL AND (
       char_length(btrim(p_error_message)) < 1
       OR char_length(btrim(p_error_message)) > 2000
     ) THEN
    RAISE EXCEPTION 'error_message must be between 1 and 2000 characters';
  END IF;

  IF p_receipt_status = 'pending' THEN
    IF p_next_check_at IS NULL OR p_next_check_at <= v_now THEN
      RAISE EXCEPTION 'pending receipt requires a future next_check_at';
    END IF;
  ELSIF p_next_check_at IS NOT NULL THEN
    RAISE EXCEPTION 'terminal receipt_status % cannot have next_check_at', p_receipt_status;
  END IF;

  UPDATE public.notification_push_deliveries d
  SET receipt_status = p_receipt_status,
      receipt_checked_at = CASE WHEN p_receipt_status = 'pending' THEN d.receipt_checked_at ELSE v_now END,
      receipt_next_check_at = CASE WHEN p_receipt_status = 'pending' THEN p_next_check_at ELSE NULL END,
      last_error_code = CASE
        WHEN p_receipt_status = 'ok' THEN NULL
        WHEN p_error_code IS NULL THEN d.last_error_code
        ELSE btrim(p_error_code)
      END,
      error_message = CASE
        WHEN p_receipt_status = 'ok' THEN NULL
        WHEN p_error_message IS NULL THEN d.error_message
        ELSE btrim(p_error_message)
      END
  WHERE d.id = p_delivery_id
    AND d.status = 'sent'
    AND d.receipt_status = 'pending'
  RETURNING d.id, d.device_push_token_id INTO v_delivery_id, v_token_id;

  -- Safe idempotent no-op for duplicate, late, or already-finalized receipts.
  IF v_delivery_id IS NULL THEN
    RETURN NULL;
  END IF;

  IF p_receipt_status = 'ok' THEN
    UPDATE public.device_push_tokens t
    SET last_success_at = v_now,
        updated_at = v_now
    WHERE t.id = v_token_id;
  ELSIF p_receipt_status = 'error' THEN
    v_deactivate := (p_error_code = 'DeviceNotRegistered');
    UPDATE public.device_push_tokens t
    SET last_failure_at = v_now,
        failure_count = t.failure_count + 1,
        is_active = CASE WHEN v_deactivate THEN FALSE ELSE t.is_active END,
        disabled_reason = CASE WHEN v_deactivate THEN 'DeviceNotRegistered' ELSE t.disabled_reason END,
        updated_at = v_now
    WHERE t.id = v_token_id;
  END IF;

  RETURN v_delivery_id;
END;
$$;

-- =========================================================
-- 5. PERMISSIONS (LEAST PRIVILEGE, SERVICE ROLE ONLY)
-- =========================================================

REVOKE ALL ON FUNCTION public.mark_push_delivery_sent(UUID, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.mark_push_delivery_sent(UUID, TEXT, TEXT)
  TO service_role;
ALTER FUNCTION public.mark_push_delivery_sent(UUID, TEXT, TEXT) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.claim_push_receipt_checks(INTEGER, INTEGER, INTEGER)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.claim_push_receipt_checks(INTEGER, INTEGER, INTEGER)
  TO service_role;
ALTER FUNCTION public.claim_push_receipt_checks(INTEGER, INTEGER, INTEGER) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.mark_push_receipt_result(UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.mark_push_receipt_result(UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ)
  TO service_role;
ALTER FUNCTION public.mark_push_receipt_result(UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ) OWNER TO postgres;

COMMIT;
