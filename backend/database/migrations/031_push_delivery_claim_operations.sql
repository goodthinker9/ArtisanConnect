-- 031_push_delivery_claim_operations.sql
-- Phase 5.5.2B: atomic claim and lease recovery for push deliveries.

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
        d.status = 'pending'
        OR (
          d.status = 'failed'
          AND d.next_retry_at IS NOT NULL
          AND d.next_retry_at <= timezone('utc', now())
        )
        OR (
          d.status = 'processing'
          AND d.claim_expires_at IS NOT NULL
          AND d.claim_expires_at < timezone('utc', now())
        )
      )
    ORDER BY d.created_at ASC, d.id ASC
    LIMIT p_batch_size
    FOR UPDATE OF d SKIP LOCKED
  ),
  claimed AS (
    UPDATE public.notification_push_deliveries d
    SET status = 'processing',
        claimed_at = timezone('utc', now()),
        claim_expires_at = timezone('utc', now()) + make_interval(secs => p_lease_seconds),
        worker_id = p_worker_id,
        attempt_count = d.attempt_count + 1,
        last_attempt_at = timezone('utc', now()),
        updated_at = timezone('utc', now())
    FROM eligible e
    WHERE d.id = e.id
    RETURNING
      d.id AS delivery_id,
      d.notification_id,
      d.device_push_token_id,
      d.attempt_count,
      d.claim_expires_at,
      d.worker_id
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
  ORDER BY c.delivery_id;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_push_deliveries(TEXT, INTEGER, INTEGER)
  FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.claim_push_deliveries(TEXT, INTEGER, INTEGER)
  TO service_role;

ALTER FUNCTION public.claim_push_deliveries(TEXT, INTEGER, INTEGER)
  OWNER TO postgres;