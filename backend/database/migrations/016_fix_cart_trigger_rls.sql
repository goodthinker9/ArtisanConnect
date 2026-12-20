-- 016_fix_cart_trigger_rls.sql
-- Replace the direct public.users lookup inside public.validate_cart_item_availability()
-- with public.is_public_eligible_artisan(p.artisan_profile_id) so authenticated
-- customers inserting/updating cart_items under RLS are not blocked by public.users RLS.

CREATE OR REPLACE FUNCTION public.validate_cart_item_availability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_cart_status TEXT;
  v_stock INTEGER;
  v_is_available BOOLEAN;
  v_product_status TEXT;
  v_category_is_active BOOLEAN;
  v_is_eligible_artisan BOOLEAN;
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
    c.is_active,
    public.is_public_eligible_artisan(p.artisan_profile_id)
  INTO
    v_stock,
    v_is_available,
    v_product_status,
    v_category_is_active,
    v_is_eligible_artisan
  FROM public.product_variants pv
  JOIN public.products p ON p.id = pv.product_id
  JOIN public.categories c ON c.id = p.category_id
  WHERE pv.id = NEW.product_variant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product variant % not found', NEW.product_variant_id;
  END IF;

  IF v_product_status <> 'published'
     OR NOT COALESCE(v_category_is_active, FALSE)
     OR NOT COALESCE(v_is_eligible_artisan, FALSE) THEN
    RAISE EXCEPTION 'This product is not currently available for purchase';
  END IF;

  IF NOT COALESCE(v_is_available, FALSE) OR COALESCE(v_stock, 0) <= 0 THEN
    RAISE EXCEPTION 'Selected variant is out of stock or unavailable';
  END IF;

  IF NEW.quantity IS NULL OR NEW.quantity <= 0 THEN
    RAISE EXCEPTION 'Requested quantity must be positive';
  END IF;

  IF NEW.quantity > v_stock THEN
    RAISE EXCEPTION 'Requested quantity (%) exceeds available stock (%)', NEW.quantity, v_stock;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_cart_item_availability() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.validate_cart_item_availability()
  TO authenticated, service_role;
