-- 026_secure_notification_creation.sql
-- Secure, event-specific notification creation functions and idempotency protection.
-- No generic notification-creation RPC is exposed to authenticated users.
-- Each function derives recipients from database relationships and enforces authorization.

-- =========================================================
-- 1. IDEMPOTENCY COLUMN AND CONSTRAINT
-- =========================================================

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS chk_notifications_idempotency_key_valid;
ALTER TABLE public.notifications
  ADD CONSTRAINT chk_notifications_idempotency_key_valid
  CHECK (
    idempotency_key IS NULL
    OR (
      char_length(btrim(idempotency_key)) BETWEEN 1 AND 200
      AND idempotency_key = btrim(idempotency_key)
    )
  );

-- Unique index allows multiple NULL values (existing rows remain valid).
CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_idempotency_key
  ON public.notifications (idempotency_key);

-- =========================================================
-- 2. INTERNAL INSERT HELPER (not exposed to authenticated/anon)
-- =========================================================
-- SECURITY DEFINER, owned by postgres. Only event-specific functions (which also
-- run as postgres) may call it. It validates input and performs idempotent insert.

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

  IF v_new_id IS NULL THEN
    SELECT n.id INTO v_existing_id
    FROM public.notifications n
    WHERE n.idempotency_key = btrim(p_idempotency_key);
    RETURN v_existing_id;
  END IF;

  RETURN v_new_id;
END;
$$;

REVOKE ALL ON FUNCTION public._insert_notification(UUID, TEXT, TEXT, TEXT, TEXT, UUID, JSONB, TEXT) FROM PUBLIC, anon, authenticated, service_role;

-- =========================================================
-- 3. EVENT-SPECIFIC NOTIFICATION FUNCTIONS
-- =========================================================
-- Authorization is enforced inside each function. Recipients are derived from DB rows.
-- Metadata contains only safe identifiers (order_id, payment_id, product_id, etc.).

