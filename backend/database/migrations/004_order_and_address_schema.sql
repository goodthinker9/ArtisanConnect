-- 004_order_and_address_schema.sql
-- Saved customer addresses, orders, immutable order item snapshots,
-- delivery address snapshots, and transactional cart-to-order creation.

-- 14. Saved customer addresses
CREATE TABLE IF NOT EXISTS public.addresses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  label TEXT,
  recipient_name TEXT NOT NULL CHECK (char_length(btrim(recipient_name)) >= 2),
  phone_number TEXT NOT NULL CHECK (phone_number ~ '^\+?[0-9\s()-]{9,20}$'),
  region TEXT NOT NULL CHECK (char_length(btrim(region)) >= 2),
  city TEXT NOT NULL CHECK (char_length(btrim(city)) >= 2),
  street_address TEXT NOT NULL CHECK (char_length(btrim(street_address)) >= 5),
  delivery_instructions TEXT,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_addresses_one_default_per_user
  ON public.addresses (user_id)
  WHERE is_default = TRUE;

DROP TRIGGER IF EXISTS trg_addresses_set_updated_at ON public.addresses;
CREATE TRIGGER trg_addresses_set_updated_at
  BEFORE UPDATE ON public.addresses
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Order reference sequence
CREATE SEQUENCE IF NOT EXISTS public.order_reference_seq START 1001;

CREATE OR REPLACE FUNCTION public.generate_order_reference()
RETURNS TEXT
LANGUAGE plpgsql
AS $$
DECLARE
  v_seq BIGINT;
BEGIN
  v_seq := nextval('public.order_reference_seq');
  RETURN 'AC-' || to_char(timezone('utc', now()), 'YYYY') || '-' || lpad(v_seq::text, 6, '0');
END;
$$;

-- 15. Orders
CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_reference TEXT NOT NULL UNIQUE DEFAULT public.generate_order_reference(),
  customer_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  order_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (order_status IN ('pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled')),
  subtotal_etb NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (subtotal_etb >= 0),
  delivery_fee_etb NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (delivery_fee_etb >= 0),
  total_etb NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (total_etb >= 0),
  total_quantity INTEGER NOT NULL DEFAULT 0 CHECK (total_quantity >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'ETB' CHECK (currency = 'ETB'),
  cancellation_reason TEXT,
  cancelled_at TIMESTAMPTZ,
  placed_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT chk_orders_total_equals_subtotal_plus_fee
    CHECK (total_etb = subtotal_etb + delivery_fee_etb)
);

DROP TRIGGER IF EXISTS trg_orders_set_updated_at ON public.orders;
CREATE TRIGGER trg_orders_set_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 16. Order items (immutable product, variation, and ETB price snapshots)
CREATE TABLE IF NOT EXISTS public.order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  product_variant_id UUID NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  artisan_profile_id UUID NOT NULL REFERENCES public.artisan_profiles(id) ON DELETE RESTRICT,
  product_name_snapshot TEXT NOT NULL CHECK (char_length(btrim(product_name_snapshot)) >= 1),
  artisan_name_snapshot TEXT NOT NULL CHECK (char_length(btrim(artisan_name_snapshot)) >= 1),
  variant_title_snapshot TEXT NOT NULL CHECK (char_length(btrim(variant_title_snapshot)) >= 1),
  selected_variations_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price_etb NUMERIC(12, 2) NOT NULL CHECK (unit_price_etb >= 0),
  line_total_etb NUMERIC(12, 2) NOT NULL CHECK (line_total_etb >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT chk_order_items_line_total
    CHECK (line_total_etb = ROUND(unit_price_etb * quantity, 2))
);

-- 17. Order delivery address snapshot (never altered by future edits to addresses)
CREATE TABLE IF NOT EXISTS public.order_addresses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE RESTRICT,
  source_address_id UUID REFERENCES public.addresses(id) ON DELETE SET NULL,
  recipient_name TEXT NOT NULL CHECK (char_length(btrim(recipient_name)) >= 2),
  phone_number TEXT NOT NULL CHECK (phone_number ~ '^\+?[0-9\s()-]{9,20}$'),
  region TEXT NOT NULL CHECK (char_length(btrim(region)) >= 2),
  city TEXT NOT NULL CHECK (char_length(btrim(city)) >= 2),
  street_address TEXT NOT NULL CHECK (char_length(btrim(street_address)) >= 5),
  delivery_instructions TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- Transactional order creation from a customer's active cart:
