-- 023_artisan_order_item_fulfillment.sql
-- Additive database foundation for per-order-item artisan fulfillment.
-- Preserves existing order, payment, delivery, and admin cancellation behavior.

-- =========================================================
-- 1. RELATIONSHIP INTEGRITY SUPPORT ON ORDER_ITEMS
-- =========================================================

ALTER TABLE public.order_items
  ADD CONSTRAINT uq_order_items_order_id_id
    UNIQUE (order_id, id);

ALTER TABLE public.order_items
  ADD CONSTRAINT uq_order_items_artisan_profile_id_id
    UNIQUE (artisan_profile_id, id);

-- =========================================================
-- 2. PER-ORDER-ITEM FULFILLMENT TABLE
-- =========================================================

CREATE TABLE IF NOT EXISTS public.order_item_fulfillments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL,
  order_item_id UUID NOT NULL,
  artisan_profile_id UUID NOT NULL,
  fulfillment_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (
      fulfillment_status IN (
        'pending',
        'accepted',
        'preparing',
        'ready_for_shipment',
        'rejected',
        'cancelled',
        'fulfilled'
      )
    ),
  accepted_at TIMESTAMPTZ,
  preparing_at TIMESTAMPTZ,
  ready_at TIMESTAMPTZ,
  rejected_at TIMESTAMPTZ,
  rejection_reason TEXT,
  cancelled_at TIMESTAMPTZ,
  cancellation_reason TEXT,
  fulfilled_at TIMESTAMPTZ,
  stock_restored_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT fk_order_item_fulfillments_order_item
    FOREIGN KEY (order_id, order_item_id)
    REFERENCES public.order_items (order_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_order_item_fulfillments_artisan_item
    FOREIGN KEY (artisan_profile_id, order_item_id)
    REFERENCES public.order_items (artisan_profile_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT uq_order_item_fulfillments_order_item_id
    UNIQUE (order_item_id),
  CONSTRAINT uq_order_item_fulfillments_id_order_artisan
    UNIQUE (id, order_id, artisan_profile_id),
  CONSTRAINT chk_order_item_fulfillments_rejected_reason
    CHECK (
      fulfillment_status <> 'rejected'
      OR (
        rejection_reason IS NOT NULL
        AND char_length(btrim(rejection_reason)) BETWEEN 3 AND 500
      )
    ),
  CONSTRAINT chk_order_item_fulfillments_cancelled_reason
    CHECK (
      fulfillment_status <> 'cancelled'
      OR (
        cancellation_reason IS NOT NULL
        AND char_length(btrim(cancellation_reason)) BETWEEN 3 AND 500
      )
    ),
  CONSTRAINT chk_order_item_fulfillments_stock_restored_state
    CHECK (
      stock_restored_at IS NULL
      OR fulfillment_status IN ('rejected', 'cancelled')
    )
);

DROP TRIGGER IF EXISTS trg_order_item_fulfillments_set_updated_at
  ON public.order_item_fulfillments;
CREATE TRIGGER trg_order_item_fulfillments_set_updated_at
  BEFORE UPDATE ON public.order_item_fulfillments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_order_item_fulfillments_artisan_created
  ON public.order_item_fulfillments (artisan_profile_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_order_item_fulfillments_order_artisan_created
  ON public.order_item_fulfillments (order_id, artisan_profile_id, created_at ASC, id ASC);

CREATE INDEX IF NOT EXISTS idx_order_item_fulfillments_order_status
  ON public.order_item_fulfillments (order_id, fulfillment_status);

CREATE INDEX IF NOT EXISTS idx_order_item_fulfillments_status_created
  ON public.order_item_fulfillments (fulfillment_status, created_at DESC);

-- =========================================================
-- 3. FULFILLMENT EVENT TABLE
-- =========================================================

CREATE TABLE IF NOT EXISTS public.order_item_fulfillment_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fulfillment_id UUID NOT NULL,
  order_id UUID NOT NULL,
  artisan_profile_id UUID NOT NULL,
  previous_status TEXT
    CHECK (
      previous_status IS NULL
      OR previous_status IN (
        'pending',
        'accepted',
        'preparing',
        'ready_for_shipment',
        'rejected',
        'cancelled',
        'fulfilled'
      )
    ),
  new_status TEXT NOT NULL
    CHECK (
      new_status IN (
        'pending',
        'accepted',
        'preparing',
        'ready_for_shipment',
        'rejected',
        'cancelled',
        'fulfilled'
      )
    ),
  action_type TEXT NOT NULL
    CHECK (
      action_type IN (
        'backfill',
        'accept',
        'reject',
        'prepare',
        'ready',
        'cancel',
        'fulfill'
      )
    ),
  reason TEXT,
  notes TEXT,
  actor_user_id UUID NOT NULL REFERENCES public.users (id) ON DELETE RESTRICT,
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT fk_order_item_fulfillment_events_fulfillment_scope
    FOREIGN KEY (fulfillment_id, order_id, artisan_profile_id)
    REFERENCES public.order_item_fulfillments (id, order_id, artisan_profile_id)
    ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_order_item_fulfillment_events_fulfillment_key
  ON public.order_item_fulfillment_events (fulfillment_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_order_item_fulfillment_events_fulfillment_created
  ON public.order_item_fulfillment_events (fulfillment_id, created_at ASC, id ASC);

CREATE INDEX IF NOT EXISTS idx_order_item_fulfillment_events_order_created
  ON public.order_item_fulfillment_events (order_id, created_at ASC, id ASC);

CREATE OR REPLACE FUNCTION public.prevent_order_item_fulfillment_events_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'order_item_fulfillment_events is append-only and cannot be modified or deleted';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_order_item_fulfillment_events_mutation
  ON public.order_item_fulfillment_events;
CREATE TRIGGER trg_prevent_order_item_fulfillment_events_mutation
  BEFORE UPDATE OR DELETE ON public.order_item_fulfillment_events
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_order_item_fulfillment_events_mutation();

CREATE OR REPLACE FUNCTION public.guard_order_item_fulfillment_events_insert()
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
    RAISE EXCEPTION 'order_item_fulfillment_events inserts are only allowed through trusted backend RPCs';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_order_item_fulfillment_events_insert
  ON public.order_item_fulfillment_events;
CREATE TRIGGER trg_guard_order_item_fulfillment_events_insert
  BEFORE INSERT ON public.order_item_fulfillment_events
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_order_item_fulfillment_events_insert();

-- =========================================================
-- 4. AUTOMATIC FULFILLMENT CREATION FOR FUTURE ORDER ITEMS
-- =========================================================

CREATE OR REPLACE FUNCTION public.create_order_item_fulfillment_on_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.order_item_fulfillments (
    order_id,
    order_item_id,
    artisan_profile_id,
    fulfillment_status
  )
  VALUES (
    NEW.order_id,
    NEW.id,
    NEW.artisan_profile_id,
    'pending'
  )
  ON CONFLICT (order_item_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_order_items_create_fulfillment
  ON public.order_items;
CREATE TRIGGER trg_order_items_create_fulfillment
  AFTER INSERT ON public.order_items
  FOR EACH ROW
  EXECUTE FUNCTION public.create_order_item_fulfillment_on_insert();

-- =========================================================
-- 5. BACKFILL EXISTING ORDER ITEMS
-- =========================================================

INSERT INTO public.order_item_fulfillments (
  order_id,
  order_item_id,
  artisan_profile_id,
  fulfillment_status,
  accepted_at,
  ready_at,
  fulfilled_at,
  cancelled_at,
  cancellation_reason,
  stock_restored_at,
  created_at,
  updated_at
)
SELECT
  oi.order_id,
  oi.id,
  oi.artisan_profile_id,
  CASE o.order_status
    WHEN 'pending' THEN 'pending'
    WHEN 'confirmed' THEN 'pending'
    WHEN 'processing' THEN 'accepted'
    WHEN 'shipped' THEN 'ready_for_shipment'
    WHEN 'delivered' THEN 'fulfilled'
    WHEN 'cancelled' THEN 'cancelled'
    ELSE 'pending'
  END AS fulfillment_status,
  CASE WHEN o.order_status = 'processing' THEN timezone('utc', now()) ELSE NULL END AS accepted_at,
  CASE WHEN o.order_status = 'shipped' THEN timezone('utc', now()) ELSE NULL END AS ready_at,
  CASE WHEN o.order_status = 'delivered' THEN COALESCE(o.updated_at, timezone('utc', now())) ELSE NULL END AS fulfilled_at,
  CASE WHEN o.order_status = 'cancelled' THEN COALESCE(o.cancelled_at, timezone('utc', now())) ELSE NULL END AS cancelled_at,
  CASE WHEN o.order_status = 'cancelled' THEN 'Order cancelled' ELSE NULL END AS cancellation_reason,
  CASE WHEN o.order_status = 'cancelled' THEN COALESCE(o.stock_restored_at, timezone('utc', now())) ELSE NULL END AS stock_restored_at,
  oi.created_at,
  oi.created_at
FROM public.order_items oi
JOIN public.orders o ON o.id = oi.order_id
WHERE NOT EXISTS (
  SELECT 1
  FROM public.order_item_fulfillments f
  WHERE f.order_item_id = oi.id
);

-- =========================================================
-- 6. RLS
-- =========================================================

ALTER TABLE public.order_item_fulfillments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_item_fulfillment_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS order_item_fulfillments_select_artisan_or_admin
  ON public.order_item_fulfillments;
CREATE POLICY order_item_fulfillments_select_artisan_or_admin
  ON public.order_item_fulfillments
  FOR SELECT
  USING (
    artisan_profile_id = public.current_artisan_profile_id()
    OR public.is_admin()
  );

DROP POLICY IF EXISTS order_item_fulfillment_events_select_artisan_or_admin
  ON public.order_item_fulfillment_events;
CREATE POLICY order_item_fulfillment_events_select_artisan_or_admin
  ON public.order_item_fulfillment_events
  FOR SELECT
  USING (
    artisan_profile_id = public.current_artisan_profile_id()
    OR public.is_admin()
  );

DROP POLICY IF EXISTS order_item_fulfillment_events_insert_trusted_only
  ON public.order_item_fulfillment_events;
CREATE POLICY order_item_fulfillment_events_insert_trusted_only
  ON public.order_item_fulfillment_events
  FOR INSERT
  WITH CHECK (FALSE);

-- =========================================================
-- 7. GRANTS
-- =========================================================

REVOKE ALL ON TABLE public.order_item_fulfillments FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.order_item_fulfillment_events FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.order_item_fulfillments TO authenticated;
GRANT SELECT ON TABLE public.order_item_fulfillment_events TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.order_item_fulfillments TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.order_item_fulfillment_events TO service_role;

-- =========================================================
-- 8. UPDATE ADMIN CANCELLATION TO SYNCHRONIZE FULFILLMENT
-- =========================================================

CREATE OR REPLACE FUNCTION public.admin_transition_order_status(
  p_order_id UUID,
  p_target_status TEXT,
  p_reason TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS TABLE (
  order_id UUID,
  order_reference TEXT,
  previous_status TEXT,
  order_status TEXT,
  stock_restored_at TIMESTAMPTZ,
  cancellation_reason TEXT,
  cancelled_at TIMESTAMPTZ,
  refund_review_flagged BOOLEAN,
  history_id UUID,
  updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id UUID;
  v_admin RECORD;
  v_target_status TEXT;
  v_reason TEXT;
  v_notes TEXT;
  v_order public.orders;
  v_prev_status TEXT;
  v_action_type TEXT;
  v_now TIMESTAMPTZ;
  v_has_verified_payment BOOLEAN := FALSE;
  v_paid_payment public.payments;
  v_refund_review_flagged BOOLEAN := FALSE;
  v_item RECORD;
  v_variant public.product_variants;
  v_item_count INTEGER := 0;
  v_history_id UUID;
  v_fulfillment_status TEXT;
  v_fulfillment_stock_restored_at TIMESTAMPTZ;
  v_fulfillment_cancelled_at TIMESTAMPTZ;
BEGIN
  v_admin_id := auth.uid();
  IF v_admin_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to update order status';
  END IF;

  SELECT u.id, u.role, u.account_status
  INTO v_admin
  FROM public.users u
  WHERE u.id = v_admin_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Authenticated administrator profile does not exist';
  END IF;

  IF v_admin.account_status <> 'active' THEN
    RAISE EXCEPTION 'Account is % and cannot manage orders', v_admin.account_status;
  END IF;

  IF v_admin.role <> 'admin' THEN
    RAISE EXCEPTION 'Only administrator accounts can manage order status';
  END IF;

  IF p_order_id IS NULL THEN
    RAISE EXCEPTION 'Order ID is required';
  END IF;

  v_target_status := lower(btrim(COALESCE(p_target_status, '')));
  IF v_target_status NOT IN ('processing', 'shipped', 'delivered', 'cancelled') THEN
    RAISE EXCEPTION 'Unsupported admin target order status: %', COALESCE(p_target_status, '<null>');
  END IF;

  v_reason := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_notes := NULLIF(btrim(COALESCE(p_notes, '')), '');

  IF v_notes IS NOT NULL AND char_length(v_notes) > 500 THEN
    RAISE EXCEPTION 'Order status notes cannot exceed 500 characters';
  END IF;

  SELECT *
  INTO v_order
  FROM public.orders o
  WHERE o.id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order_id;
  END IF;

  v_prev_status := v_order.order_status;
  v_now := timezone('utc', now());

  IF v_prev_status IN ('delivered', 'cancelled') THEN
    RAISE EXCEPTION 'Orders in "%" status cannot transition further', v_prev_status;
  END IF;

  IF v_target_status = 'cancelled' THEN
    IF v_prev_status = 'shipped' THEN
      RAISE EXCEPTION 'Shipped orders cannot be cancelled directly; use a return or failed-delivery workflow';
    END IF;

    IF v_prev_status NOT IN ('pending', 'confirmed', 'processing') THEN
      RAISE EXCEPTION 'Order in "%" status cannot be cancelled', v_prev_status;
    END IF;

    IF v_reason IS NULL OR char_length(v_reason) < 3 THEN
      RAISE EXCEPTION 'A cancellation reason of at least 3 characters is required';
    END IF;

    IF char_length(v_reason) > 500 THEN
      RAISE EXCEPTION 'Cancellation reason cannot exceed 500 characters';
    END IF;

    IF v_order.stock_restored_at IS NOT NULL THEN
      RAISE EXCEPTION 'Stock has already been restored for order %', v_order.order_reference;
    END IF;

    v_action_type := 'cancel';

    SELECT *
    INTO v_paid_payment
    FROM public.payments p
    WHERE p.order_id = v_order.id
      AND p.payment_status = 'succeeded'
    FOR UPDATE;

    FOR v_item IN
      SELECT
        oi.id,
        oi.product_id,
        oi.product_variant_id,
        oi.quantity
      FROM public.order_items oi
      WHERE oi.order_id = v_order.id
      ORDER BY oi.product_variant_id ASC, oi.id ASC
      FOR UPDATE
    LOOP
      v_item_count := v_item_count + 1;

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

      SELECT f.fulfillment_status, f.stock_restored_at
      INTO v_fulfillment_status, v_fulfillment_stock_restored_at
      FROM public.order_item_fulfillments f
      WHERE f.order_item_id = v_item.id
      FOR UPDATE;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Fulfillment not found for order item %', v_item.id;
      END IF;

      IF v_fulfillment_stock_restored_at IS NULL THEN
        UPDATE public.product_variants pv
        SET stock_quantity = pv.stock_quantity + v_item.quantity
        WHERE pv.id = v_variant.id;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'Failed to restore stock for variant %', v_variant.id;
        END IF;
      END IF;

      v_fulfillment_cancelled_at := COALESCE(v_fulfillment_stock_restored_at, v_now);

      IF v_fulfillment_status = 'rejected' THEN
        UPDATE public.order_item_fulfillments f
        SET
          stock_restored_at = COALESCE(f.stock_restored_at, v_now),
          updated_at = v_now
        WHERE f.order_item_id = v_item.id;
      ELSE
        UPDATE public.order_item_fulfillments f
        SET
          fulfillment_status = 'cancelled',
          cancelled_at = COALESCE(f.cancelled_at, v_now),
          cancellation_reason = COALESCE(f.cancellation_reason, v_reason),
          stock_restored_at = COALESCE(f.stock_restored_at, v_now),
          updated_at = v_now
        WHERE f.order_item_id = v_item.id;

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
          created_at
        )
        SELECT
          f.id,
          v_order.id,
          f.artisan_profile_id,
          v_fulfillment_status,
          'cancelled',
          'cancel',
          v_reason,
          v_notes,
          v_admin_id,
          v_now
        FROM public.order_item_fulfillments f
        WHERE f.order_item_id = v_item.id;
      END IF;
    END LOOP;

    IF v_item_count = 0 THEN
      RAISE EXCEPTION 'Cannot restore stock: order % has no line items', v_order.order_reference;
    END IF;

    UPDATE public.orders o
    SET
      order_status = 'cancelled',
      cancellation_reason = v_reason,
      cancelled_at = COALESCE(o.cancelled_at, v_now),
      stock_restored_at = v_now
    WHERE o.id = v_order.id
    RETURNING * INTO v_order;

    IF v_paid_payment.id IS NOT NULL THEN
      IF v_paid_payment.is_server_verified IS NOT TRUE OR v_paid_payment.verified_at IS NULL THEN
        RAISE EXCEPTION 'Inconsistent succeeded payment % lacks server verification', v_paid_payment.id;
      END IF;

      UPDATE public.payments p
      SET
        requires_refund_review = TRUE,
        refund_review_reason = COALESCE(
          NULLIF(btrim(p.refund_review_reason), ''),
          'Order cancelled by administrator after verified payment: ' || v_reason
        ),
        refund_review_flagged_at = COALESCE(p.refund_review_flagged_at, v_now)
      WHERE p.id = v_paid_payment.id;

      v_refund_review_flagged := TRUE;
    END IF;
  ELSE
    IF v_prev_status = 'pending' THEN
      RAISE EXCEPTION 'Unpaid pending orders cannot enter fulfillment (current status: pending)';
    END IF;

    SELECT EXISTS (
      SELECT 1
      FROM public.payments p
      WHERE p.order_id = v_order.id
        AND p.payment_status = 'succeeded'
        AND p.is_server_verified = TRUE
    )
    INTO v_has_verified_payment;

    IF NOT v_has_verified_payment THEN
      RAISE EXCEPTION 'Order % cannot enter or advance fulfillment without a server-verified succeeded payment',
        v_order.order_reference;
    END IF;

    IF v_prev_status = 'confirmed' AND v_target_status = 'processing' THEN
      v_action_type := 'process';
    ELSIF v_prev_status = 'processing' AND v_target_status = 'shipped' THEN
      v_action_type := 'ship';
    ELSIF v_prev_status = 'shipped' AND v_target_status = 'delivered' THEN
      v_action_type := 'deliver';
    ELSE
      RAISE EXCEPTION 'Invalid order status transition from "%" to "%"', v_prev_status, v_target_status;
    END IF;

    UPDATE public.orders o
    SET order_status = v_target_status
    WHERE o.id = v_order.id
    RETURNING * INTO v_order;
  END IF;

  INSERT INTO public.order_status_history (
    order_id,
    previous_status,
    new_status,
    action_type,
    reason,
    notes,
    admin_id,
    created_at
  )
  VALUES (
    v_order.id,
    v_prev_status,
    v_order.order_status,
    v_action_type,
    v_reason,
    v_notes,
    v_admin_id,
    v_now
  )
  RETURNING id INTO v_history_id;

  RETURN QUERY
  SELECT
    v_order.id,
    v_order.order_reference,
    v_prev_status,
    v_order.order_status,
    v_order.stock_restored_at,
    v_order.cancellation_reason,
    v_order.cancelled_at,
    v_refund_review_flagged,
    v_history_id,
    v_order.updated_at;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_transition_order_status(UUID, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_transition_order_status(UUID, TEXT, TEXT, TEXT)
  TO authenticated, service_role;