-- 019_admin_order_payment_delivery_management.sql
-- Additive database schema and transactional SECURITY DEFINER RPCs for
-- Admin Phase 8A:
--   1. Append-only public.order_status_history audit table with trigger & RLS.
--   2. public.orders.stock_restored_at idempotency guard for single stock restoration.
--   3. Audit metadata columns & constraints on public.payments for resolved refunds
--      (preserving private raw_verification_payload protection from Migration 018).
--   4. public.admin_transition_order_status(): auth.uid()-derived active-admin RPC
--      enforcing fulfillment transitions, cancellation guards, atomic stock restoration,
--      refund-review flagging, and audit history.
--   5. public.admin_record_payment_refund(): auth.uid()-derived active-admin RPC
--      recording verified external/provider refund completion and resolving review flags.

-- =========================================================
-- 1. APPEND-ONLY ORDER STATUS & AUDIT HISTORY TABLE
-- =========================================================

CREATE TABLE IF NOT EXISTS public.order_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  previous_status TEXT
    CHECK (
      previous_status IS NULL
      OR previous_status IN ('pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled')
    ),
  new_status TEXT NOT NULL
    CHECK (new_status IN ('pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled')),
  action_type TEXT NOT NULL
    CHECK (action_type IN ('process', 'ship', 'deliver', 'cancel', 'refund_recorded')),
  reason TEXT,
  notes TEXT,
  admin_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT chk_order_status_history_cancel_reason
    CHECK (
      action_type <> 'cancel'
      OR (reason IS NOT NULL AND char_length(btrim(reason)) >= 3)
    ),
  CONSTRAINT chk_order_status_history_refund_notes
    CHECK (
      action_type <> 'refund_recorded'
      OR (notes IS NOT NULL AND char_length(btrim(notes)) >= 3)
    )
);

