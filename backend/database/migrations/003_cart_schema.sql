-- 003_cart_schema.sql
-- Active customer carts, cart items, stock/availability checks, and atomic upsert helper.

-- 12. Carts (one active cart per customer)
CREATE TABLE IF NOT EXISTS public.carts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'converted', 'abandoned')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_carts_one_active_per_customer
  ON public.carts (customer_id)
  WHERE status = 'active';

DROP TRIGGER IF EXISTS trg_carts_set_updated_at ON public.carts;
CREATE TRIGGER trg_carts_set_updated_at
  BEFORE UPDATE ON public.carts
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 13. Cart items (one line per variant per cart)
CREATE TABLE IF NOT EXISTS public.cart_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cart_id UUID NOT NULL REFERENCES public.carts(id) ON DELETE CASCADE,
  product_variant_id UUID NOT NULL REFERENCES public.product_variants(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT uq_cart_item_variant UNIQUE (cart_id, product_variant_id)
);

DROP TRIGGER IF EXISTS trg_cart_items_set_updated_at ON public.cart_items;
CREATE TRIGGER trg_cart_items_set_updated_at
  BEFORE UPDATE ON public.cart_items
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Validate product publication, artisan approval, variant availability, and stock
CREATE OR REPLACE FUNCTION public.validate_cart_item_availability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_cart_status TEXT;
  v_stock INTEGER;
  v_is_available BOOLEAN;
  v_product_status TEXT;
  v_artisan_status TEXT;
  v_artisan_account_status TEXT;
BEGIN
  SELECT status INTO v_cart_status
  FROM public.carts
  WHERE id = NEW.cart_id;

  IF v_cart_status IS NULL OR v_cart_status <> 'active' THEN
    RAISE EXCEPTION 'Cart items can only be modified on an active cart (status: %)', v_cart_status;
  END IF;

  SELECT
    pv.stock_quantity,
    pv.is_available,
    p.status,
    ap.verification_status,
    u.account_status
  INTO
    v_stock,
    v_is_available,
    v_product_status,
    v_artisan_status,
    v_artisan_account_status
  FROM public.product_variants pv
  JOIN public.products p ON p.id = pv.product_id
  JOIN public.artisan_profiles ap ON ap.id = p.artisan_profile_id
  JOIN public.users u ON u.id = ap.user_id
  WHERE pv.id = NEW.product_variant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product variant % not found', NEW.product_variant_id;
  END IF;

  IF v_product_status <> 'published' OR v_artisan_status <> 'approved' OR v_artisan_account_status <> 'active' THEN
    RAISE EXCEPTION 'This product is not currently available for purchase';
  END IF;

  IF NOT v_is_available OR v_stock <= 0 THEN
    RAISE EXCEPTION 'Selected variant is out of stock or unavailable';
  END IF;

  IF NEW.quantity > v_stock THEN
    RAISE EXCEPTION 'Requested quantity (%) exceeds available stock (%)', NEW.quantity, v_stock;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_cart_item_availability ON public.cart_items;
CREATE TRIGGER trg_validate_cart_item_availability
  BEFORE INSERT OR UPDATE ON public.cart_items
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_cart_item_availability();

-- Atomic backend helper: get/create active cart and add or increment variant quantity
CREATE OR REPLACE FUNCTION public.upsert_cart_item(
  p_customer_id UUID,
  p_variant_id UUID,
  p_quantity_delta INTEGER
)
RETURNS public.cart_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cart_id UUID;
  v_item public.cart_items;
BEGIN
  IF p_quantity_delta IS NULL OR p_quantity_delta <= 0 THEN
    RAISE EXCEPTION 'Quantity to add must be greater than 0';
  END IF;

  -- Serialize active cart creation per customer
  SELECT id INTO v_cart_id
  FROM public.carts
  WHERE customer_id = p_customer_id AND status = 'active'
  FOR UPDATE;

  IF v_cart_id IS NULL THEN
    INSERT INTO public.carts (customer_id, status)
    VALUES (p_customer_id, 'active')
    ON CONFLICT (customer_id) WHERE status = 'active'
    DO UPDATE SET updated_at = timezone('utc', now())
    RETURNING id INTO v_cart_id;
  END IF;

  INSERT INTO public.cart_items (cart_id, product_variant_id, quantity)
  VALUES (v_cart_id, p_variant_id, p_quantity_delta)
  ON CONFLICT (cart_id, product_variant_id)
  DO UPDATE SET
    quantity = public.cart_items.quantity + EXCLUDED.quantity,
    updated_at = timezone('utc', now())
  RETURNING * INTO v_item;

  RETURN v_item;
END;
$$;
