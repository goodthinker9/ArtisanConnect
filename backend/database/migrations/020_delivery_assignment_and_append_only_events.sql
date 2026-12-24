-- 020_delivery_assignment_and_append_only_events.sql
-- Additive schema and SECURITY DEFINER RPCs for Admin Phase 8B delivery management.
-- Preserves Migration 018/019 behavior. No explicit transaction markers (runner wraps file).

-- =========================================================
-- 1. DELIVERY ASSIGNMENT METADATA
-- =========================================================

ALTER TABLE public.deliveries
  ADD COLUMN IF NOT EXISTS assigned_admin_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS assignment_notes TEXT,
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancelled_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;

-- =========================================================
-- 2. TRACKING-EVENT IDEMPOTENCY COLUMNS
-- =========================================================

ALTER TABLE public.delivery_tracking_events
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
  ADD COLUMN IF NOT EXISTS idempotency_request_hash TEXT;

ALTER TABLE public.delivery_tracking_events
  DROP CONSTRAINT IF EXISTS chk_delivery_events_idempotency_key_valid;
ALTER TABLE public.delivery_tracking_events
  ADD CONSTRAINT chk_delivery_events_idempotency_key_valid
  CHECK (
    idempotency_key IS NULL
    OR (
      char_length(btrim(idempotency_key)) BETWEEN 1 AND 128
      AND idempotency_key = btrim(idempotency_key)
    )
  );