-- locks product variants, verifies stock & eligibility, snapshots items/address,
-- decrements variant stock, computes ETB totals, and converts the cart atomically.
CREATE OR REPLACE FUNCTION public.create_order_from_cart(
  p_customer_id UUID,
  p_address_id UUID
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cart_id UUID;
  v_address public.addresses;
  v_order public.orders;
  v_item_count INTEGER := 0;
  v_total_qty INTEGER := 0;
  v_subtotal NUMERIC(12, 2) := 0;
  v_row RECORD;
  v_variations JSONB;
BEGIN
  -- 1. Verify customer address belongs to customer
  SELECT * INTO v_address
  FROM public.addresses
  WHERE id = p_address_id AND user_id = p_customer_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery address not found for customer';
  END IF;

  -- 2. Lock customer's active cart
  SELECT id INTO v_cart_id
  FROM public.carts
  WHERE customer_id = p_customer_id AND status = 'active'
  FOR UPDATE;

  IF v_cart_id IS NULL THEN
    RAISE EXCEPTION 'No active cart found for customer';
  END IF;

  -- 3. Create placeholder order row first (totals updated after item snapshots)
  INSERT INTO public.orders (customer_id, order_status, subtotal_etb, delivery_fee_etb, total_etb, total_quantity)
  VALUES (p_customer_id, 'pending', 0, 0, 0, 0)
  RETURNING * INTO v_order;

  -- 4. Snapshot delivery address
  INSERT INTO public.order_addresses (
    order_id,
    source_address_id,
    recipient_name,
    phone_number,
    region,
    city,
    street_address,
    delivery_instructions
  )
  VALUES (
    v_order.id,
    v_address.id,
    v_address.recipient_name,
    v_address.phone_number,
    v_address.region,
    v_address.city,
    v_address.street_address,
    v_address.delivery_instructions
  );

  -- 5. Lock variants in deterministic order to avoid deadlocks and verify stock
  FOR v_row IN
    SELECT
      ci.product_variant_id,
      ci.quantity,
      pv.price_etb,
      pv.stock_quantity,
      pv.is_available,
      pv.title AS variant_title,
      p.id AS product_id,
      p.name AS product_name,
      p.status AS product_status,
      ap.id AS artisan_profile_id,
      ap.business_name AS artisan_name,
      ap.verification_status,
      u.account_status
    FROM public.cart_items ci
    JOIN public.product_variants pv ON pv.id = ci.product_variant_id
    JOIN public.products p ON p.id = pv.product_id
    JOIN public.artisan_profiles ap ON ap.id = p.artisan_profile_id
    JOIN public.users u ON u.id = ap.user_id
    WHERE ci.cart_id = v_cart_id
    ORDER BY pv.id
    FOR UPDATE OF pv
  LOOP
    v_item_count := v_item_count + 1;

    IF v_row.product_status <> 'published'
       OR v_row.verification_status <> 'approved'
       OR v_row.account_status <> 'active'
       OR NOT v_row.is_available THEN
      RAISE EXCEPTION 'Product "%" is no longer available for purchase', v_row.product_name;
    END IF;

    IF v_row.stock_quantity < v_row.quantity THEN
      RAISE EXCEPTION 'Insufficient stock for "%" (requested %, available %)',
        v_row.product_name, v_row.quantity, v_row.stock_quantity;
    END IF;

    SELECT COALESCE(
      jsonb_object_agg(po.name, pov.value),
      '{}'::jsonb
    )
    INTO v_variations
    FROM public.variant_option_values vov
    JOIN public.product_options po ON po.id = vov.option_id
    JOIN public.product_option_values pov ON pov.id = vov.option_value_id
    WHERE vov.variant_id = v_row.product_variant_id;

    INSERT INTO public.order_items (
      order_id,
      product_id,
      product_variant_id,
      artisan_profile_id,
      product_name_snapshot,
      artisan_name_snapshot,
      variant_title_snapshot,
      selected_variations_snapshot,
      quantity,
      unit_price_etb,
      line_total_etb
    )
    VALUES (
      v_order.id,
      v_row.product_id,
      v_row.product_variant_id,
      v_row.artisan_profile_id,
      v_row.product_name,
      v_row.artisan_name,
      v_row.variant_title,
      v_variations,
      v_row.quantity,
      v_row.price_etb,
      ROUND(v_row.price_etb * v_row.quantity, 2)
    );

    UPDATE public.product_variants
    SET stock_quantity = stock_quantity - v_row.quantity
    WHERE id = v_row.product_variant_id;

    v_total_qty := v_total_qty + v_row.quantity;
    v_subtotal := v_subtotal + ROUND(v_row.price_etb * v_row.quantity, 2);
  END LOOP;

  IF v_item_count = 0 THEN
    RAISE EXCEPTION 'Cannot create an order from an empty cart';
  END IF;

  -- 6. Finalize order totals and convert cart
  UPDATE public.orders
  SET
    subtotal_etb = v_subtotal,
    total_etb = v_subtotal + delivery_fee_etb,
    total_quantity = v_total_qty
  WHERE id = v_order.id
  RETURNING * INTO v_order;

  UPDATE public.carts
  SET status = 'converted'
  WHERE id = v_cart_id;

  RETURN v_order;
END;
$$;