-- 3.1 Order created -> customer
CREATE OR REPLACE FUNCTION public.notify_order_created(p_order_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_customer_id UUID;
  v_order_ref TEXT;
BEGIN
  IF p_order_id IS NULL THEN
    RAISE EXCEPTION 'order id is required';
  END IF;

  SELECT o.customer_id, o.order_reference
    INTO v_customer_id, v_order_ref
  FROM public.orders o
  WHERE o.id = p_order_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order_id;
  END IF;

  IF NOT (
        COALESCE(auth.role(), '') = 'service_role'
        OR public.is_admin()
        OR auth.uid() = v_customer_id
      ) THEN
    RAISE EXCEPTION 'Not authorized to notify for order %', p_order_id;
  END IF;

  RETURN public._insert_notification(
    v_customer_id,
    'new_order',
    'Order placed',
    'Your order ' || v_order_ref || ' has been placed successfully.',
    'order',
    p_order_id,
    jsonb_build_object('order_id', p_order_id, 'order_reference', v_order_ref),
    'order_created:' || p_order_id::text
  );
END;
$$;

-- 3.2 Order status changed -> customer (meaningful statuses only)
CREATE OR REPLACE FUNCTION public.notify_order_status_changed(p_order_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_customer_id UUID;
  v_order_ref TEXT;
  v_status TEXT;
  v_title TEXT;
  v_body TEXT;
BEGIN
  IF p_order_id IS NULL THEN
    RAISE EXCEPTION 'order id is required';
  END IF;

  SELECT o.customer_id, o.order_reference, o.order_status
    INTO v_customer_id, v_order_ref, v_status
  FROM public.orders o
  WHERE o.id = p_order_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order_id;
  END IF;

  IF NOT (
        COALESCE(auth.role(), '') = 'service_role'
        OR public.is_admin()
      ) THEN
    RAISE EXCEPTION 'Not authorized to notify for order %', p_order_id;
  END IF;

  IF v_status = 'processing' THEN
    v_title := 'Order processing';
    v_body := 'Your order ' || v_order_ref || ' is now being processed.';
  ELSIF v_status = 'shipped' THEN
    v_title := 'Order shipped';
    v_body := 'Your order ' || v_order_ref || ' has been shipped.';
  ELSIF v_status = 'delivered' THEN
    v_title := 'Order delivered';
    v_body := 'Your order ' || v_order_ref || ' has been delivered.';
  ELSIF v_status = 'cancelled' THEN
    v_title := 'Order cancelled';
    v_body := 'Your order ' || v_order_ref || ' has been cancelled.';
  ELSE
    RETURN NULL;
  END IF;

  RETURN public._insert_notification(
    v_customer_id,
    'order_status_changed',
    v_title,
    v_body,
    'order',
    p_order_id,
    jsonb_build_object('order_id', p_order_id, 'order_reference', v_order_ref, 'status', v_status),
    'order_status_changed:' || p_order_id::text || ':' || v_status
  );
END;
$$;

-- 3.3 Payment succeeded -> customer
CREATE OR REPLACE FUNCTION public.notify_payment_succeeded(p_payment_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_customer_id UUID;
  v_order_id UUID;
  v_order_ref TEXT;
  v_tx_ref TEXT;
BEGIN
  IF p_payment_id IS NULL THEN
    RAISE EXCEPTION 'payment id is required';
  END IF;

  SELECT p.customer_id, p.order_id, o.order_reference, p.tx_ref
    INTO v_customer_id, v_order_id, v_order_ref, v_tx_ref
  FROM public.payments p
  JOIN public.orders o ON o.id = p.order_id
  WHERE p.id = p_payment_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment not found: %', p_payment_id;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.payments p WHERE p.id = p_payment_id AND p.payment_status = 'succeeded') THEN
    RAISE EXCEPTION 'Payment is not succeeded: %', p_payment_id;
  END IF;

  IF NOT (
        COALESCE(auth.role(), '') = 'service_role'
        OR public.is_admin()
      ) THEN
    RAISE EXCEPTION 'Not authorized to notify for payment %', p_payment_id;
  END IF;

  RETURN public._insert_notification(
    v_customer_id,
    'payment_succeeded',
    'Payment successful',
    'Payment for order ' || v_order_ref || ' was successful.',
    'payment',
    p_payment_id,
    jsonb_build_object('payment_id', p_payment_id, 'order_id', v_order_id, 'order_reference', v_order_ref, 'tx_ref', v_tx_ref),
    'payment_succeeded:' || p_payment_id::text
  );
END;
$$;

-- 3.4 Payment failed -> customer
CREATE OR REPLACE FUNCTION public.notify_payment_failed(p_payment_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_customer_id UUID;
  v_order_id UUID;
  v_order_ref TEXT;
  v_tx_ref TEXT;
BEGIN
  IF p_payment_id IS NULL THEN
    RAISE EXCEPTION 'payment id is required';
  END IF;

  SELECT p.customer_id, p.order_id, o.order_reference, p.tx_ref
    INTO v_customer_id, v_order_id, v_order_ref, v_tx_ref
  FROM public.payments p
  JOIN public.orders o ON o.id = p.order_id
  WHERE p.id = p_payment_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment not found: %', p_payment_id;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.payments p WHERE p.id = p_payment_id AND p.payment_status = 'failed') THEN
    RAISE EXCEPTION 'Payment is not failed: %', p_payment_id;
  END IF;

  IF NOT (
        COALESCE(auth.role(), '') = 'service_role'
        OR public.is_admin()
      ) THEN
    RAISE EXCEPTION 'Not authorized to notify for payment %', p_payment_id;
  END IF;

  RETURN public._insert_notification(
    v_customer_id,
    'payment_failed',
    'Payment failed',
    'Payment for order ' || v_order_ref || ' failed. Please try again.',
    'payment',
    p_payment_id,
    jsonb_build_object('payment_id', p_payment_id, 'order_id', v_order_id, 'order_reference', v_order_ref, 'tx_ref', v_tx_ref),
    'payment_failed:' || p_payment_id::text
  );
END;
$$;

-- 3.5 Refund review required -> customer
CREATE OR REPLACE FUNCTION public.notify_refund_review(p_payment_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_customer_id UUID;
  v_order_id UUID;
  v_order_ref TEXT;
  v_tx_ref TEXT;
BEGIN
  IF p_payment_id IS NULL THEN
    RAISE EXCEPTION 'payment id is required';
  END IF;

  SELECT p.customer_id, p.order_id, o.order_reference, p.tx_ref
    INTO v_customer_id, v_order_id, v_order_ref, v_tx_ref
  FROM public.payments p
  JOIN public.orders o ON o.id = p.order_id
  WHERE p.id = p_payment_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment not found: %', p_payment_id;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.payments p WHERE p.id = p_payment_id AND p.requires_refund_review = TRUE) THEN
    RAISE EXCEPTION 'Payment does not require refund review: %', p_payment_id;
  END IF;

  IF NOT (
        COALESCE(auth.role(), '') = 'service_role'
        OR public.is_admin()
      ) THEN
    RAISE EXCEPTION 'Not authorized to notify for payment %', p_payment_id;
  END IF;

  RETURN public._insert_notification(
    v_customer_id,
    'system',
    'Refund review required',
    'A refund review is required for order ' || v_order_ref || '.',
    'payment',
    p_payment_id,
    jsonb_build_object('payment_id', p_payment_id, 'order_id', v_order_id, 'order_reference', v_order_ref, 'tx_ref', v_tx_ref, 'event', 'refund_review'),
    'refund_review:' || p_payment_id::text
  );
END;
$$;

-- 3.6 New order received -> each artisan with items (after payment)
CREATE OR REPLACE FUNCTION public.notify_order_paid_to_artisans(p_order_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_order_ref TEXT;
  v_order_status TEXT;
  v_artisan_profile_id UUID;
  v_user_id UUID;
  v_count INTEGER := 0;
BEGIN
  IF p_order_id IS NULL THEN
    RAISE EXCEPTION 'order id is required';
  END IF;

  SELECT o.order_reference, o.order_status
    INTO v_order_ref, v_order_status
  FROM public.orders o
  WHERE o.id = p_order_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order_id;
  END IF;

  IF v_order_status = 'cancelled' THEN
    RAISE EXCEPTION 'Order is cancelled and cannot generate artisan notifications: %', p_order_id;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.payments p
    WHERE p.order_id = p_order_id
      AND p.payment_status = 'succeeded'
      AND p.is_server_verified = TRUE
  ) THEN
    RAISE EXCEPTION 'Order has no verified successful payment: %', p_order_id;
  END IF;

  IF NOT (
        COALESCE(auth.role(), '') = 'service_role'
        OR public.is_admin()
      ) THEN
    RAISE EXCEPTION 'Not authorized to notify for order %', p_order_id;
  END IF;

  FOR v_artisan_profile_id, v_user_id IN
    SELECT DISTINCT oi.artisan_profile_id, ap.user_id
    FROM public.order_items oi
    JOIN public.artisan_profiles ap ON ap.id = oi.artisan_profile_id
    WHERE oi.order_id = p_order_id
  LOOP
    PERFORM public._insert_notification(
      v_user_id,
      'new_order',
      'New order received',
      'A new order ' || v_order_ref || ' has been paid and is ready for fulfillment.',
      'order',
      p_order_id,
      jsonb_build_object('order_id', p_order_id, 'order_reference', v_order_ref, 'artisan_profile_id', v_artisan_profile_id),
      'new_order_received:' || p_order_id::text || ':' || v_artisan_profile_id::text
    );
    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

-- 3.7 Fulfillment transition -> customer
CREATE OR REPLACE FUNCTION public.notify_fulfillment_transition(p_fulfillment_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_customer_id UUID;
  v_order_ref TEXT;
  v_order_item_id UUID;
  v_status TEXT;
  v_artisan_profile_id UUID;
  v_artisan_user_id UUID;
  v_type TEXT;
  v_title TEXT;
  v_body TEXT;
  v_key_token TEXT;
BEGIN
  IF p_fulfillment_id IS NULL THEN
    RAISE EXCEPTION 'fulfillment id is required';
  END IF;

  SELECT oif.fulfillment_status, oif.order_item_id, oif.artisan_profile_id, o.customer_id, o.order_reference
    INTO v_status, v_order_item_id, v_artisan_profile_id, v_customer_id, v_order_ref
  FROM public.order_item_fulfillments oif
  JOIN public.orders o ON o.id = oif.order_id
  WHERE oif.id = p_fulfillment_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fulfillment not found: %', p_fulfillment_id;
  END IF;

  SELECT ap.user_id INTO v_artisan_user_id
  FROM public.artisan_profiles ap
  WHERE ap.id = v_artisan_profile_id;

  IF NOT (
        COALESCE(auth.role(), '') = 'service_role'
        OR public.is_admin()
        OR auth.uid() = v_artisan_user_id
      ) THEN
    RAISE EXCEPTION 'Not authorized to notify for fulfillment %', p_fulfillment_id;
  END IF;

  IF v_status = 'accepted' THEN
    v_type := 'fulfillment_accepted';
    v_title := 'Fulfillment accepted';
    v_body := 'An artisan accepted fulfillment for order ' || v_order_ref || '.';
    v_key_token := 'accepted';
  ELSIF v_status = 'preparing' THEN
    v_type := 'fulfillment_preparing';
    v_title := 'Fulfillment preparing';
    v_body := 'An artisan is preparing your order ' || v_order_ref || '.';
    v_key_token := 'preparing';
  ELSIF v_status = 'ready_for_shipment' THEN
    v_type := 'fulfillment_ready_for_shipment';
    v_title := 'Ready for shipment';
    v_body := 'Your order ' || v_order_ref || ' is ready for shipment.';
    v_key_token := 'ready_for_shipment';
  ELSIF v_status = 'rejected' THEN
    v_type := 'fulfillment_rejected';
    v_title := 'Fulfillment rejected';
    v_body := 'An artisan could not fulfill part of order ' || v_order_ref || '.';
    v_key_token := 'rejected';
  ELSIF v_status = 'cancelled' THEN
    v_type := 'fulfillment_cancelled';
    v_title := 'Fulfillment cancelled';
    v_body := 'Fulfillment for order ' || v_order_ref || ' was cancelled.';
    v_key_token := 'cancelled';
  ELSE
    RETURN NULL;
  END IF;

  RETURN public._insert_notification(
    v_customer_id,
    v_type,
    v_title,
    v_body,
    'order_item',
    v_order_item_id,
    jsonb_build_object('fulfillment_id', p_fulfillment_id, 'order_item_id', v_order_item_id, 'order_id', (SELECT order_id FROM public.order_item_fulfillments WHERE id = p_fulfillment_id), 'status', v_status),
    'fulfillment_' || v_key_token || ':' || p_fulfillment_id::text
  );
END;
$$;

-- 3.8 Artisan verification decision -> artisan
CREATE OR REPLACE FUNCTION public.notify_artisan_verification_decision(p_profile_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id UUID;
  v_review_id UUID;
  v_decision TEXT;
  v_round INTEGER;
  v_type TEXT;
  v_title TEXT;
  v_body TEXT;
  v_key_token TEXT;
BEGIN
  IF p_profile_id IS NULL THEN
    RAISE EXCEPTION 'profile id is required';
  END IF;

  SELECT ap.user_id INTO v_user_id
  FROM public.artisan_profiles ap
  WHERE ap.id = p_profile_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Artisan profile not found: %', p_profile_id;
  END IF;

  IF NOT (
        COALESCE(auth.role(), '') = 'service_role'
        OR public.is_admin()
      ) THEN
    RAISE EXCEPTION 'Not authorized to notify for profile %', p_profile_id;
  END IF;

  SELECT r.id, r.decision, r.submission_round
    INTO v_review_id, v_decision, v_round
  FROM public.artisan_verification_reviews r
  WHERE r.artisan_profile_id = p_profile_id
  ORDER BY r.created_at DESC
  LIMIT 1;

  IF v_review_id IS NULL THEN
    RETURN NULL;
  END IF;

  IF v_decision = 'approved' THEN
    v_type := 'artisan_verified';
    v_title := 'Verification approved';
    v_body := 'Your artisan verification has been approved.';
    v_key_token := 'verified';
  ELSIF v_decision = 'rejected' THEN
    v_type := 'artisan_rejected';
    v_title := 'Verification rejected';
    v_body := 'Your artisan verification was rejected. Please review feedback.';
    v_key_token := 'rejected';
  ELSIF v_decision = 'suspended' THEN
    v_type := 'artisan_suspended';
    v_title := 'Verification suspended';
    v_body := 'Your artisan verification has been suspended.';
    v_key_token := 'suspended';
  ELSIF v_decision = 'reopened_pending' THEN
    v_type := 'system';
    v_title := 'Verification reopened';
    v_body := 'Your artisan verification has been reopened for review.';
    v_key_token := 'reopened';
  ELSE
    RETURN NULL;
  END IF;

  RETURN public._insert_notification(
    v_user_id,
    v_type,
    v_title,
    v_body,
    'artisan_profile',
    p_profile_id,
    jsonb_build_object('artisan_profile_id', p_profile_id, 'review_id', v_review_id, 'submission_round', v_round, 'decision', v_decision),
    'artisan_' || v_key_token || ':' || p_profile_id::text || ':' || v_review_id::text
  );
END;
$$;

-- 3.9 Product moderation decision -> artisan
CREATE OR REPLACE FUNCTION public.notify_product_moderation_decision(p_product_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id UUID;
  v_product_name TEXT;
  v_status TEXT;
  v_updated_at TIMESTAMPTZ;
  v_type TEXT;
  v_title TEXT;
  v_body TEXT;
  v_key_token TEXT;
BEGIN
  IF p_product_id IS NULL THEN
    RAISE EXCEPTION 'product id is required';
  END IF;

  SELECT ap.user_id, pr.name, pr.status, pr.updated_at
    INTO v_user_id, v_product_name, v_status, v_updated_at
  FROM public.products pr
  JOIN public.artisan_profiles ap ON ap.id = pr.artisan_profile_id
  WHERE pr.id = p_product_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found: %', p_product_id;
  END IF;

  IF NOT (
        COALESCE(auth.role(), '') = 'service_role'
        OR public.is_admin()
      ) THEN
    RAISE EXCEPTION 'Not authorized to notify for product %', p_product_id;
  END IF;

  IF v_status = 'published' THEN
    v_type := 'product_approved';
    v_title := 'Product approved';
    v_body := 'Your product ' || v_product_name || ' has been approved.';
    v_key_token := 'approved';
  ELSIF v_status = 'rejected' THEN
    v_type := 'product_rejected';
    v_title := 'Product rejected';
    v_body := 'Your product ' || v_product_name || ' was rejected. Please review feedback.';
    v_key_token := 'rejected';
  ELSE
    RETURN NULL;
  END IF;

  RETURN public._insert_notification(
    v_user_id,
    v_type,
    v_title,
    v_body,
    'product',
    p_product_id,
    jsonb_build_object('product_id', p_product_id, 'product_name', v_product_name, 'status', v_status),
    'product_' || v_key_token || ':' || p_product_id::text || ':' || v_updated_at::text
  );
END;
$$;

-- 3.10 Delivery milestone -> customer (meaningful milestones only)
CREATE OR REPLACE FUNCTION public.notify_delivery_milestone(p_delivery_id UUID, p_milestone TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_customer_id UUID;
  v_order_ref TEXT;
  v_delivery_status TEXT;
  v_milestone TEXT;
  v_title TEXT;
  v_body TEXT;
  v_assignment_event_id UUID;
  v_idempotency_key TEXT;
BEGIN
  IF p_delivery_id IS NULL THEN
    RAISE EXCEPTION 'delivery id is required';
  END IF;

  v_milestone := lower(btrim(COALESCE(p_milestone, '')));
  IF v_milestone NOT IN ('assigned', 'dispatched', 'out_for_delivery', 'delivered', 'cancelled', 'reopened') THEN
    RAISE EXCEPTION 'Unsupported delivery milestone: %', COALESCE(p_milestone, '<null>');
  END IF;

  SELECT o.customer_id, o.order_reference, d.delivery_status
    INTO v_customer_id, v_order_ref, v_delivery_status
  FROM public.deliveries d
  JOIN public.orders o ON o.id = d.order_id
  WHERE d.id = p_delivery_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery not found: %', p_delivery_id;
  END IF;

  IF NOT (
        COALESCE(auth.role(), '') = 'service_role'
        OR public.is_admin()
      ) THEN
    RAISE EXCEPTION 'Not authorized to notify for delivery %', p_delivery_id;
  END IF;

  -- Validate milestone matches current delivery status.
  IF v_milestone = 'assigned' AND v_delivery_status <> 'assigned' THEN
    RAISE EXCEPTION 'Delivery is not assigned: %', p_delivery_id;
  END IF;
  IF v_milestone = 'dispatched' AND v_delivery_status NOT IN ('picked_up', 'in_transit') THEN
    RAISE EXCEPTION 'Delivery is not dispatched: %', p_delivery_id;
  END IF;
  IF v_milestone = 'out_for_delivery' AND v_delivery_status <> 'out_for_delivery' THEN
    RAISE EXCEPTION 'Delivery is not out for delivery: %', p_delivery_id;
  END IF;
  IF v_milestone = 'delivered' AND v_delivery_status <> 'delivered' THEN
    RAISE EXCEPTION 'Delivery is not delivered: %', p_delivery_id;
  END IF;
  IF v_milestone = 'cancelled' AND v_delivery_status <> 'cancelled' THEN
    RAISE EXCEPTION 'Delivery is not cancelled: %', p_delivery_id;
  END IF;
  IF v_milestone = 'reopened' THEN
    IF v_delivery_status <> 'pending_assignment' THEN
      RAISE EXCEPTION 'Delivery is not reopened: %', p_delivery_id;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.delivery_tracking_events e
      WHERE e.delivery_id = p_delivery_id AND e.event_status = 'cancelled'
    ) THEN
      RAISE EXCEPTION 'Delivery was not previously cancelled: %', p_delivery_id;
    END IF;
  END IF;

  -- Resolve a real assignment lifecycle identifier for reassignment-safe idempotency.
  IF v_milestone = 'assigned' THEN
    SELECT e.id INTO v_assignment_event_id
    FROM public.delivery_tracking_events e
    WHERE e.delivery_id = p_delivery_id
      AND e.event_status = 'assigned'
    ORDER BY e.created_at DESC, e.id DESC
    LIMIT 1;
    IF v_assignment_event_id IS NULL THEN
      RAISE EXCEPTION 'No assignment event found for delivery: %', p_delivery_id;
    END IF;
  END IF;

  IF v_milestone = 'assigned' THEN
    v_idempotency_key := 'delivery_assigned:' || p_delivery_id::text || ':' || v_assignment_event_id::text;
  ELSE
    v_idempotency_key := 'delivery_' || v_milestone || ':' || p_delivery_id::text;
  END IF;

  IF v_milestone = 'assigned' THEN
    v_title := 'Delivery assigned';
    v_body := 'A delivery partner has been assigned for order ' || v_order_ref || '.';
  ELSIF v_milestone = 'dispatched' THEN
    v_title := 'Order dispatched';
    v_body := 'Your order ' || v_order_ref || ' has been dispatched.';
  ELSIF v_milestone = 'out_for_delivery' THEN
    v_title := 'Out for delivery';
    v_body := 'Your order ' || v_order_ref || ' is out for delivery.';
  ELSIF v_milestone = 'delivered' THEN
    v_title := 'Order delivered';
    v_body := 'Your order ' || v_order_ref || ' has been delivered.';
  ELSIF v_milestone = 'cancelled' THEN
    v_title := 'Delivery cancelled';
    v_body := 'Delivery for order ' || v_order_ref || ' was cancelled.';
  ELSE
    v_title := 'Delivery updated';
    v_body := 'Delivery for order ' || v_order_ref || ' has been reopened.';
  END IF;

  RETURN public._insert_notification(
    v_customer_id,
    'system',
    v_title,
    v_body,
    'delivery',
    p_delivery_id,
    jsonb_build_object('delivery_id', p_delivery_id, 'order_reference', v_order_ref, 'milestone', v_milestone),
    v_idempotency_key
  );
END;
$$;

-- =========================================================
-- 4. GRANTS
-- =========================================================

-- Event functions: callable by authenticated and service_role. Authorization enforced inside.
REVOKE ALL ON FUNCTION public.notify_order_created(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.notify_order_created(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.notify_order_status_changed(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.notify_order_status_changed(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.notify_payment_succeeded(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.notify_payment_succeeded(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.notify_payment_failed(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.notify_payment_failed(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.notify_refund_review(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.notify_refund_review(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.notify_order_paid_to_artisans(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.notify_order_paid_to_artisans(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.notify_fulfillment_transition(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.notify_fulfillment_transition(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.notify_artisan_verification_decision(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.notify_artisan_verification_decision(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.notify_product_moderation_decision(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.notify_product_moderation_decision(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.notify_delivery_milestone(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.notify_delivery_milestone(UUID, TEXT) TO authenticated, service_role;
-- =========================================================
-- 5. GUARANTEE FUNCTION OWNERSHIP (SECURITY DEFINER)
-- =========================================================
-- Explicitly establish postgres ownership so SECURITY DEFINER functions
-- can never be created under an untrusted owner.

ALTER FUNCTION public._insert_notification(UUID, TEXT, TEXT, TEXT, TEXT, UUID, JSONB, TEXT) OWNER TO postgres;
ALTER FUNCTION public.notify_order_created(UUID) OWNER TO postgres;
ALTER FUNCTION public.notify_order_status_changed(UUID) OWNER TO postgres;
ALTER FUNCTION public.notify_payment_succeeded(UUID) OWNER TO postgres;
ALTER FUNCTION public.notify_payment_failed(UUID) OWNER TO postgres;
ALTER FUNCTION public.notify_refund_review(UUID) OWNER TO postgres;
ALTER FUNCTION public.notify_order_paid_to_artisans(UUID) OWNER TO postgres;
ALTER FUNCTION public.notify_fulfillment_transition(UUID) OWNER TO postgres;
ALTER FUNCTION public.notify_artisan_verification_decision(UUID) OWNER TO postgres;
ALTER FUNCTION public.notify_product_moderation_decision(UUID) OWNER TO postgres;
ALTER FUNCTION public.notify_delivery_milestone(UUID, TEXT) OWNER TO postgres;
