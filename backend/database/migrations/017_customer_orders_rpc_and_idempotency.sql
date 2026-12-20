-- 017_customer_orders_rpc_and_idempotency.sql
-- Additive schema updates for order idempotency and immutable product image snapshots,
-- plus API-ready transactional RPC public.create_customer_order_from_cart() bound to auth.uid().
-- Preserves legacy public.create_order_from_cart(UUID, UUID) unchanged.

-- 1. Order idempotency & source-cart reference on public.orders
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
  ADD COLUMN IF NOT EXISTS idempotency_request_hash TEXT,
  ADD COLUMN IF NOT EXISTS cart_id UUID REFERENCES public.carts(id) ON DELETE SET NULL;

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS chk_orders_idempotency_key_valid;
ALTER TABLE public.orders
  ADD CONSTRAINT chk_orders_idempotency_key_valid
  CHECK (
    idempotency_key IS NULL
    OR (
      char_length(btrim(idempotency_key)) BETWEEN 1 AND 128
      AND idempotency_key = btrim(idempotency_key)
    )
  );

CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_customer_idempotency
  ON public.orders (customer_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 2. Immutable product primary image URL snapshot on public.order_items
ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS image_url_snapshot TEXT;

-- 3. Authenticated customer checkout RPC supporting saved or inline delivery addresses,
--    idempotency, deterministic variant locking, current server pricing, and image snapshots.
CREATE OR REPLACE FUNCTION public.create_customer_order_from_cart(
  p_address_id UUID DEFAULT NULL,
  p_delivery_address JSONB DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL,
  p_storage_public_base_url TEXT DEFAULT NULL
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_customer_id UUID;
  v_customer_role TEXT;
  v_customer_status TEXT;
  v_idempotency_key TEXT;
  v_storage_base TEXT;
  v_request_hash TEXT;
  v_existing_order public.orders;
  v_active_cart_id UUID;
  v_cart_id UUID;
  v_saved_address public.addresses;
  v_source_address_id UUID := NULL;
  v_recipient_name TEXT;
  v_phone_number TEXT;
  v_region TEXT;
  v_city TEXT;
  v_street_address TEXT;
  v_delivery_instructions TEXT;
  v_extra_keys TEXT[];
  v_order public.orders;
  v_item_count INTEGER := 0;
  v_total_qty INTEGER := 0;
  v_subtotal NUMERIC(12, 2) := 0;
  v_line_total NUMERIC(12, 2);
  v_row RECORD;
  v_variations JSONB;
  v_image_url TEXT;
BEGIN
  -- 1. Enforce authenticated active customer identity strictly from auth.uid()
  v_customer_id := auth.uid();
  IF v_customer_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to create an order';
  END IF;

  SELECT u.role, u.account_status
  INTO v_customer_role, v_customer_status
  FROM public.users u
  WHERE u.id = v_customer_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Authenticated user profile does not exist';
  END IF;

  IF v_customer_status <> 'active' THEN
    RAISE EXCEPTION 'Account is % and cannot place orders', v_customer_status;
  END IF;

  IF v_customer_role <> 'customer' THEN
    RAISE EXCEPTION 'Only customer accounts can place orders';
  END IF;

  -- 2. Validate optional idempotency key and optional storage base URL
  IF p_idempotency_key IS NOT NULL THEN
    v_idempotency_key := btrim(p_idempotency_key);
    IF char_length(v_idempotency_key) = 0 OR char_length(v_idempotency_key) > 128 THEN
      RAISE EXCEPTION 'Idempotency key must be between 1 and 128 characters';
    END IF;
  ELSE
    v_idempotency_key := NULL;
  END IF;

  IF p_storage_public_base_url IS NOT NULL AND btrim(p_storage_public_base_url) <> '' THEN
    v_storage_base := rtrim(btrim(p_storage_public_base_url), '/');
    IF v_storage_base !~* '^https?://[^/\s]+/storage/v1/object/public$' THEN
      RAISE EXCEPTION 'Invalid storage public base URL';
    END IF;
  ELSE
    v_storage_base := NULL;
  END IF;

  -- 3. Validate exclusive address mode and compute canonical request fingerprint
  IF p_address_id IS NOT NULL AND p_delivery_address IS NOT NULL THEN
    RAISE EXCEPTION 'Provide either address_id or delivery_address, not both';
  END IF;

  IF p_address_id IS NULL AND p_delivery_address IS NULL THEN
    RAISE EXCEPTION 'Either address_id or delivery_address is required';
  END IF;

  IF p_address_id IS NOT NULL THEN
    v_request_hash := encode(
      sha256(
        convert_to(
          jsonb_build_object(
            'mode', 'saved',
            'address_id', p_address_id::text
          )::text,
          'UTF8'
        )
      ),
      'hex'
    );
  ELSE
    IF jsonb_typeof(p_delivery_address) <> 'object' THEN
      RAISE EXCEPTION 'delivery_address must be a JSON object';
    END IF;

    SELECT ARRAY(
      SELECT k
      FROM jsonb_object_keys(p_delivery_address) AS k
      WHERE k NOT IN (
        'recipient_name',
        'phone_number',
        'region',
        'city',
        'street_address',
        'delivery_instructions'
      )
    ) INTO v_extra_keys;

    IF COALESCE(array_length(v_extra_keys, 1), 0) > 0 THEN
      RAISE EXCEPTION 'Unsupported field(s) in delivery_address: %', array_to_string(v_extra_keys, ', ');
    END IF;

    FOR v_row IN
      SELECT key, value
      FROM jsonb_each(p_delivery_address)
    LOOP
      IF v_row.key = 'delivery_instructions' THEN
        IF jsonb_typeof(v_row.value) NOT IN ('string', 'null') THEN
          RAISE EXCEPTION 'delivery_instructions must be a string or null';
        END IF;
      ELSIF jsonb_typeof(v_row.value) <> 'string' THEN
        RAISE EXCEPTION '% must be a string', v_row.key;
      END IF;
    END LOOP;

    v_recipient_name := btrim(COALESCE(p_delivery_address->>'recipient_name', ''));
    v_phone_number := btrim(COALESCE(p_delivery_address->>'phone_number', ''));
    v_region := btrim(COALESCE(p_delivery_address->>'region', ''));
    v_city := btrim(COALESCE(p_delivery_address->>'city', ''));
    v_street_address := btrim(COALESCE(p_delivery_address->>'street_address', ''));
    v_delivery_instructions := NULLIF(btrim(COALESCE(p_delivery_address->>'delivery_instructions', '')), '');

    IF char_length(v_recipient_name) < 2 OR char_length(v_recipient_name) > 120 THEN
      RAISE EXCEPTION 'Recipient name must be between 2 and 120 characters';
    END IF;
    IF v_phone_number !~ '^\+?[0-9\s()-]{9,20}$' THEN
      RAISE EXCEPTION 'Phone number format is invalid';
    END IF;
    IF char_length(v_region) < 2 OR char_length(v_region) > 80 THEN
      RAISE EXCEPTION 'Region must be between 2 and 80 characters';
    END IF;
    IF char_length(v_city) < 2 OR char_length(v_city) > 80 THEN
      RAISE EXCEPTION 'City must be between 2 and 80 characters';
    END IF;
    IF char_length(v_street_address) < 5 OR char_length(v_street_address) > 250 THEN
      RAISE EXCEPTION 'Street address must be between 5 and 250 characters';
    END IF;
    IF v_delivery_instructions IS NOT NULL AND char_length(v_delivery_instructions) > 300 THEN
      RAISE EXCEPTION 'Delivery instructions cannot exceed 300 characters';
    END IF;

    v_request_hash := encode(
      sha256(
        convert_to(
          jsonb_build_object(
            'mode', 'inline',
            'recipient_name', v_recipient_name,
            'phone_number', v_phone_number,
            'region', v_region,
            'city', v_city,
            'street_address', v_street_address,
            'delivery_instructions', v_delivery_instructions
          )::text,
          'UTF8'
        )
      ),
      'hex'
    );
  END IF;

  -- 4. Serialize concurrent calls for the same (customer_id, idempotency_key) and replay/reject safely
  IF v_idempotency_key IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(
      hashtextextended(v_customer_id::text || ':' || v_idempotency_key, 0)
    );

    SELECT * INTO v_existing_order
    FROM public.orders o
    WHERE o.customer_id = v_customer_id
      AND o.idempotency_key = v_idempotency_key;

    IF FOUND THEN
      IF v_existing_order.idempotency_request_hash IS DISTINCT FROM v_request_hash THEN
        RAISE EXCEPTION 'Idempotency key conflict: request details do not match original checkout';
      END IF;

      SELECT c.id INTO v_active_cart_id
      FROM public.carts c
      WHERE c.customer_id = v_customer_id
        AND c.status = 'active';

      IF v_active_cart_id IS NOT NULL
         AND v_active_cart_id IS DISTINCT FROM v_existing_order.cart_id
         AND EXISTS (SELECT 1 FROM public.cart_items ci WHERE ci.cart_id = v_active_cart_id) THEN
        RAISE EXCEPTION 'Idempotency key conflict: idempotency key was already used for an earlier cart';
      END IF;

      RETURN v_existing_order;
    END IF;
  END IF;

  -- 5. Resolve saved address ownership (when address_id mode is used)
  IF p_address_id IS NOT NULL THEN
    SELECT * INTO v_saved_address
    FROM public.addresses a
    WHERE a.id = p_address_id
      AND a.user_id = v_customer_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Delivery address not found for customer';
    END IF;

    v_source_address_id := v_saved_address.id;
    v_recipient_name := btrim(v_saved_address.recipient_name);
    v_phone_number := btrim(v_saved_address.phone_number);
    v_region := btrim(v_saved_address.region);
    v_city := btrim(v_saved_address.city);
    v_street_address := btrim(v_saved_address.street_address);
    v_delivery_instructions := NULLIF(btrim(COALESCE(v_saved_address.delivery_instructions, '')), '');
  END IF;

  -- 6. Lock customer's active cart
  SELECT c.id INTO v_cart_id
  FROM public.carts c
  WHERE c.customer_id = v_customer_id
    AND c.status = 'active'
  FOR UPDATE;

  IF v_cart_id IS NULL THEN
    RAISE EXCEPTION 'No active cart found for customer';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.cart_items ci WHERE ci.cart_id = v_cart_id) THEN
    RAISE EXCEPTION 'Cannot create an order from an empty cart';
  END IF;

  -- 7. Create pending parent order row (totals finalized after item snapshots)
  INSERT INTO public.orders (
    customer_id,
    order_status,
    subtotal_etb,
    delivery_fee_etb,
    total_etb,
    total_quantity,
    currency,
    idempotency_key,
    idempotency_request_hash,
    cart_id
  )
  VALUES (
    v_customer_id,
    'pending',
    0,
    0,
    0,
    0,
    'ETB',
    v_idempotency_key,
    CASE WHEN v_idempotency_key IS NOT NULL THEN v_request_hash ELSE NULL END,
    v_cart_id
  )
  RETURNING * INTO v_order;

  -- 8. Lock variants in deterministic UUID order, validate availability/stock,
  --    snapshot item & primary image, and deduct stock atomically.
  FOR v_row IN
    SELECT
      ci.product_variant_id,
      ci.quantity,
      pv.id AS visible_variant_id,
      pv.product_id AS variant_product_id,
      pv.price_etb,
      pv.stock_quantity,
      pv.is_available AS variant_is_available,
      pv.title AS variant_title,
      p.id AS product_id,
      p.name AS product_name,
      p.status AS product_status,
      p.category_id,
      p.artisan_profile_id,
      cat.is_active AS category_is_active,
      ap.business_name AS artisan_name,
      ap.is_accepting_orders AS artisan_is_accepting_orders,
      public.is_public_eligible_artisan(p.artisan_profile_id) AS is_eligible_artisan
    FROM public.cart_items ci
    JOIN public.product_variants pv ON pv.id = ci.product_variant_id
    LEFT JOIN public.products p ON p.id = pv.product_id
    LEFT JOIN public.categories cat ON cat.id = p.category_id
    LEFT JOIN public.artisan_profiles ap ON ap.id = p.artisan_profile_id
    WHERE ci.cart_id = v_cart_id
    ORDER BY ci.product_variant_id ASC
    FOR UPDATE OF pv
  LOOP
    v_item_count := v_item_count + 1;

    IF v_row.visible_variant_id IS NULL
       OR v_row.product_id IS NULL
       OR v_row.variant_product_id IS DISTINCT FROM v_row.product_id
       OR v_row.product_status <> 'published' THEN
      RAISE EXCEPTION 'Product "%" is no longer available for purchase',
        COALESCE(v_row.product_name, v_row.product_variant_id::text);
    END IF;

    IF v_row.category_is_active IS NOT TRUE THEN
      RAISE EXCEPTION 'Category for "%" is currently inactive', v_row.product_name;
    END IF;

    IF v_row.is_eligible_artisan IS NOT TRUE THEN
      RAISE EXCEPTION 'Artisan shop for "%" is currently unavailable', v_row.product_name;
    END IF;

    IF v_row.artisan_is_accepting_orders IS NOT TRUE THEN
      RAISE EXCEPTION 'Artisan for "%" is not currently accepting orders', v_row.product_name;
    END IF;

    IF v_row.variant_is_available IS NOT TRUE THEN
      RAISE EXCEPTION 'Selected variant for "%" is currently unavailable', v_row.product_name;
    END IF;

    IF v_row.quantity IS NULL OR v_row.quantity <= 0 THEN
      RAISE EXCEPTION 'Invalid quantity for "%"', v_row.product_name;
    END IF;

    IF v_row.stock_quantity < v_row.quantity THEN
      RAISE EXCEPTION 'Insufficient stock for "%" (requested %, available %)',
        v_row.product_name, v_row.quantity, v_row.stock_quantity;
    END IF;

    SELECT COALESCE(
      jsonb_object_agg(po.name, pov.value ORDER BY po.display_order ASC, pov.display_order ASC, pov.id ASC),
      '{}'::jsonb
    )
    INTO v_variations
    FROM public.variant_option_values vov
    JOIN public.product_options po ON po.id = vov.option_id
    JOIN public.product_option_values pov ON pov.id = vov.option_value_id
    WHERE vov.variant_id = v_row.product_variant_id;

    SELECT
      CASE
        WHEN v_storage_base IS NOT NULL
          THEN v_storage_base || '/' || pi.storage_bucket || '/' || ltrim(pi.storage_path, '/')
        ELSE '/storage/v1/object/public/' || pi.storage_bucket || '/' || ltrim(pi.storage_path, '/')
      END
    INTO v_image_url
    FROM public.product_images pi
    WHERE pi.product_id = v_row.product_id
    ORDER BY pi.is_primary DESC, pi.display_order ASC, pi.created_at ASC, pi.id ASC
    LIMIT 1;

    v_line_total := ROUND(v_row.price_etb * v_row.quantity, 2);

    INSERT INTO public.order_items (
      order_id,
      product_id,
      product_variant_id,
      artisan_profile_id,
      product_name_snapshot,
      artisan_name_snapshot,
      variant_title_snapshot,
      selected_variations_snapshot,
      image_url_snapshot,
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
      v_image_url,
      v_row.quantity,
      v_row.price_etb,
      v_line_total
    );

    UPDATE public.product_variants
    SET stock_quantity = stock_quantity - v_row.quantity
    WHERE id = v_row.product_variant_id
      AND stock_quantity >= v_row.quantity;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Insufficient stock for "%" (requested %, available %)',
        v_row.product_name, v_row.quantity, v_row.stock_quantity;
    END IF;

    v_total_qty := v_total_qty + v_row.quantity;
    v_subtotal := v_subtotal + v_line_total;
  END LOOP;

  IF v_item_count = 0 THEN
    RAISE EXCEPTION 'Cannot create an order from an empty cart';
  END IF;

  -- 9. Insert immutable delivery address snapshot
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
    v_source_address_id,
    v_recipient_name,
    v_phone_number,
    v_region,
    v_city,
    v_street_address,
    v_delivery_instructions
  );

  -- 10. Finalize totals and convert cart (preserving historical cart_items)
  UPDATE public.orders
  SET
    subtotal_etb = v_subtotal,
    delivery_fee_etb = 0,
    total_etb = v_subtotal,
    total_quantity = v_total_qty
  WHERE id = v_order.id
  RETURNING * INTO v_order;

  UPDATE public.carts
  SET status = 'converted'
  WHERE id = v_cart_id;

  RETURN v_order;
END;
$$;

REVOKE ALL ON FUNCTION public.create_customer_order_from_cart(UUID, JSONB, TEXT, TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_customer_order_from_cart(UUID, JSONB, TEXT, TEXT)
  TO authenticated, service_role;
