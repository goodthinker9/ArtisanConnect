-- 024_artisan_order_item_fulfillment_transition.sql
-- Additive artisan fulfillment transition RPC for per-order-item fulfillment.
-- Preserves existing order, payment, delivery, and admin cancellation behavior.

CREATE OR REPLACE FUNCTION public.artisan_transition_order_item_fulfillment(
  p_order_id UUID,
  p_order_item_id UUID,
  p_target_status TEXT,
  p_reason TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS TABLE (
  fulfillment_id UUID,
  order_id UUID,
  order_item_id UUID,
  previous_status TEXT,
  fulfillment_status TEXT,
  outcome TEXT,
  event_id UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID;
  v_user RECORD;
  v_artisan_profile_id UUID;
  v_target_status TEXT;
  v_reason TEXT;
  v_notes TEXT;
  v_idempotency_key TEXT;
  v_order public.orders;
  v_item public.order_items;
  v_variant public.product_variants;
  v_fulfillment public.order_item_fulfillments;
  v_previous_status TEXT;
  v_action_type TEXT;
  v_now TIMESTAMPTZ;
  v_has_verified_payment BOOLEAN := FALSE;
  v_existing_event_id UUID;
  v_existing_event_status TEXT;
  v_existing_event_action TEXT;
  v_existing_event_previous TEXT;
  v_event_id UUID;
  v_stock_restored BOOLEAN := FALSE;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to transition fulfillment';
  END IF;

  SELECT u.id, u.role, u.account_status
  INTO v_user
  FROM public.users u
  WHERE u.id = v_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Authenticated user profile does not exist';
  END IF;

  IF v_user.account_status <> 'active' THEN
    RAISE EXCEPTION 'Account is % and cannot transition fulfillment', v_user.account_status;
  END IF;

  IF v_user.role <> 'artisan' THEN
    RAISE EXCEPTION 'Only artisan accounts can transition fulfillment';
  END IF;

  SELECT ap.id, ap.verification_status
  INTO v_artisan_profile_id, v_user.role
  FROM public.artisan_profiles ap
  WHERE ap.user_id = v_user_id;

  IF v_artisan_profile_id IS NULL THEN
    RAISE EXCEPTION 'Artisan profile not found';
  END IF;

  IF v_user.role <> 'approved' THEN
    RAISE EXCEPTION 'Artisan profile must be approved to transition fulfillment';
  END IF;

  v_target_status := lower(btrim(COALESCE(p_target_status, '')));
  IF v_target_status NOT IN ('accepted', 'preparing', 'ready_for_shipment', 'rejected') THEN
    RAISE EXCEPTION 'Unsupported fulfillment target status: %', COALESCE(p_target_status, '<null>');
  END IF;

  v_idempotency_key := NULLIF(btrim(COALESCE(p_idempotency_key, '')), '');
  IF v_idempotency_key IS NOT NULL AND char_length(v_idempotency_key) NOT BETWEEN 1 AND 128 THEN
    RAISE EXCEPTION 'Idempotency key must be between 1 and 128 characters';
  END IF;

  v_notes := NULLIF(btrim(COALESCE(p_notes, '')), '');
  IF v_notes IS NOT NULL AND char_length(v_notes) > 500 THEN
    RAISE EXCEPTION 'Notes cannot exceed 500 characters';
  END IF;

  IF v_target_status = 'rejected' THEN
    v_reason := NULLIF(btrim(COALESCE(p_reason, '')), '');
    IF v_reason IS NULL OR char_length(v_reason) < 3 OR char_length(v_reason) > 500 THEN
      RAISE EXCEPTION 'Rejection reason must be between 3 and 500 characters';
    END IF;
  ELSE
    v_reason := NULL;
  END IF;

  CASE v_target_status
    WHEN 'accepted' THEN v_action_type := 'accept';
    WHEN 'preparing' THEN v_action_type := 'prepare';
    WHEN 'ready_for_shipment' THEN v_action_type := 'ready';
    WHEN 'rejected' THEN v_action_type := 'reject';
  END CASE;

  v_now := timezone('utc', now());

  -- Lock the global order first, matching the admin cancellation lock order.
  SELECT *
  INTO v_order
  FROM public.orders o
  WHERE o.id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order_id;
  END IF;

  SELECT *
  INTO v_item
  FROM public.order_items oi
  WHERE oi.id = p_order_item_id
    AND oi.order_id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order item not found: %', p_order_item_id;
  END IF;

  IF v_item.artisan_profile_id IS DISTINCT FROM v_artisan_profile_id THEN
    RAISE EXCEPTION 'Order item not found: %', p_order_item_id;
  END IF;

  -- Lock the variant before the fulfillment row when rejection can restore stock.
  IF v_target_status = 'rejected' THEN
    SELECT *
    INTO v_variant
    FROM public.product_variants pv
    WHERE pv.id = v_item.product_variant_id
    FOR UPDATE;

    IF NOT FOUND
       OR v_variant.product_id IS DISTINCT FROM v_item.product_id
       OR v_item.quantity IS NULL
       OR v_item.quantity <= 0 THEN
      RAISE EXCEPTION 'Cannot restore stock: order item % references missing or invalid variant %',
        v_item.id, v_item.product_variant_id;
    END IF;
  END IF;

  SELECT *
  INTO v_fulfillment
  FROM public.order_item_fulfillments f
  WHERE f.order_item_id = v_item.id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fulfillment not found for order item %', v_item.id;
  END IF;

  IF v_fulfillment.artisan_profile_id IS DISTINCT FROM v_artisan_profile_id
     OR v_fulfillment.order_id IS DISTINCT FROM v_order.id THEN
    RAISE EXCEPTION 'Fulfillment not found for order item %', v_item.id;
  END IF;

  -- A verified succeeded payment must belong to the exact order.
  SELECT EXISTS (
    SELECT 1
    FROM public.payments p
    WHERE p.order_id = v_order.id
      AND p.payment_status = 'succeeded'
      AND p.is_server_verified = TRUE
  )
  INTO v_has_verified_payment;

  IF NOT v_has_verified_payment THEN
    RAISE EXCEPTION 'ORDER_NOT_PAID: order % does not have a server-verified succeeded payment', v_order.id;
  END IF;

  IF v_target_status IN ('accepted', 'rejected')
     AND v_order.order_status <> 'confirmed' THEN
    RAISE EXCEPTION 'ORDER_NOT_ELIGIBLE: order % is not eligible for this fulfillment action', v_order.id;
  END IF;

  IF v_target_status IN ('preparing', 'ready_for_shipment')
     AND v_order.order_status NOT IN ('confirmed', 'processing') THEN
    RAISE EXCEPTION 'ORDER_NOT_ELIGIBLE: order % is not eligible for this fulfillment action', v_order.id;
  END IF;

  v_previous_status := v_fulfillment.fulfillment_status;

  -- Idempotency is checked before any state change or stock restoration.
  IF v_idempotency_key IS NOT NULL THEN
    SELECT e.id, e.new_status, e.action_type, e.previous_status
    INTO v_existing_event_id, v_existing_event_status, v_existing_event_action, v_existing_event_previous
    FROM public.order_item_fulfillment_events e
    WHERE e.fulfillment_id = v_fulfillment.id
      AND e.idempotency_key = v_idempotency_key
    ORDER BY e.created_at ASC, e.id ASC
    LIMIT 1;

    IF FOUND THEN
      IF v_existing_event_status = v_target_status
         AND v_existing_event_action = v_action_type THEN
        fulfillment_id := v_fulfillment.id;
        order_id := v_order.id;
        order_item_id := v_item.id;
        previous_status := COALESCE(v_existing_event_previous, v_previous_status);
        fulfillment_status := v_fulfillment.fulfillment_status;
        outcome := 'transitioned';
        event_id := v_existing_event_id;
        RETURN NEXT;
        RETURN;
      END IF;

      RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: idempotency key % was already used for a different fulfillment action', v_idempotency_key;
    END IF;
  END IF;

  -- Already at the requested status without a matching idempotency event.
  IF v_previous_status = v_target_status THEN
    fulfillment_id := v_fulfillment.id;
    order_id := v_order.id;
    order_item_id := v_item.id;
    previous_status := v_previous_status;
    fulfillment_status := v_fulfillment.fulfillment_status;
    outcome := 'already_' || v_target_status;
    event_id := NULL;
    RETURN NEXT;
    RETURN;
  END IF;

  -- Validate the requested transition.
  IF NOT (
    (v_previous_status = 'pending' AND v_target_status IN ('accepted', 'rejected'))
    OR (v_previous_status = 'accepted' AND v_target_status IN ('preparing', 'rejected'))
    OR (v_previous_status = 'preparing' AND v_target_status = 'ready_for_shipment')
  ) THEN
    RAISE EXCEPTION 'INVALID_FULFILLMENT_TRANSITION: % to % is not allowed', v_previous_status, v_target_status;
  END IF;

  -- Rejecting restores stock exactly once.
  IF v_target_status = 'rejected' AND v_fulfillment.stock_restored_at IS NULL THEN
    UPDATE public.product_variants pv
    SET stock_quantity = pv.stock_quantity + v_item.quantity
    WHERE pv.id = v_variant.id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Failed to restore stock for variant %', v_variant.id;
    END IF;

    v_stock_restored := TRUE;
  END IF;

  UPDATE public.order_item_fulfillments f
  SET
    fulfillment_status = v_target_status,
    accepted_at = CASE
      WHEN v_target_status = 'accepted' THEN COALESCE(f.accepted_at, v_now)
      ELSE f.accepted_at
    END,
    preparing_at = CASE
      WHEN v_target_status = 'preparing' THEN COALESCE(f.preparing_at, v_now)
      ELSE f.preparing_at
    END,
    ready_at = CASE
      WHEN v_target_status = 'ready_for_shipment' THEN COALESCE(f.ready_at, v_now)
      ELSE f.ready_at
    END,
    rejected_at = CASE
      WHEN v_target_status = 'rejected' THEN COALESCE(f.rejected_at, v_now)
      ELSE f.rejected_at
    END,
    rejection_reason = CASE
      WHEN v_target_status = 'rejected' THEN v_reason
      ELSE f.rejection_reason
    END,
    stock_restored_at = CASE
      WHEN v_target_status = 'rejected' THEN COALESCE(f.stock_restored_at, v_now)
      ELSE f.stock_restored_at
    END,
    updated_at = v_now
  WHERE f.id = v_fulfillment.id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Failed to update fulfillment %', v_fulfillment.id;
  END IF;

  INSERT INTO public.order_item_fulfillment_events (
    fulfillment_id,
    order_id,
    artisan_profile_id,
    previous_status,
    new_status,
    action_type,
    reason,
    notes,
    actor_user_id,
    idempotency_key,
    created_at
  )
  VALUES (
    v_fulfillment.id,
    v_order.id,
    v_artisan_profile_id,
    v_previous_status,
    v_target_status,
    v_action_type,
    v_reason,
    v_notes,
    v_user_id,
    v_idempotency_key,
    v_now
  )
  RETURNING id INTO v_event_id;

  fulfillment_id := v_fulfillment.id;
  order_id := v_order.id;
  order_item_id := v_item.id;
  previous_status := v_previous_status;
  fulfillment_status := v_target_status;
  outcome := 'transitioned';
  event_id := v_event_id;
  RETURN NEXT;
  RETURN;
END;
$$;

REVOKE ALL ON FUNCTION public.artisan_transition_order_item_fulfillment(UUID, UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.artisan_transition_order_item_fulfillment(UUID, UUID, TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;