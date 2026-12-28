-- 029_transactional_push_delivery_outbox.sql
-- Phase 5.5.1: create transactional push-delivery outbox rows.
-- When _insert_notification creates a new in-app notification, it also inserts one
-- pending notification_push_deliveries row for each eligible active device token.
-- Existing/idempotent notification calls do not create new delivery rows.

-- =========================================================
-- 1. UPDATE INTERNAL INSERT HELPER
-- =========================================================

CREATE OR REPLACE FUNCTION public._insert_notification(
  p_recipient_user_id UUID,
  p_notification_type TEXT,
  p_title TEXT,
  p_body TEXT,
  p_related_entity_type TEXT,
  p_related_entity_id UUID,
  p_metadata JSONB,
  p_idempotency_key TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_new_id UUID;
  v_existing_id UUID;
BEGIN
  -- Recipient must exist.
  IF p_recipient_user_id IS NULL THEN
    RAISE EXCEPTION 'recipient_user_id is required';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = p_recipient_user_id) THEN
    RAISE EXCEPTION 'recipient not found: %', p_recipient_user_id;
  END IF;

  -- Type must be nonempty (table CHECK enforces allowed values).
  IF p_notification_type IS NULL OR btrim(p_notification_type) = '' THEN
    RAISE EXCEPTION 'notification_type is required';
  END IF;

  -- Title/body length.
  IF p_title IS NULL OR char_length(btrim(p_title)) < 1 OR char_length(btrim(p_title)) > 200 THEN
    RAISE EXCEPTION 'title must be between 1 and 200 characters';
  END IF;
  IF p_body IS NULL OR char_length(btrim(p_body)) < 1 OR char_length(btrim(p_body)) > 2000 THEN
    RAISE EXCEPTION 'body must be between 1 and 2000 characters';
  END IF;

  -- Metadata must be a JSON object.
  IF p_metadata IS NULL OR jsonb_typeof(p_metadata) <> 'object' THEN
    RAISE EXCEPTION 'metadata must be a JSON object';
  END IF;

  -- Related entity pair consistency.
  IF (p_related_entity_type IS NULL) IS DISTINCT FROM (p_related_entity_id IS NULL) THEN
    RAISE EXCEPTION 'related_entity_type and related_entity_id must both be set or both null';
  END IF;

  -- Idempotency key required and trimmed.
  IF p_idempotency_key IS NULL OR char_length(btrim(p_idempotency_key)) < 1 THEN
    RAISE EXCEPTION 'idempotency_key is required';
  END IF;

  INSERT INTO public.notifications (
    recipient_user_id,
    notification_type,
    title,
    body,
    related_entity_type,
    related_entity_id,
    metadata,
    idempotency_key
  )
  VALUES (
    p_recipient_user_id,
    btrim(p_notification_type),
    btrim(p_title),
    btrim(p_body),
    p_related_entity_type,
    p_related_entity_id,
    p_metadata,
    btrim(p_idempotency_key)
  )
  ON CONFLICT (idempotency_key) DO NOTHING
  RETURNING id INTO v_new_id;

  -- Only a newly inserted notification may receive initial delivery rows.
  -- An idempotent repeat returns the existing notification id without
  -- creating deliveries for tokens registered after the original call.
  IF v_new_id IS NOT NULL THEN
    INSERT INTO public.notification_push_deliveries (
      notification_id,
      device_push_token_id,
      status
    )
    SELECT
      v_new_id,
      dpt.id,
      'pending'
    FROM public.device_push_tokens dpt
    JOIN public.users u ON u.id = dpt.user_id
    WHERE dpt.user_id = p_recipient_user_id
      AND dpt.is_active = TRUE
      AND u.account_status = 'active'
    ON CONFLICT (notification_id, device_push_token_id) DO NOTHING;
  ELSE
    SELECT n.id INTO v_existing_id
    FROM public.notifications n
    WHERE n.idempotency_key = btrim(p_idempotency_key);
    RETURN v_existing_id;
  END IF;

  RETURN v_new_id;
END;
$$;

REVOKE ALL ON FUNCTION public._insert_notification(UUID, TEXT, TEXT, TEXT, TEXT, UUID, JSONB, TEXT)
  FROM PUBLIC, anon, authenticated, service_role;

ALTER FUNCTION public._insert_notification(UUID, TEXT, TEXT, TEXT, TEXT, UUID, JSONB, TEXT)
  OWNER TO postgres;