CREATE UNIQUE INDEX IF NOT EXISTS uq_delivery_events_delivery_idempotency
  ON public.delivery_tracking_events (delivery_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_delivery_events_delivery_occurred_020
  ON public.delivery_tracking_events (delivery_id, occurred_at ASC, id ASC);

-- =========================================================
-- 3. APPEND-ONLY + INSERT-GUARD TRIGGERS
-- =========================================================

CREATE OR REPLACE FUNCTION public.prevent_delivery_tracking_events_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'delivery_tracking_events is append-only and cannot be modified or deleted';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_delivery_tracking_events_mutation
  ON public.delivery_tracking_events;
CREATE TRIGGER trg_prevent_delivery_tracking_events_mutation
  BEFORE UPDATE OR DELETE ON public.delivery_tracking_events
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_delivery_tracking_events_mutation();

CREATE OR REPLACE FUNCTION public.guard_delivery_tracking_events_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF NOT (
    current_user IN ('postgres', 'supabase_admin')
    OR COALESCE(auth.role(), '') = 'service_role'
  ) THEN
    RAISE EXCEPTION 'delivery_tracking_events inserts are only allowed through trusted backend RPCs';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_delivery_tracking_events_insert
  ON public.delivery_tracking_events;
CREATE TRIGGER trg_guard_delivery_tracking_events_insert
  BEFORE INSERT ON public.delivery_tracking_events
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_delivery_tracking_events_insert();

CREATE OR REPLACE FUNCTION public.guard_deliveries_direct_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF NOT (
    current_user IN ('postgres', 'supabase_admin')
    OR COALESCE(auth.role(), '') = 'service_role'
  ) THEN
    RAISE EXCEPTION 'deliveries writes are only allowed through trusted backend RPCs';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_deliveries_write ON public.deliveries;
CREATE TRIGGER trg_guard_deliveries_write
  BEFORE INSERT OR UPDATE OR DELETE ON public.deliveries
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_deliveries_direct_write();

-- =========================================================
-- 4. RPC-ONLY WRITES: GRANTS + RLS
-- =========================================================

DROP POLICY IF EXISTS deliveries_admin_manage ON public.deliveries;
DROP POLICY IF EXISTS delivery_events_admin_manage ON public.delivery_tracking_events;

REVOKE INSERT, UPDATE, DELETE ON TABLE public.deliveries FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.delivery_tracking_events FROM authenticated;

-- =========================================================
-- 5. RPC: admin_assign_delivery
-- =========================================================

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
  ON CONFLICT (order_id) DO NOTHING;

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

-- =========================================================
-- 6. RPC: admin_record_delivery_event
-- =========================================================

CREATE OR REPLACE FUNCTION public.admin_record_delivery_event(
  p_delivery_id UUID,
  p_event_status TEXT,
  p_location TEXT DEFAULT NULL,
  p_description TEXT DEFAULT NULL,
  p_occurred_at TIMESTAMPTZ DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS TABLE (
  event_id UUID,
  delivery_id UUID,
  order_id UUID,
  order_reference TEXT,
  event_status TEXT,
  delivery_status TEXT,
  occurred_at TIMESTAMPTZ,
  is_replay BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id UUID;
  v_admin RECORD;
  v_order_id UUID;
  v_order public.orders;
  v_delivery public.deliveries;
  v_event_status TEXT;
  v_location TEXT;
  v_description TEXT;
  v_occurred TIMESTAMPTZ;
  v_idem TEXT;
  v_hash TEXT;
  v_now TIMESTAMPTZ;
  v_event_id UUID;
  v_existing_event_id UUID;
  v_existing_hash TEXT;
  v_allowed BOOLEAN;
BEGIN
  v_admin_id := auth.uid();
  IF v_admin_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to record delivery events';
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

  IF p_delivery_id IS NULL THEN
    RAISE EXCEPTION 'Delivery ID is required';
  END IF;

  v_event_status := lower(btrim(COALESCE(p_event_status, '')));
  IF v_event_status NOT IN ('pending_assignment', 'assigned', 'picked_up', 'in_transit', 'out_for_delivery', 'failed_attempt') THEN
    RAISE EXCEPTION 'Unsupported delivery event status: % (use dedicated RPCs for delivered/cancelled)', COALESCE(p_event_status, '<null>');
  END IF;

  v_location := NULLIF(btrim(COALESCE(p_location, '')), '');
  v_description := NULLIF(btrim(COALESCE(p_description, '')), '');
  IF v_description IS NULL THEN
    v_description := 'Delivery status: ' || v_event_status;
  END IF;
  IF char_length(v_description) > 500 THEN
    RAISE EXCEPTION 'Event description cannot exceed 500 characters';
  END IF;

  v_occurred := COALESCE(p_occurred_at, timezone('utc', now()));
  v_now := timezone('utc', now());

  IF p_idempotency_key IS NOT NULL THEN
    v_idem := btrim(p_idempotency_key);
    IF char_length(v_idem) = 0 OR char_length(v_idem) > 128 THEN
      RAISE EXCEPTION 'Idempotency key must be between 1 and 128 characters';
    END IF;
  ELSE
    v_idem := NULL;
  END IF;

  -- Resolve order_id without locking.
  SELECT d.order_id
  INTO v_order_id
  FROM public.deliveries d
  WHERE d.id = p_delivery_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery not found: %', p_delivery_id;
  END IF;

  -- Lock order first, then delivery.
  SELECT *
  INTO v_order
  FROM public.orders o
  WHERE o.id = v_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found for delivery %', p_delivery_id;
  END IF;

  IF v_order.order_status IN ('cancelled', 'delivered') THEN
    RAISE EXCEPTION 'Cannot record delivery events for a % order', v_order.order_status;
  END IF;

  SELECT *
  INTO v_delivery
  FROM public.deliveries d
  WHERE d.id = p_delivery_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery % could not be locked', p_delivery_id;
  END IF;

  -- Validate transition.
  v_allowed := (
    (v_delivery.delivery_status = 'pending_assignment' AND v_event_status IN ('pending_assignment', 'assigned')) OR
    (v_delivery.delivery_status = 'assigned' AND v_event_status IN ('picked_up', 'failed_attempt')) OR
    (v_delivery.delivery_status = 'picked_up' AND v_event_status IN ('in_transit', 'failed_attempt')) OR
    (v_delivery.delivery_status = 'in_transit' AND v_event_status IN ('out_for_delivery', 'failed_attempt')) OR
    (v_delivery.delivery_status = 'out_for_delivery' AND v_event_status IN ('failed_attempt')) OR
    (v_delivery.delivery_status = 'failed_attempt' AND v_event_status IN ('in_transit', 'out_for_delivery', 'picked_up')) OR
    (v_delivery.delivery_status = v_event_status)
  );

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Invalid delivery transition from "%" to "%"', v_delivery.delivery_status, v_event_status;
  END IF;

  -- Idempotency.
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
              'event_status', v_event_status,
              'location', COALESCE(v_location, ''),
              'description', v_description,
              'occurred_at', v_occurred
            )::text,
            'UTF8'
          )
        ),
        'hex'
      );

      IF v_existing_hash IS DISTINCT FROM v_hash THEN
        RAISE EXCEPTION 'Idempotency key conflict: request details do not match original event';
      END IF;

      RETURN QUERY
      SELECT
        v_existing_event_id,
        v_delivery.id,
        v_order.id,
        v_order.order_reference,
        v_event_status,
        v_delivery.delivery_status,
        v_occurred,
        TRUE;
      RETURN;
    END IF;
  END IF;

  v_hash := encode(
    sha256(
      convert_to(
        jsonb_build_object(
          'event_status', v_event_status,
          'location', COALESCE(v_location, ''),
          'description', v_description,
          'occurred_at', v_occurred
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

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
    v_event_status,
    v_location,
    v_description,
    v_admin_id,
    v_occurred,
    v_idem,
    CASE WHEN v_idem IS NOT NULL THEN v_hash ELSE NULL END
  )
  RETURNING id INTO v_event_id;

  -- Advance delivery status if the event moves it forward.
  IF v_event_status <> v_delivery.delivery_status THEN
    UPDATE public.deliveries d
    SET delivery_status = v_event_status
    WHERE d.id = v_delivery.id;
  END IF;

  RETURN QUERY
  SELECT
    v_event_id,
    v_delivery.id,
    v_order.id,
    v_order.order_reference,
    v_event_status,
    v_event_status,
    v_occurred,
    FALSE;
END;
$$;

-- =========================================================
-- 7. RPC: admin_complete_delivery
-- =========================================================

CREATE OR REPLACE FUNCTION public.admin_complete_delivery(
  p_delivery_id UUID,
  p_notes TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS TABLE (
  delivery_id UUID,
  order_id UUID,
  order_reference TEXT,
  delivery_status TEXT,
  order_status TEXT,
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
  v_order_id UUID;
  v_order public.orders;
  v_delivery public.deliveries;
  v_notes TEXT;
  v_idem TEXT;
  v_hash TEXT;
  v_now TIMESTAMPTZ;
  v_event_id UUID;
  v_existing_event_id UUID;
  v_existing_hash TEXT;
  v_transition RECORD;
BEGIN
  v_admin_id := auth.uid();
  IF v_admin_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to complete delivery';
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

  IF p_delivery_id IS NULL THEN
    RAISE EXCEPTION 'Delivery ID is required';
  END IF;

  v_notes := NULLIF(btrim(COALESCE(p_notes, '')), '');

  IF p_idempotency_key IS NOT NULL THEN
    v_idem := btrim(p_idempotency_key);
    IF char_length(v_idem) = 0 OR char_length(v_idem) > 128 THEN
      RAISE EXCEPTION 'Idempotency key must be between 1 and 128 characters';
    END IF;
  ELSE
    v_idem := NULL;
  END IF;

  v_now := timezone('utc', now());

  SELECT d.order_id
  INTO v_order_id
  FROM public.deliveries d
  WHERE d.id = p_delivery_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery not found: %', p_delivery_id;
  END IF;

  SELECT *
  INTO v_order
  FROM public.orders o
  WHERE o.id = v_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found for delivery %', p_delivery_id;
  END IF;

  SELECT *
  INTO v_delivery
  FROM public.deliveries d
  WHERE d.id = p_delivery_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery % could not be locked', p_delivery_id;
  END IF;

  -- State-based replay.
  IF v_delivery.delivery_status = 'delivered' AND v_order.order_status = 'delivered' THEN
    RETURN QUERY
    SELECT
      v_delivery.id,
      v_order.id,
      v_order.order_reference,
      v_delivery.delivery_status,
      v_order.order_status,
      NULL::UUID,
      TRUE;
    RETURN;
  END IF;

  IF v_delivery.delivery_status IN ('delivered', 'cancelled') THEN
    RAISE EXCEPTION 'Delivery in "%" status cannot be completed', v_delivery.delivery_status;
  END IF;

  IF v_order.order_status <> 'shipped' THEN
    RAISE EXCEPTION 'Order must be shipped before delivery completion (current: %)', v_order.order_status;
  END IF;

  -- Idempotency key.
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
              'event_status', 'delivered',
              'notes', COALESCE(v_notes, '')
            )::text,
            'UTF8'
          )
        ),
        'hex'
      );

      IF v_existing_hash IS DISTINCT FROM v_hash THEN
        RAISE EXCEPTION 'Idempotency key conflict: request details do not match original completion';
      END IF;

      -- Already completed via this key: replay without writes.
      IF v_delivery.delivery_status = 'delivered' AND v_order.order_status = 'delivered' THEN
        RETURN QUERY
        SELECT
          v_delivery.id,
          v_order.id,
          v_order.order_reference,
          v_delivery.delivery_status,
          v_order.order_status,
          v_existing_event_id,
          TRUE;
        RETURN;
      END IF;
    END IF;
  END IF;

  v_hash := encode(
    sha256(
      convert_to(
        jsonb_build_object(
          'event_status', 'delivered',
          'notes', COALESCE(v_notes, '')
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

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
    'delivered',
    NULL,
    COALESCE(v_notes, 'Delivery completed'),
    v_admin_id,
    v_now,
    v_idem,
    CASE WHEN v_idem IS NOT NULL THEN v_hash ELSE NULL END
  )
  RETURNING id INTO v_event_id;

  UPDATE public.deliveries d
  SET
    delivery_status = 'delivered',
    delivered_at = v_now,
    notes = COALESCE(v_notes, d.notes)
  WHERE d.id = v_delivery.id;

  -- Atomic order transition via Migration 019 rules.
  PERFORM public.admin_transition_order_status(
    v_order.id,
    'delivered',
    NULL,
    v_notes
  );

  SELECT o.order_status
  INTO v_order.order_status
  FROM public.orders o
  WHERE o.id = v_order.id;

  RETURN QUERY
  SELECT
    v_delivery.id,
    v_order.id,
    v_order.order_reference,
    'delivered'::TEXT,
    v_order.order_status,
    v_event_id,
    FALSE;
END;
$$;

-- =========================================================
-- 8. RPC: admin_cancel_delivery
-- =========================================================

CREATE OR REPLACE FUNCTION public.admin_cancel_delivery(
  p_delivery_id UUID,
  p_reason TEXT,
  p_notes TEXT DEFAULT NULL
)
RETURNS TABLE (
  delivery_id UUID,
  order_id UUID,
  order_reference TEXT,
  delivery_status TEXT,
  order_status TEXT,
  event_id UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id UUID;
  v_admin RECORD;
  v_order_id UUID;
  v_order public.orders;
  v_delivery public.deliveries;
  v_reason TEXT;
  v_notes TEXT;
  v_now TIMESTAMPTZ;
  v_event_id UUID;
BEGIN
  v_admin_id := auth.uid();
  IF v_admin_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to cancel delivery';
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

  IF p_delivery_id IS NULL THEN
    RAISE EXCEPTION 'Delivery ID is required';
  END IF;

  v_reason := NULLIF(btrim(COALESCE(p_reason, '')), '');
  IF v_reason IS NULL OR char_length(v_reason) < 3 THEN
    RAISE EXCEPTION 'A cancellation reason of at least 3 characters is required';
  END IF;
  IF char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'Cancellation reason cannot exceed 500 characters';
  END IF;

  v_notes := NULLIF(btrim(COALESCE(p_notes, '')), '');
  v_now := timezone('utc', now());

  SELECT d.order_id
  INTO v_order_id
  FROM public.deliveries d
  WHERE d.id = p_delivery_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery not found: %', p_delivery_id;
  END IF;

  SELECT *
  INTO v_order
  FROM public.orders o
  WHERE o.id = v_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found for delivery %', p_delivery_id;
  END IF;

  IF v_order.order_status IN ('delivered', 'cancelled') THEN
    RAISE EXCEPTION 'Cannot cancel delivery for a % order', v_order.order_status;
  END IF;

  SELECT *
  INTO v_delivery
  FROM public.deliveries d
  WHERE d.id = p_delivery_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery % could not be locked', p_delivery_id;
  END IF;

  IF v_delivery.delivery_status IN ('delivered', 'cancelled') THEN
    RAISE EXCEPTION 'Delivery in "%" status cannot be cancelled', v_delivery.delivery_status;
  END IF;

  UPDATE public.deliveries d
  SET
    delivery_status = 'cancelled',
    cancelled_at = v_now,
    cancelled_by = v_admin_id,
    cancellation_reason = v_reason,
    notes = COALESCE(v_notes, d.notes)
  WHERE d.id = v_delivery.id;

  INSERT INTO public.delivery_tracking_events (
    delivery_id,
    event_status,
    location,
    description,
    recorded_by,
    occurred_at
  )
  VALUES (
    v_delivery.id,
    'cancelled',
    NULL,
    COALESCE(v_notes, v_reason),
    v_admin_id,
    v_now
  )
  RETURNING id INTO v_event_id;

  RETURN QUERY
  SELECT
    v_delivery.id,
    v_order.id,
    v_order.order_reference,
    'cancelled'::TEXT,
    v_order.order_status,
    v_event_id;
END;
$$;

-- =========================================================
-- 9. RPC: admin_reopen_delivery (recovery for cancelled deliveries)
-- =========================================================

CREATE OR REPLACE FUNCTION public.admin_reopen_delivery(
  p_delivery_id UUID,
  p_reason TEXT,
  p_notes TEXT DEFAULT NULL
)
RETURNS TABLE (
  delivery_id UUID,
  order_id UUID,
  order_reference TEXT,
  delivery_status TEXT,
  order_status TEXT,
  event_id UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id UUID;
  v_admin RECORD;
  v_order_id UUID;
  v_order public.orders;
  v_delivery public.deliveries;
  v_reason TEXT;
  v_notes TEXT;
  v_now TIMESTAMPTZ;
  v_event_id UUID;
BEGIN
  v_admin_id := auth.uid();
  IF v_admin_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to reopen delivery';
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

  IF p_delivery_id IS NULL THEN
    RAISE EXCEPTION 'Delivery ID is required';
  END IF;

  v_reason := NULLIF(btrim(COALESCE(p_reason, '')), '');
  IF v_reason IS NULL OR char_length(v_reason) < 3 THEN
    RAISE EXCEPTION 'A reopen reason of at least 3 characters is required';
  END IF;
  IF char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'Reopen reason cannot exceed 500 characters';
  END IF;

  v_notes := NULLIF(btrim(COALESCE(p_notes, '')), '');
  v_now := timezone('utc', now());

  SELECT d.order_id
  INTO v_order_id
  FROM public.deliveries d
  WHERE d.id = p_delivery_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery not found: %', p_delivery_id;
  END IF;

  SELECT *
  INTO v_order
  FROM public.orders o
  WHERE o.id = v_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found for delivery %', p_delivery_id;
  END IF;

  IF v_order.order_status IN ('delivered', 'cancelled') THEN
    RAISE EXCEPTION 'Cannot reopen delivery for a % order', v_order.order_status;
  END IF;

  SELECT *
  INTO v_delivery
  FROM public.deliveries d
  WHERE d.id = p_delivery_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery % could not be locked', p_delivery_id;
  END IF;

  IF v_delivery.delivery_status <> 'cancelled' THEN
    RAISE EXCEPTION 'Only cancelled deliveries can be reopened (current: %)', v_delivery.delivery_status;
  END IF;

  UPDATE public.deliveries d
  SET
    delivery_status = 'pending_assignment',
    cancelled_at = NULL,
    cancelled_by = NULL,
    cancellation_reason = NULL,
    notes = COALESCE(v_notes, d.notes)
  WHERE d.id = v_delivery.id;

  INSERT INTO public.delivery_tracking_events (
    delivery_id,
    event_status,
    location,
    description,
    recorded_by,
    occurred_at
  )
  VALUES (
    v_delivery.id,
    'pending_assignment',
    NULL,
    COALESCE(v_notes, v_reason),
    v_admin_id,
    v_now
  )
  RETURNING id INTO v_event_id;

  RETURN QUERY
  SELECT
    v_delivery.id,
    v_order.id,
    v_order.order_reference,
    'pending_assignment'::TEXT,
    v_order.order_status,
    v_event_id;
END;
$$;

-- =========================================================
-- 10. GRANTS + OWNERSHIP
-- =========================================================

REVOKE ALL ON FUNCTION public.admin_assign_delivery(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_record_delivery_event(UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_complete_delivery(UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_cancel_delivery(UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_reopen_delivery(UUID, TEXT, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_assign_delivery(UUID, TEXT, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_record_delivery_event(UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_complete_delivery(UUID, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_cancel_delivery(UUID, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_reopen_delivery(UUID, TEXT, TEXT) TO authenticated, service_role;

-- Trigger functions: revoke from untrusted roles (they fire via triggers, not direct calls).
REVOKE ALL ON FUNCTION public.prevent_delivery_tracking_events_mutation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_delivery_tracking_events_insert() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_deliveries_direct_write() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.prevent_delivery_tracking_events_mutation() TO service_role;
GRANT EXECUTE ON FUNCTION public.guard_delivery_tracking_events_insert() TO service_role;
GRANT EXECUTE ON FUNCTION public.guard_deliveries_direct_write() TO service_role;

-- Set ownership to postgres so SECURITY DEFINER RPCs run as postgres and pass insert guards.
ALTER FUNCTION public.admin_assign_delivery(UUID, TEXT, TEXT, TEXT) OWNER TO postgres;
ALTER FUNCTION public.admin_record_delivery_event(UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, TEXT) OWNER TO postgres;
ALTER FUNCTION public.admin_complete_delivery(UUID, TEXT, TEXT) OWNER TO postgres;
ALTER FUNCTION public.admin_cancel_delivery(UUID, TEXT, TEXT) OWNER TO postgres;
ALTER FUNCTION public.admin_reopen_delivery(UUID, TEXT, TEXT) OWNER TO postgres;

-- Trigger helper functions owned by postgres for consistent execution.
ALTER FUNCTION public.prevent_delivery_tracking_events_mutation() OWNER TO postgres;
ALTER FUNCTION public.guard_delivery_tracking_events_insert() OWNER TO postgres;
ALTER FUNCTION public.guard_deliveries_direct_write() OWNER TO postgres;