CREATE INDEX IF NOT EXISTS idx_order_status_history_order_created
  ON public.order_status_history (order_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_order_status_history_admin_created
  ON public.order_status_history (admin_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_order_status_history_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'order_status_history is append-only and cannot be modified or deleted';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_order_status_history_mutation
  ON public.order_status_history;
CREATE TRIGGER trg_prevent_order_status_history_mutation
  BEFORE UPDATE OR DELETE ON public.order_status_history
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_order_status_history_mutation();

ALTER TABLE public.order_status_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS order_status_history_select_admin_only
  ON public.order_status_history;
CREATE POLICY order_status_history_select_admin_only
  ON public.order_status_history
  FOR SELECT
  USING (public.is_admin());

-- Direct client INSERTs are denied (no authenticated INSERT grant; policy enforces trusted actor).
DROP POLICY IF EXISTS order_status_history_insert_trusted_only
  ON public.order_status_history;
CREATE POLICY order_status_history_insert_trusted_only
  ON public.order_status_history
  FOR INSERT
  WITH CHECK (FALSE);

REVOKE ALL ON TABLE public.order_status_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.order_status_history TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.order_status_history TO service_role;

-- =========================================================
-- 2. STOCK RESTORATION GUARD ON PUBLIC.ORDERS
-- =========================================================

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS stock_restored_at TIMESTAMPTZ;

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS chk_orders_stock_restored_only_when_cancelled;
ALTER TABLE public.orders
  ADD CONSTRAINT chk_orders_stock_restored_only_when_cancelled
  CHECK (stock_restored_at IS NULL OR order_status = 'cancelled');

-- =========================================================
-- 3. REFUND AUDIT METADATA & CONSTRAINTS ON PUBLIC.PAYMENTS
-- =========================================================

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS refunded_by UUID REFERENCES public.users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS refund_reference TEXT,
  ADD COLUMN IF NOT EXISTS refund_notes TEXT;

ALTER TABLE public.payments
  DROP CONSTRAINT IF EXISTS chk_payments_refund_metadata_consistency;
ALTER TABLE public.payments
  ADD CONSTRAINT chk_payments_refund_metadata_consistency
  CHECK (
    (
      payment_status <> 'refunded'
      AND refunded_at IS NULL
      AND refunded_by IS NULL
      AND refund_reference IS NULL
      AND refund_notes IS NULL
    )
    OR (
      payment_status = 'refunded'
      AND is_server_verified = TRUE
      AND verified_at IS NOT NULL
      AND refunded_at IS NOT NULL
      AND refunded_by IS NOT NULL
      AND refund_reference IS NOT NULL
      AND char_length(btrim(refund_reference)) BETWEEN 3 AND 128
      AND refund_reference = btrim(refund_reference)
      AND refund_notes IS NOT NULL
      AND char_length(btrim(refund_notes)) BETWEEN 3 AND 500
    )
  );

-- Extend allowlisted column-level SELECT on public.payments without ever exposing raw_verification_payload.
GRANT SELECT (
  refunded_at,
  refunded_by,
  refund_reference,
  refund_notes
) ON TABLE public.payments TO authenticated;

-- =========================================================
-- 4. ADMIN ORDER STATUS TRANSITION & CANCELLATION RPC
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
BEGIN
  -- 1. Enforce active administrator identity strictly from auth.uid()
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

  -- 2. Validate parameters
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

  -- 3. Lock order row FIRST to preserve global lock ordering (orders -> payments / variants)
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

  -- 4. Validate permitted transitions and cancellation rules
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

    -- Lock any verified succeeded payment on this order BEFORE locking variants
    SELECT *
    INTO v_paid_payment
    FROM public.payments p
    WHERE p.order_id = v_order.id
      AND p.payment_status = 'succeeded'
    FOR UPDATE;

    -- Lock order items & target variants in deterministic variant ID order and restore stock atomically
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

      UPDATE public.product_variants pv
      SET stock_quantity = pv.stock_quantity + v_item.quantity
      WHERE pv.id = v_variant.id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Failed to restore stock for variant %', v_variant.id;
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
    -- Fulfillment transitions: confirmed -> processing -> shipped -> delivered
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

-- =========================================================
-- 5. ADMIN VERIFIED REFUND RECORDING RPC
-- =========================================================

CREATE OR REPLACE FUNCTION public.admin_record_payment_refund(
  p_payment_id UUID,
  p_refund_reference TEXT,
  p_refund_notes TEXT
)
RETURNS TABLE (
  payment_id UUID,
  order_id UUID,
  order_reference TEXT,
  order_status TEXT,
  tx_ref TEXT,
  payment_status TEXT,
  requires_refund_review BOOLEAN,
  refunded_at TIMESTAMPTZ,
  refunded_by UUID,
  refund_reference TEXT,
  refund_notes TEXT,
  history_id UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id UUID;
  v_admin RECORD;
  v_refund_ref TEXT;
  v_refund_notes TEXT;
  v_lookup_order_id UUID;
  v_order public.orders;
  v_payment public.payments;
  v_now TIMESTAMPTZ;
  v_prior_review_reason TEXT;
  v_combined_notes TEXT;
  v_history_id UUID;
BEGIN
  -- 1. Enforce active administrator identity strictly from auth.uid()
  v_admin_id := auth.uid();
  IF v_admin_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to record a payment refund';
  END IF;

  SELECT u.id, u.role, u.account_status
  INTO v_admin
  FROM public.users u
  WHERE u.id = v_admin_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Authenticated administrator profile does not exist';
  END IF;

  IF v_admin.account_status <> 'active' THEN
    RAISE EXCEPTION 'Account is % and cannot record payment refunds', v_admin.account_status;
  END IF;

  IF v_admin.role <> 'admin' THEN
    RAISE EXCEPTION 'Only administrator accounts can record payment refunds';
  END IF;

  -- 2. Validate refund evidence & notes
  IF p_payment_id IS NULL THEN
    RAISE EXCEPTION 'Payment ID is required';
  END IF;

  v_refund_ref := NULLIF(btrim(COALESCE(p_refund_reference, '')), '');
  IF v_refund_ref IS NULL OR char_length(v_refund_ref) < 3 OR char_length(v_refund_ref) > 128 THEN
    RAISE EXCEPTION 'Refund reference must be between 3 and 128 characters';
  END IF;

  v_refund_notes := NULLIF(btrim(COALESCE(p_refund_notes, '')), '');
  IF v_refund_notes IS NULL OR char_length(v_refund_notes) < 3 OR char_length(v_refund_notes) > 500 THEN
    RAISE EXCEPTION 'Refund notes must be between 3 and 500 characters';
  END IF;

  -- 3. Locate owning order first so lock acquisition is always orders -> payments
  SELECT p.order_id
  INTO v_lookup_order_id
  FROM public.payments p
  WHERE p.id = p_payment_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment not found: %', p_payment_id;
  END IF;

  SELECT *
  INTO v_order
  FROM public.orders o
  WHERE o.id = v_lookup_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found for payment %', p_payment_id;
  END IF;

  SELECT *
  INTO v_payment
  FROM public.payments p
  WHERE p.id = p_payment_id
    AND p.order_id = v_order.id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment % could not be locked', p_payment_id;
  END IF;

  -- 4. Validate refund eligibility
  IF v_payment.payment_status = 'refunded' THEN
    RAISE EXCEPTION 'Payment % has already been refunded', v_payment.tx_ref;
  END IF;

  IF v_payment.payment_status <> 'succeeded' THEN
    RAISE EXCEPTION 'Only server-verified succeeded payments can be refunded (current status: %)',
      v_payment.payment_status;
  END IF;

  IF v_payment.is_server_verified IS NOT TRUE OR v_payment.verified_at IS NULL THEN
    RAISE EXCEPTION 'Unverified payment % cannot be marked as refunded', v_payment.tx_ref;
  END IF;

  IF v_order.order_status <> 'cancelled' THEN
    RAISE EXCEPTION 'Order % must be cancelled before recording a payment refund (current status: %)',
      v_order.order_reference, v_order.order_status;
  END IF;

  v_now := timezone('utc', now());
  v_prior_review_reason := NULLIF(btrim(COALESCE(v_payment.refund_review_reason, '')), '');

  -- Resolve refund_review flags consistently with Migration 018 chk_payments_refund_review_consistency
  -- while preserving prior review context in order_status_history and refund columns.
  UPDATE public.payments p
  SET
    payment_status = 'refunded',
    requires_refund_review = FALSE,
    refund_review_reason = NULL,
    refund_review_flagged_at = NULL,
    refunded_at = v_now,
    refunded_by = v_admin_id,
    refund_reference = v_refund_ref,
    refund_notes = v_refund_notes
  WHERE p.id = v_payment.id
  RETURNING * INTO v_payment;

  v_combined_notes := CASE
    WHEN v_prior_review_reason IS NOT NULL THEN
      'Refund ref: ' || v_refund_ref || ' | Notes: ' || v_refund_notes || ' | Resolved review: ' || v_prior_review_reason
    ELSE
      'Refund ref: ' || v_refund_ref || ' | Notes: ' || v_refund_notes
  END;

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
    v_order.order_status,
    v_order.order_status,
    'refund_recorded',
    'Refund recorded (' || v_refund_ref || ')',
    left(v_combined_notes, 1000),
    v_admin_id,
    v_now
  )
  RETURNING id INTO v_history_id;

  RETURN QUERY
  SELECT
    v_payment.id,
    v_order.id,
    v_order.order_reference,
    v_order.order_status,
    v_payment.tx_ref,
    v_payment.payment_status,
    v_payment.requires_refund_review,
    v_payment.refunded_at,
    v_payment.refunded_by,
    v_payment.refund_reference,
    v_payment.refund_notes,
    v_history_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_record_payment_refund(UUID, TEXT, TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_record_payment_refund(UUID, TEXT, TEXT)
  TO authenticated, service_role;
