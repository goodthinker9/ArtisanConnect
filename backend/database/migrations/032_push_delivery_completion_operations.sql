-- 032_push_delivery_completion_operations.sql
-- Phase 5.5.2C: secure completion, failure handling, and attempt-limit enforcement.

-- =========================================================
-- 1. MARK DELIVERY SENT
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
      updated_at = timezone('utc', now())
  WHERE d.id = p_delivery_id
    AND d.worker_id = p_worker_id
    AND d.status = 'processing'
    AND d.claim_expires_at IS NOT NULL
    AND d.claim_expires_at >= timezone('utc', now())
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
-- 2. MARK DELIVERY FAILED
-- =========================================================

CREATE OR REPLACE FUNCTION public.mark_push_delivery_failed(
  p_delivery_id UUID,
  p_worker_id TEXT,
  p_error_code TEXT,
  p_error_message TEXT,
  p_http_status INTEGER,
  p_next_retry_at TIMESTAMPTZ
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
BEGIN
  IF p_delivery_id IS NULL THEN
    RAISE EXCEPTION 'delivery_id is required';
  END IF;

  IF p_worker_id IS NULL OR btrim(p_worker_id) = '' OR char_length(btrim(p_worker_id)) > 128 THEN
    RAISE EXCEPTION 'worker_id is required and must be 128 characters or fewer';
  END IF;

  IF p_error_code IS NULL OR btrim(p_error_code) = '' OR char_length(btrim(p_error_code)) > 128 THEN
    RAISE EXCEPTION 'error_code is required and must be 128 characters or fewer';
  END IF;

  IF p_error_message IS NOT NULL AND (
       char_length(btrim(p_error_message)) < 1
       OR char_length(btrim(p_error_message)) > 2000
     ) THEN
    RAISE EXCEPTION 'error_message must be between 1 and 2000 characters';
  END IF;

  IF p_http_status IS NOT NULL AND (p_http_status < 100 OR p_http_status > 599) THEN
    RAISE EXCEPTION 'http_status must be between 100 and 599';
  END IF;

  -- Permanent Expo errors must not be retried. Retryable failures may carry a
  -- future retry timestamp; a null timestamp makes the failure permanent.
  IF p_error_code IN ('DeviceNotRegistered', 'MessageTooBig', 'MismatchSenderId', 'InvalidCredentials') THEN
    IF p_next_retry_at IS NOT NULL THEN
      RAISE EXCEPTION 'permanent Expo error cannot have next_retry_at: %', p_error_code;
    END IF;
  END IF;

  IF p_next_retry_at IS NOT NULL AND p_next_retry_at <= timezone('utc', now()) THEN
    RAISE EXCEPTION 'next_retry_at must be in the future';
  END IF;

  v_deactivate := (p_error_code = 'DeviceNotRegistered');

  UPDATE public.notification_push_deliveries d
  SET status = 'failed',
      claimed_at = NULL,
      claim_expires_at = NULL,
      worker_id = NULL,
      next_retry_at = p_next_retry_at,
      last_error_code = btrim(p_error_code),
      last_http_status = p_http_status,
      error_message = CASE WHEN p_error_message IS NULL THEN NULL ELSE btrim(p_error_message) END,
      updated_at = timezone('utc', now())
  WHERE d.id = p_delivery_id
    AND d.worker_id = p_worker_id
    AND d.status = 'processing'
    AND d.claim_expires_at IS NOT NULL
    AND d.claim_expires_at >= timezone('utc', now())
  RETURNING d.id, d.device_push_token_id INTO v_delivery_id, v_token_id;

  IF v_delivery_id IS NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.notification_push_deliveries d WHERE d.id = p_delivery_id) THEN
      RAISE EXCEPTION 'delivery not found: %', p_delivery_id;
    END IF;
    RAISE EXCEPTION 'delivery claim is stale, expired, or not owned by worker: %', p_delivery_id;
  END IF;

  -- Update token failure metadata. Only DeviceNotRegistered deactivates the token.
  UPDATE public.device_push_tokens t
  SET last_failure_at = timezone('utc', now()),
      failure_count = t.failure_count + 1,
      is_active = CASE WHEN v_deactivate THEN FALSE ELSE t.is_active END,
      disabled_reason = CASE WHEN v_deactivate THEN 'DeviceNotRegistered' ELSE t.disabled_reason END,
      updated_at = timezone('utc', now())
  WHERE t.id = v_token_id;

  RETURN v_delivery_id;
END;
$$;

-- =========================================================
-- 3. ATTEMPT LIMIT AND EXPIRED-EIGHTH CLEANUP IN CLAIM ELIGIBILITY
-- =========================================================

