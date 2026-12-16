-- 005_payment_and_delivery_schema.sql
-- Payment attempts (with trusted server-verification guard) and delivery tracking.

-- 18. Payments (supports multiple attempts per order; status separate from order_status)
CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  provider TEXT NOT NULL DEFAULT 'chapa'
    CHECK (provider IN ('chapa', 'manual_planned', 'other')),
  tx_ref TEXT NOT NULL UNIQUE,
  provider_reference TEXT,
  amount_etb NUMERIC(12, 2) NOT NULL CHECK (amount_etb > 0),
  currency CHAR(3) NOT NULL DEFAULT 'ETB' CHECK (currency = 'ETB'),
  payment_status TEXT NOT NULL DEFAULT 'initiated'
    CHECK (payment_status IN ('initiated', 'pending', 'succeeded', 'failed', 'cancelled', 'refunded')),
  is_server_verified BOOLEAN NOT NULL DEFAULT FALSE,
  verified_at TIMESTAMPTZ,
  failure_reason TEXT,
  raw_verification_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT chk_payment_succeeded_requires_server_verification
    CHECK (
      payment_status <> 'succeeded'
      OR (is_server_verified = TRUE AND verified_at IS NOT NULL)
    )
);

-- Allow multiple failed/cancelled attempts per order, but at most one succeeded payment
CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_one_succeeded_per_order
  ON public.payments (order_id)
  WHERE payment_status = 'succeeded';

DROP TRIGGER IF EXISTS trg_payments_set_updated_at ON public.payments;
CREATE TRIGGER trg_payments_set_updated_at
  BEFORE UPDATE ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 19. Deliveries (one delivery record per order; partner optional until integrated)
CREATE TABLE IF NOT EXISTS public.deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE RESTRICT,
  delivery_partner TEXT,
  tracking_number TEXT UNIQUE,
  delivery_status TEXT NOT NULL DEFAULT 'pending_assignment'
    CHECK (delivery_status IN (
      'pending_assignment',
      'assigned',
      'picked_up',
      'in_transit',
      'out_for_delivery',
      'delivered',
      'failed_attempt',
      'cancelled'
    )),
  estimated_fee_etb NUMERIC(12, 2)
    CHECK (estimated_fee_etb IS NULL OR estimated_fee_etb >= 0),
  dispatched_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

DROP TRIGGER IF EXISTS trg_deliveries_set_updated_at ON public.deliveries;
CREATE TRIGGER trg_deliveries_set_updated_at
  BEFORE UPDATE ON public.deliveries
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 20. Delivery tracking events history
CREATE TABLE IF NOT EXISTS public.delivery_tracking_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_id UUID NOT NULL REFERENCES public.deliveries(id) ON DELETE CASCADE,
  event_status TEXT NOT NULL
    CHECK (event_status IN (
      'pending_assignment',
      'assigned',
      'picked_up',
      'in_transit',
      'out_for_delivery',
      'delivered',
      'failed_attempt',
      'cancelled'
    )),
  location TEXT,
  description TEXT NOT NULL CHECK (char_length(btrim(description)) >= 1),
  recorded_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);
