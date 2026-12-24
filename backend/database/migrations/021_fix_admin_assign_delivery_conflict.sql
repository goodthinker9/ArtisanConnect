-- 021_fix_admin_assign_delivery_conflict.sql
-- Fix PL/pgSQL variable/column ambiguity in admin_assign_delivery.
-- Replaces the ON CONFLICT (order_id) reference with the named constraint.

CREATE OR REPLACE FUNCTION public.admin_assign_delivery(
  p_order_id UUID,
  p_delivery_partner TEXT DEFAULT NULL,
  p_assignment_notes TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS TABLE (
  delivery_id UUID,
  order_id UUID,
  order_reference TEXT,
  delivery_status TEXT,
  delivery_partner TEXT,
  assigned_admin_id UUID,
  assigned_at TIMESTAMPTZ,
  assignment_notes TEXT,
  event_id UUID,
  is_replay BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id UUID;
  v_admin RECORD;
  v_order public.orders;
  v_delivery public.deliveries;
  v_partner TEXT;
  v_notes TEXT;
  v_idem TEXT;
  v_hash TEXT;
  v_now TIMESTAMPTZ;
  v_event_id UUID;
  v_existing_event_id UUID;
  v_existing_hash TEXT;
  v_is_replay BOOLEAN := FALSE;
BEGIN
  v_admin_id := auth.uid();
  IF v_admin_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to assign delivery';
  END IF;

  SELECT u.id, u.role, u.account_status
  INTO v_admin
  FROM public.users u
  WHERE u.id = v_admin_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Authenticated administrator profile does not exist';
  END IF;

  IF v_admin.account_status <> 'active' THEN
    RAISE EXCEPTION 'Account is % and cannot manage deliveries', v_admin.account_status;
  END IF;

  IF v_admin.role <> 'admin' THEN
    RAISE EXCEPTION 'Only administrator accounts can manage deliveries';
  END IF;

  IF p_order_id IS NULL THEN
    RAISE EXCEPTION 'Order ID is required';
  END IF;

  v_partner := NULLIF(btrim(COALESCE(p_delivery_partner, '')), '');
  v_notes := NULLIF(btrim(COALESCE(p_assignment_notes, '')), '');

  IF v_notes IS NOT NULL AND char_length(v_notes) > 500 THEN
    RAISE EXCEPTION 'Assignment notes cannot exceed 500 characters';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    v_idem := btrim(p_idempotency_key);
    IF char_length(v_idem) = 0 OR char_length(v_idem) > 128 THEN
      RAISE EXCEPTION 'Idempotency key must be between 1 and 128 characters';
    END IF;
  ELSE
    v_idem := NULL;
  END IF;

  v_now := timezone('utc', now());

  -- Lock order first.
  SELECT *
  INTO v_order
  FROM public.orders o
  WHERE o.id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order_id;
  END IF;

  IF v_order.order_status NOT IN ('confirmed', 'processing', 'shipped') THEN
    RAISE EXCEPTION 'Order in "%" status cannot be assigned for delivery', v_order.order_status;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.payments p
    WHERE p.order_id = v_order.id
      AND p.payment_status = 'succeeded'
      AND p.is_server_verified = TRUE
  ) THEN
    RAISE EXCEPTION 'Order % cannot be assigned for delivery without a server-verified succeeded payment',
      v_order.order_reference;
  END IF;

  -- Ensure a delivery row exists (one per order), then lock it.
  INSERT INTO public.deliveries (order_id, delivery_status, created_at, updated_at)
  VALUES (v_order.id, 'pending_assignment', v_now, v_now)
  ON CONFLICT ON CONSTRAINT deliveries_order_id_key DO NOTHING;

  SELECT *
  INTO v_delivery
  FROM public.deliveries d
  WHERE d.order_id = v_order.id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery record could not be locked for order %', v_order.order_reference;
  END IF;

  IF v_delivery.delivery_status = 'delivered' THEN
    RAISE EXCEPTION 'Delivered delivery cannot be reassigned';
  END IF;

  IF v_delivery.delivery_status = 'cancelled' THEN
    RAISE EXCEPTION 'Cancelled delivery must be reopened before assignment';
  END IF;

  -- Idempotency handling (key scoped to delivery).
  IF v_idem IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(
      hashtextextended(v_delivery.id::text || ':' || v_idem, 0)
    );

    SELECT e.id, e.idempotency_request_hash
    INTO v_existing_event_id, v_existing_hash
    FROM public.delivery_tracking_events e
    WHERE e.delivery_id = v_delivery.id
      AND e.idempotency_key = v_idem
    LIMIT 1;

    IF FOUND THEN
      v_hash := encode(
        sha256(
          convert_to(
            jsonb_build_object(
              'event_status', 'assigned',
              'partner', COALESCE(v_partner, ''),
              'notes', COALESCE(v_notes, '')
            )::text,
            'UTF8'
          )
        ),
        'hex'
      );

      IF v_existing_hash IS DISTINCT FROM v_hash THEN
        RAISE EXCEPTION 'Idempotency key conflict: request details do not match original assignment';
      END IF;

      v_is_replay := TRUE;

      RETURN QUERY
      SELECT
        v_delivery.id,
        v_order.id,
        v_order.order_reference,
        v_delivery.delivery_status,
        COALESCE(v_partner, v_delivery.delivery_partner),
        v_delivery.assigned_admin_id,
        v_delivery.assigned_at,
        v_delivery.assignment_notes,
        v_existing_event_id,
        TRUE;
      RETURN;
    END IF;
  END IF;

  -- State-based idempotency: already assigned with same partner/notes.
  IF v_delivery.delivery_status = 'assigned'
     AND v_delivery.delivery_partner IS NOT DISTINCT FROM v_partner
     AND v_delivery.assignment_notes IS NOT DISTINCT FROM v_notes THEN
    v_is_replay := TRUE;

    RETURN QUERY
    SELECT
      v_delivery.id,
      v_order.id,
      v_order.order_reference,
      v_delivery.delivery_status,
      v_delivery.delivery_partner,
      v_delivery.assigned_admin_id,
      v_delivery.assigned_at,
      v_delivery.assignment_notes,
      NULL::UUID,
      TRUE;
    RETURN;
  END IF;

  v_hash := encode(
    sha256(
      convert_to(
        jsonb_build_object(
          'event_status', 'assigned',
          'partner', COALESCE(v_partner, ''),
          'notes', COALESCE(v_notes, '')
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  UPDATE public.deliveries d
  SET
    delivery_partner = COALESCE(v_partner, d.delivery_partner),
    assigned_admin_id = v_admin_id,
    assigned_at = v_now,
    assignment_notes = COALESCE(v_notes, d.assignment_notes),
    delivery_status = CASE
      WHEN d.delivery_status IN ('pending_assignment', 'failed_attempt') THEN 'assigned'
      ELSE d.delivery_status
    END
  WHERE d.id = v_delivery.id
  RETURNING * INTO v_delivery;

  INSERT INTO public.delivery_tracking_events (
    delivery_id,
    event_status,
    location,
    description,
    recorded_by,
    occurred_at,
    idempotency_key,
    idempotency_request_hash
  )
  VALUES (
    v_delivery.id,
    'assigned',
    NULL,
    COALESCE(v_notes, 'Delivery assigned' || CASE WHEN v_partner IS NOT NULL THEN ' to ' || v_partner ELSE '' END),
    v_admin_id,
    v_now,
    v_idem,
    CASE WHEN v_idem IS NOT NULL THEN v_hash ELSE NULL END
  )
  RETURNING id INTO v_event_id;

  RETURN QUERY
  SELECT
    v_delivery.id,
    v_order.id,
    v_order.order_reference,
    v_delivery.delivery_status,
    v_delivery.delivery_partner,
    v_delivery.assigned_admin_id,
    v_delivery.assigned_at,
    v_delivery.assignment_notes,
    v_event_id,
    FALSE;
END;
$$;