CREATE OR REPLACE FUNCTION public.claim_push_deliveries(
  p_worker_id TEXT,
  p_batch_size INTEGER,
  p_lease_seconds INTEGER
)
RETURNS TABLE (
  delivery_id UUID,
  notification_id UUID,
  device_push_token_id UUID,
  expo_push_token TEXT,
  platform TEXT,
  recipient_user_id UUID,
  notification_type TEXT,
  title TEXT,
  body TEXT,
  metadata JSONB,
  related_entity_type TEXT,
  related_entity_id UUID,
  attempt_count INTEGER,
  claim_expires_at TIMESTAMPTZ,
  worker_id TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_worker_id IS NULL OR btrim(p_worker_id) = '' OR char_length(btrim(p_worker_id)) > 128 THEN
    RAISE EXCEPTION 'worker_id is required and must be 128 characters or fewer';
  END IF;

  IF p_batch_size IS NULL OR p_batch_size < 1 OR p_batch_size > 100 THEN
    RAISE EXCEPTION 'batch_size must be between 1 and 100';
  END IF;

  IF p_lease_seconds IS NULL OR p_lease_seconds < 1 OR p_lease_seconds > 3600 THEN
    RAISE EXCEPTION 'lease_seconds must be between 1 and 3600';
  END IF;

  RETURN QUERY
  WITH eligible AS (
    SELECT d.id
    FROM public.notification_push_deliveries d
    JOIN public.device_push_tokens t
      ON t.id = d.device_push_token_id
    JOIN public.notifications n
      ON n.id = d.notification_id
    JOIN public.users u
      ON u.id = n.recipient_user_id
    WHERE t.user_id = n.recipient_user_id
      AND t.is_active = TRUE
      AND u.account_status = 'active'
      AND (
            (d.status = 'pending'
             AND d.attempt_count < 8)
         OR (d.status = 'failed'
             AND d.next_retry_at IS NOT NULL
             AND d.next_retry_at <= timezone('utc', now())
             AND d.attempt_count < 8)
         OR (d.status = 'processing'
             AND d.claim_expires_at IS NOT NULL
             AND d.claim_expires_at < timezone('utc', now())
             AND d.attempt_count <= 8)
      )
    ORDER BY d.created_at ASC, d.id ASC
    LIMIT p_batch_size
    FOR UPDATE OF d SKIP LOCKED
  ),
  claimed AS (
    UPDATE public.notification_push_deliveries d
    SET status = CASE WHEN d.attempt_count >= 8 THEN 'failed' ELSE 'processing' END,
        claimed_at = CASE WHEN d.attempt_count >= 8 THEN NULL ELSE timezone('utc', now()) END,
        claim_expires_at = CASE WHEN d.attempt_count >= 8 THEN NULL ELSE timezone('utc', now()) + make_interval(secs => p_lease_seconds) END,
        worker_id = CASE WHEN d.attempt_count >= 8 THEN NULL ELSE p_worker_id END,
        attempt_count = CASE WHEN d.attempt_count >= 8 THEN d.attempt_count ELSE d.attempt_count + 1 END,
        last_attempt_at = timezone('utc', now()),
        next_retry_at = CASE WHEN d.attempt_count >= 8 THEN NULL ELSE d.next_retry_at END,
        last_error_code = CASE WHEN d.attempt_count >= 8 THEN 'MAX_DELIVERY_ATTEMPTS_EXCEEDED' ELSE d.last_error_code END,
        error_message = CASE WHEN d.attempt_count >= 8 THEN 'Delivery reached the maximum attempt count.' ELSE d.error_message END,
        updated_at = timezone('utc', now())
    FROM eligible e
    WHERE d.id = e.id
    RETURNING
      d.id AS delivery_id,
      d.notification_id,
      d.device_push_token_id,
      d.attempt_count,
      d.claim_expires_at,
      d.worker_id,
      d.status AS resulting_status
  )
  SELECT
    c.delivery_id,
    c.notification_id,
    c.device_push_token_id,
    t.expo_push_token,
    t.platform,
    n.recipient_user_id,
    n.notification_type,
    n.title,
    n.body,
    n.metadata,
    n.related_entity_type,
    n.related_entity_id,
    c.attempt_count,
    c.claim_expires_at,
    c.worker_id
  FROM claimed c
  JOIN public.device_push_tokens t
    ON t.id = c.device_push_token_id
  JOIN public.notifications n
    ON n.id = c.notification_id
  WHERE c.resulting_status = 'processing'
  ORDER BY c.delivery_id;
END;
$$;

-- =========================================================
-- 4. PERMISSIONS
-- =========================================================

REVOKE ALL ON FUNCTION public.mark_push_delivery_sent(UUID, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.mark_push_delivery_sent(UUID, TEXT, TEXT)
  TO service_role;

REVOKE ALL ON FUNCTION public.mark_push_delivery_failed(UUID, TEXT, TEXT, TEXT, INTEGER, TIMESTAMPTZ)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.mark_push_delivery_failed(UUID, TEXT, TEXT, TEXT, INTEGER, TIMESTAMPTZ)
  TO service_role;

ALTER FUNCTION public.mark_push_delivery_sent(UUID, TEXT, TEXT) OWNER TO postgres;
ALTER FUNCTION public.mark_push_delivery_failed(UUID, TEXT, TEXT, TEXT, INTEGER, TIMESTAMPTZ) OWNER TO postgres;

-- Reapply claim permissions after replacement.
REVOKE ALL ON FUNCTION public.claim_push_deliveries(TEXT, INTEGER, INTEGER)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.claim_push_deliveries(TEXT, INTEGER, INTEGER)
  TO service_role;
ALTER FUNCTION public.claim_push_deliveries(TEXT, INTEGER, INTEGER) OWNER TO postgres;
