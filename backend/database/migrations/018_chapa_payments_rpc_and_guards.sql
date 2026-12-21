-- 018_chapa_payments_rpc_and_guards.sql
-- Additive schema hardening and transactional PostgreSQL RPCs for Chapa API v2 payments:
--   1. Payment initiation idempotency, provider_reference uniqueness, active-attempt exclusion,
--      and cancelled-order late-success refund review tracking on public.payments.
--   2. Column-level protection keeping raw_verification_payload unreadable by anon/authenticated.
--   3. public.initiate_order_payment(UUID, TEXT): auth.uid()-scoped customer payment initiation
--      generating Chapa v2 <= 20-char merchant references (tx_ref) with authoritative DB totals.
--   4. public.record_verified_payment_result(...): service_role-only server-verified payment
--      reconciliation that atomically confirms pending orders, prevents duplicate success,
--      blocks unverified success, and flags late success on cancelled orders for refund review.

-- =========================================================
-- 1. ADDITIVE COLUMNS, CONSTRAINTS & INDEXES ON PAYMENTS
-- =========================================================

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
  ADD COLUMN IF NOT EXISTS requires_refund_review BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS refund_review_reason TEXT,
  ADD COLUMN IF NOT EXISTS refund_review_flagged_at TIMESTAMPTZ;

ALTER TABLE public.payments
  DROP CONSTRAINT IF EXISTS chk_payments_idempotency_key_valid;
ALTER TABLE public.payments
  ADD CONSTRAINT chk_payments_idempotency_key_valid
  CHECK (
    idempotency_key IS NULL
    OR (
      char_length(btrim(idempotency_key)) BETWEEN 1 AND 128
      AND idempotency_key = btrim(idempotency_key)
    )
  );

ALTER TABLE public.payments
  DROP CONSTRAINT IF EXISTS chk_payments_tx_ref_valid;
ALTER TABLE public.payments
  ADD CONSTRAINT chk_payments_tx_ref_valid
  CHECK (
    char_length(btrim(tx_ref)) BETWEEN 1 AND 64
    AND tx_ref = btrim(tx_ref)
    AND tx_ref ~ '^[A-Za-z0-9_-]+$'
  );

ALTER TABLE public.payments
  DROP CONSTRAINT IF EXISTS chk_payments_provider_reference_valid;
ALTER TABLE public.payments
  ADD CONSTRAINT chk_payments_provider_reference_valid
  CHECK (
    provider_reference IS NULL
    OR (
      char_length(btrim(provider_reference)) >= 1
      AND provider_reference = btrim(provider_reference)
    )
  );

ALTER TABLE public.payments
  DROP CONSTRAINT IF EXISTS chk_payments_refund_review_consistency;
ALTER TABLE public.payments
  ADD CONSTRAINT chk_payments_refund_review_consistency
  CHECK (
    (
      requires_refund_review = FALSE
      AND refund_review_flagged_at IS NULL
      AND refund_review_reason IS NULL
    )
    OR (
      requires_refund_review = TRUE
      AND payment_status IN ('succeeded', 'refunded')
      AND is_server_verified = TRUE
      AND verified_at IS NOT NULL
      AND refund_review_flagged_at IS NOT NULL
      AND refund_review_reason IS NOT NULL
      AND char_length(btrim(refund_review_reason)) >= 1
    )
  );

CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_order_idempotency
  ON public.payments (order_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_provider_reference
  ON public.payments (provider_reference)
  WHERE provider_reference IS NOT NULL;

-- At most one in-flight ('initiated' or 'pending') attempt per order at any time.
-- Retries are permitted once prior attempts transition to 'failed' or 'cancelled'.
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_one_active_per_order
  ON public.payments (order_id)
  WHERE payment_status IN ('initiated', 'pending');

-- Protect raw gateway verification payloads from direct SELECT via anon/authenticated.
REVOKE SELECT ON TABLE public.payments FROM PUBLIC, anon, authenticated;
GRANT SELECT (
  id,
  order_id,
  customer_id,
  provider,
  tx_ref,
  provider_reference,
  amount_etb,
  currency,
  payment_status,
  is_server_verified,
  verified_at,
  failure_reason,
  idempotency_key,
  requires_refund_review,
  refund_review_reason,
  refund_review_flagged_at,
  created_at,
  updated_at
) ON TABLE public.payments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.payments TO service_role;

-- =========================================================
-- 2. AUTHENTICATED CUSTOMER PAYMENT INITIATION RPC
-- =========================================================

CREATE OR REPLACE FUNCTION public.initiate_order_payment(
  p_order_id UUID,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS TABLE (
  payment_id UUID,
  order_id UUID,
  order_reference TEXT,
  tx_ref TEXT,
  provider TEXT,
  amount_etb NUMERIC(12, 2),
  amount_minor BIGINT,
  currency TEXT,
  payment_status TEXT,
  idempotency_key TEXT,
  is_replay BOOLEAN,
  customer_full_name TEXT,
  customer_email TEXT,
  customer_phone_number TEXT,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_customer_id UUID;
  v_user RECORD;
  v_idem TEXT;
  v_order public.orders;
  v_existing public.payments;
  v_active public.payments;
  v_created public.payments;
  v_tx_ref TEXT;
  v_attempt INTEGER := 0;
BEGIN
  -- 1. Enforce authenticated active customer identity strictly from auth.uid()
  v_customer_id := auth.uid();
  IF v_customer_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to initiate payment';
  END IF;

  SELECT u.id, u.role, u.account_status, u.full_name, u.email, u.phone_number
  INTO v_user
  FROM public.users u
  WHERE u.id = v_customer_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Authenticated user profile does not exist';
  END IF;

  IF v_user.account_status <> 'active' THEN
    RAISE EXCEPTION 'Account is % and cannot initiate payments', v_user.account_status;
  END IF;

  IF v_user.role <> 'customer' THEN
    RAISE EXCEPTION 'Only customer accounts can initiate order payments';
  END IF;

  -- 2. Validate arguments
  IF p_order_id IS NULL THEN
    RAISE EXCEPTION 'Order ID is required';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    v_idem := btrim(p_idempotency_key);
    IF char_length(v_idem) = 0 OR char_length(v_idem) > 128 THEN
      RAISE EXCEPTION 'Idempotency key must be between 1 and 128 characters';
    END IF;
  ELSE
    v_idem := NULL;
  END IF;

  -- 3. Lock the owning customer's order row to serialize concurrent initiation/verification
  SELECT *
  INTO v_order
  FROM public.orders o
  WHERE o.id = p_order_id
    AND o.customer_id = v_customer_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found for customer';
  END IF;

  -- 4. Validate authoritative order totals, currency, and payment eligibility
  IF btrim(v_order.currency::text) <> 'ETB' THEN
    RAISE EXCEPTION 'Unsupported order currency: %', btrim(v_order.currency::text);
  END IF;

  IF v_order.total_etb IS NULL OR v_order.total_etb <= 0 THEN
    RAISE EXCEPTION 'Order total must be greater than zero';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.payments p
    WHERE p.order_id = v_order.id
      AND p.payment_status = 'succeeded'
  ) THEN
    RAISE EXCEPTION 'Order has already been paid';
  END IF;

  IF v_order.order_status <> 'pending' THEN
    RAISE EXCEPTION 'Order status "%" is not eligible for payment', v_order.order_status;
  END IF;

  -- 5. Replay same payment attempt safely if idempotency_key matches an existing row on this order
  IF v_idem IS NOT NULL THEN
    SELECT *
    INTO v_existing
    FROM public.payments p
    WHERE p.order_id = v_order.id
      AND p.idempotency_key = v_idem;

    IF FOUND THEN
      RETURN QUERY
      SELECT
        v_existing.id,
        v_existing.order_id,
        v_order.order_reference,
        v_existing.tx_ref,
        v_existing.provider,
        v_existing.amount_etb,
        ROUND(v_existing.amount_etb * 100)::BIGINT,
        btrim(v_existing.currency::text),
        v_existing.payment_status,
        v_existing.idempotency_key,
        TRUE,
        v_user.full_name,
        v_user.email,
        v_user.phone_number,
        v_existing.created_at;
      RETURN;
    END IF;
  END IF;

  -- 6. Prevent conflicting concurrent or duplicate active attempts on the same order
  SELECT *
  INTO v_active
  FROM public.payments p
  WHERE p.order_id = v_order.id
    AND p.payment_status IN ('initiated', 'pending')
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'An active payment attempt (%) already exists for this order', v_active.tx_ref;
  END IF;

  -- 7. Generate Chapa API v2-compatible merchant_reference (exact 20 chars: ACP- + 16 hex)
  LOOP
    v_attempt := v_attempt + 1;
    v_tx_ref := 'ACP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16));
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.payments p WHERE p.tx_ref = v_tx_ref
    );
    IF v_attempt >= 10 THEN
      RAISE EXCEPTION 'Failed to generate unique merchant reference';
    END IF;
  END LOOP;

  -- 8. Create initiated payment attempt strictly from PostgreSQL order amount and currency
  INSERT INTO public.payments (
    order_id,
    customer_id,
    provider,
    tx_ref,
    amount_etb,
    currency,
    payment_status,
    is_server_verified,
    idempotency_key,
    requires_refund_review
  )
  VALUES (
    v_order.id,
    v_customer_id,
    'chapa',
    v_tx_ref,
    v_order.total_etb,
    'ETB',
    'initiated',
    FALSE,
    v_idem,
    FALSE
  )
  RETURNING * INTO v_created;

  RETURN QUERY
  SELECT
    v_created.id,
    v_created.order_id,
    v_order.order_reference,
    v_created.tx_ref,
    v_created.provider,
    v_created.amount_etb,
    ROUND(v_created.amount_etb * 100)::BIGINT,
    btrim(v_created.currency::text),
    v_created.payment_status,
    v_created.idempotency_key,
    FALSE,
    v_user.full_name,
    v_user.email,
    v_user.phone_number,
    v_created.created_at;
END;
$$;

REVOKE ALL ON FUNCTION public.initiate_order_payment(UUID, TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.initiate_order_payment(UUID, TEXT)
  TO authenticated, service_role;

-- =========================================================
-- 3. PRIVILEGED SERVER-VERIFIED PAYMENT RECONCILIATION RPC
-- =========================================================

CREATE OR REPLACE FUNCTION public.record_verified_payment_result(
  p_tx_ref TEXT,
  p_verified_status TEXT,
  p_verified_amount_minor BIGINT,
  p_verified_currency TEXT,
  p_provider_reference TEXT DEFAULT NULL,
  p_is_server_verified BOOLEAN DEFAULT FALSE,
  p_verified_at TIMESTAMPTZ DEFAULT NULL,
  p_failure_reason TEXT DEFAULT NULL,
  p_raw_verification_payload JSONB DEFAULT '{}'::jsonb,
  p_expected_order_id UUID DEFAULT NULL
)
RETURNS TABLE (
  payment_id UUID,
  order_id UUID,
  order_reference TEXT,
  order_status TEXT,
  tx_ref TEXT,
  provider_reference TEXT,
  amount_etb NUMERIC(12, 2),
  amount_minor BIGINT,
  currency TEXT,
  payment_status TEXT,
  is_server_verified BOOLEAN,
  verified_at TIMESTAMPTZ,
  requires_refund_review BOOLEAN,
  refund_review_reason TEXT,
  outcome TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tx_ref TEXT;
  v_target_status TEXT;
  v_currency TEXT;
  v_provider_ref TEXT;
  v_failure_reason TEXT;
  v_raw_payload JSONB;
  v_lookup_order_id UUID;
  v_order public.orders;
  v_payment public.payments;
  v_expected_payment_minor BIGINT;
  v_expected_order_minor BIGINT;
  v_effective_verified_at TIMESTAMPTZ;
  v_outcome TEXT;
BEGIN
  -- 1. Validate inputs
  v_tx_ref := NULLIF(btrim(COALESCE(p_tx_ref, '')), '');
  IF v_tx_ref IS NULL THEN
    RAISE EXCEPTION 'Merchant reference (tx_ref) is required';
  END IF;

  v_target_status := lower(btrim(COALESCE(p_verified_status, '')));
  IF v_target_status NOT IN ('pending', 'succeeded', 'failed', 'cancelled') THEN
    RAISE EXCEPTION 'Unsupported verified payment status: %', COALESCE(p_verified_status, '<null>');
  END IF;

  IF p_verified_amount_minor IS NULL OR p_verified_amount_minor <= 0 THEN
    RAISE EXCEPTION 'Verified minor-unit amount must be positive';
  END IF;

  v_currency := upper(btrim(COALESCE(p_verified_currency, '')));
  IF v_currency = '' THEN
    RAISE EXCEPTION 'Verified currency is required';
  END IF;

  v_provider_ref := NULLIF(btrim(COALESCE(p_provider_reference, '')), '');
  v_failure_reason := NULLIF(btrim(COALESCE(p_failure_reason, '')), '');
  v_raw_payload := COALESCE(p_raw_verification_payload, '{}'::jsonb);

  IF jsonb_typeof(v_raw_payload) <> 'object' THEN
    RAISE EXCEPTION 'Raw verification payload must be a JSON object';
  END IF;

  IF v_target_status = 'succeeded' AND COALESCE(p_is_server_verified, FALSE) IS NOT TRUE THEN
    RAISE EXCEPTION 'Unverified payment cannot be marked as succeeded';
  END IF;

  -- 2. Locate owning order without locking first so lock order is ALWAYS orders -> payments
  SELECT p.order_id
  INTO v_lookup_order_id
  FROM public.payments p
  WHERE p.tx_ref = v_tx_ref;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment not found for merchant reference: %', v_tx_ref;
  END IF;

  IF p_expected_order_id IS NOT NULL AND v_lookup_order_id IS DISTINCT FROM p_expected_order_id THEN
    RAISE EXCEPTION 'Payment % does not belong to expected order %', v_tx_ref, p_expected_order_id;
  END IF;

  -- 3. Lock parent order then payment row deterministically
  SELECT *
  INTO v_order
  FROM public.orders o
  WHERE o.id = v_lookup_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found for payment %', v_tx_ref;
  END IF;

  SELECT *
  INTO v_payment
  FROM public.payments p
  WHERE p.tx_ref = v_tx_ref
    AND p.order_id = v_order.id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment % could not be locked for order %', v_tx_ref, v_order.id;
  END IF;

  -- 4. Verify authoritative integer minor-unit amount and currency
  v_expected_payment_minor := ROUND(v_payment.amount_etb * 100)::BIGINT;
  v_expected_order_minor := ROUND(v_order.total_etb * 100)::BIGINT;

  IF v_currency <> upper(btrim(v_payment.currency::text))
     OR v_currency <> upper(btrim(v_order.currency::text)) THEN
    RAISE EXCEPTION 'Currency mismatch for payment %: expected %, received %',
      v_tx_ref, upper(btrim(v_order.currency::text)), v_currency;
  END IF;

  IF p_verified_amount_minor <> v_expected_payment_minor
     OR p_verified_amount_minor <> v_expected_order_minor THEN
    RAISE EXCEPTION 'Verified amount mismatch for payment %: expected % minor units, received %',
      v_tx_ref, v_expected_order_minor, p_verified_amount_minor;
  END IF;

  -- 5. Monotonic & idempotent handling for already-succeeded or refunded payments
  IF v_payment.payment_status = 'succeeded' THEN
    IF v_target_status <> 'succeeded' THEN
      RETURN QUERY
      SELECT
        v_payment.id,
        v_order.id,
        v_order.order_reference,
        v_order.order_status,
        v_payment.tx_ref,
        v_payment.provider_reference,
        v_payment.amount_etb,
        v_expected_payment_minor,
        btrim(v_payment.currency::text),
        v_payment.payment_status,
        v_payment.is_server_verified,
        v_payment.verified_at,
        v_payment.requires_refund_review,
        v_payment.refund_review_reason,
        'preserved_existing_success'::TEXT;
      RETURN;
    END IF;

    IF v_provider_ref IS NOT NULL
       AND v_payment.provider_reference IS NOT NULL
       AND v_provider_ref IS DISTINCT FROM v_payment.provider_reference THEN
      RAISE EXCEPTION 'Provider reference mismatch for already-verified payment %', v_tx_ref;
    END IF;

    v_outcome := CASE
      WHEN v_payment.requires_refund_review THEN 'already_verified_refund_review'
      ELSE 'already_verified'
    END;

    RETURN QUERY
    SELECT
      v_payment.id,
      v_order.id,
      v_order.order_reference,
      v_order.order_status,
      v_payment.tx_ref,
      v_payment.provider_reference,
      v_payment.amount_etb,
      v_expected_payment_minor,
      btrim(v_payment.currency::text),
      v_payment.payment_status,
      v_payment.is_server_verified,
      v_payment.verified_at,
      v_payment.requires_refund_review,
      v_payment.refund_review_reason,
      v_outcome;
    RETURN;
  END IF;

  IF v_payment.payment_status = 'refunded' THEN
    RETURN QUERY
    SELECT
      v_payment.id,
      v_order.id,
      v_order.order_reference,
      v_order.order_status,
      v_payment.tx_ref,
      v_payment.provider_reference,
      v_payment.amount_etb,
      v_expected_payment_minor,
      btrim(v_payment.currency::text),
      v_payment.payment_status,
      v_payment.is_server_verified,
      v_payment.verified_at,
      v_payment.requires_refund_review,
      v_payment.refund_review_reason,
      'already_refunded'::TEXT;
    RETURN;
  END IF;

  -- 6. Handle non-success statuses ('pending', 'failed', 'cancelled') without altering order_status
  IF v_target_status IN ('pending', 'failed', 'cancelled') THEN
    IF v_target_status = 'pending' AND v_payment.payment_status IN ('failed', 'cancelled') THEN
      v_outcome := 'preserved_terminal_status';
    ELSIF v_payment.payment_status = v_target_status THEN
      v_outcome := 'already_' || v_target_status;
    ELSE
      UPDATE public.payments p
      SET
        payment_status = v_target_status,
        provider_reference = COALESCE(v_provider_ref, p.provider_reference),
        failure_reason = CASE
          WHEN v_target_status IN ('failed', 'cancelled')
            THEN COALESCE(v_failure_reason, p.failure_reason)
          ELSE p.failure_reason
        END,
        raw_verification_payload = v_raw_payload
      WHERE p.id = v_payment.id
      RETURNING * INTO v_payment;

      v_outcome := v_target_status;
    END IF;

    RETURN QUERY
    SELECT
      v_payment.id,
      v_order.id,
      v_order.order_reference,
      v_order.order_status,
      v_payment.tx_ref,
      v_payment.provider_reference,
      v_payment.amount_etb,
      v_expected_payment_minor,
      btrim(v_payment.currency::text),
      v_payment.payment_status,
      v_payment.is_server_verified,
      v_payment.verified_at,
      v_payment.requires_refund_review,
      v_payment.refund_review_reason,
      v_outcome;
    RETURN;
  END IF;

  -- 7. Handle verified 'succeeded' result
  IF EXISTS (
    SELECT 1
    FROM public.payments p
    WHERE p.order_id = v_order.id
      AND p.payment_status = 'succeeded'
      AND p.id <> v_payment.id
  ) THEN
    RAISE EXCEPTION 'Order % already has a verified successful payment', v_order.order_reference;
  END IF;

  v_effective_verified_at := COALESCE(p_verified_at, timezone('utc', now()));

  IF v_order.order_status = 'pending' THEN
    UPDATE public.payments p
    SET
      payment_status = 'succeeded',
      is_server_verified = TRUE,
      verified_at = v_effective_verified_at,
      provider_reference = COALESCE(v_provider_ref, p.provider_reference),
      failure_reason = NULL,
      requires_refund_review = FALSE,
      refund_review_reason = NULL,
      refund_review_flagged_at = NULL,
      raw_verification_payload = v_raw_payload
    WHERE p.id = v_payment.id
    RETURNING * INTO v_payment;

    UPDATE public.orders o
    SET order_status = 'confirmed'
    WHERE o.id = v_order.id
      AND o.order_status = 'pending'
    RETURNING * INTO v_order;

    v_outcome := 'confirmed';
  ELSIF v_order.order_status = 'cancelled' THEN
    UPDATE public.payments p
    SET
      payment_status = 'succeeded',
      is_server_verified = TRUE,
      verified_at = v_effective_verified_at,
      provider_reference = COALESCE(v_provider_ref, p.provider_reference),
      failure_reason = NULL,
      requires_refund_review = TRUE,
      refund_review_reason = 'Verified successful payment received after order cancellation',
      refund_review_flagged_at = v_effective_verified_at,
      raw_verification_payload = v_raw_payload
    WHERE p.id = v_payment.id
    RETURNING * INTO v_payment;

    v_outcome := 'flagged_for_refund_review';
  ELSE
    RAISE EXCEPTION 'Cannot confirm payment for order % in status "%"',
      v_order.order_reference, v_order.order_status;
  END IF;

  RETURN QUERY
  SELECT
    v_payment.id,
    v_order.id,
    v_order.order_reference,
    v_order.order_status,
    v_payment.tx_ref,
    v_payment.provider_reference,
    v_payment.amount_etb,
    v_expected_payment_minor,
    btrim(v_payment.currency::text),
    v_payment.payment_status,
    v_payment.is_server_verified,
    v_payment.verified_at,
    v_payment.requires_refund_review,
    v_payment.refund_review_reason,
    v_outcome;
END;
$$;

REVOKE ALL ON FUNCTION public.record_verified_payment_result(
  TEXT, TEXT, BIGINT, TEXT, TEXT, BOOLEAN, TIMESTAMPTZ, TEXT, JSONB, UUID
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_verified_payment_result(
  TEXT, TEXT, BIGINT, TEXT, TEXT, BOOLEAN, TIMESTAMPTZ, TEXT, JSONB, UUID
) TO service_role;
