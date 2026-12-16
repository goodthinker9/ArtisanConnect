-- 006_reviews_and_indexes.sql
-- Verified-purchase product reviews (only after delivery) and performance indexes.

-- 21. Reviews (one review per delivered order item)
CREATE TABLE IF NOT EXISTS public.reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_item_id UUID NOT NULL UNIQUE REFERENCES public.order_items(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
  title TEXT,
  comment TEXT,
  is_visible BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

DROP TRIGGER IF EXISTS trg_reviews_set_updated_at ON public.reviews;
CREATE TRIGGER trg_reviews_set_updated_at
  BEFORE UPDATE ON public.reviews
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Enforce: customer owns the order item, product matches, and order is delivered
CREATE OR REPLACE FUNCTION public.enforce_verified_delivered_review()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_item_product_id UUID;
  v_order_customer_id UUID;
  v_order_status TEXT;
BEGIN
  SELECT oi.product_id, o.customer_id, o.order_status
  INTO v_item_product_id, v_order_customer_id, v_order_status
  FROM public.order_items oi
  JOIN public.orders o ON o.id = oi.order_id
  WHERE oi.id = NEW.order_item_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order item % does not exist', NEW.order_item_id;
  END IF;

  IF v_order_customer_id <> NEW.customer_id THEN
    RAISE EXCEPTION 'Customer % cannot review an order item belonging to another customer', NEW.customer_id;
  END IF;

  IF v_item_product_id <> NEW.product_id THEN
    RAISE EXCEPTION 'Order item % does not match product %', NEW.order_item_id, NEW.product_id;
  END IF;

  IF v_order_status <> 'delivered' THEN
    RAISE EXCEPTION 'Reviews are only allowed after the order is delivered (current status: %)', v_order_status;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_verified_delivered_review ON public.reviews;
CREATE TRIGGER trg_enforce_verified_delivered_review
  BEFORE INSERT OR UPDATE OF order_item_id, product_id, customer_id ON public.reviews
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_verified_delivered_review();

-- Indexes for common foreign keys and filtering queries
CREATE INDEX IF NOT EXISTS idx_users_role_status
  ON public.users (role, account_status);

CREATE INDEX IF NOT EXISTS idx_artisan_profiles_verification_status
  ON public.artisan_profiles (verification_status, region);

CREATE INDEX IF NOT EXISTS idx_verification_docs_profile_round
  ON public.artisan_verification_documents (artisan_profile_id, submission_round DESC);

CREATE INDEX IF NOT EXISTS idx_verification_reviews_profile_created
  ON public.artisan_verification_reviews (artisan_profile_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_products_status_category_created
  ON public.products (status, category_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_products_artisan_status
  ON public.products (artisan_profile_id, status);

CREATE INDEX IF NOT EXISTS idx_product_images_product_order
  ON public.product_images (product_id, display_order);

CREATE INDEX IF NOT EXISTS idx_product_options_product_order
  ON public.product_options (product_id, display_order);

CREATE INDEX IF NOT EXISTS idx_product_option_values_option_order
  ON public.product_option_values (option_id, display_order);

CREATE INDEX IF NOT EXISTS idx_product_variants_product_available
  ON public.product_variants (product_id, is_available);

CREATE INDEX IF NOT EXISTS idx_variant_option_values_option_value
  ON public.variant_option_values (option_value_id);

CREATE INDEX IF NOT EXISTS idx_cart_items_cart_id
  ON public.cart_items (cart_id);

CREATE INDEX IF NOT EXISTS idx_cart_items_variant_id
  ON public.cart_items (product_variant_id);

CREATE INDEX IF NOT EXISTS idx_addresses_user_id
  ON public.addresses (user_id);

CREATE INDEX IF NOT EXISTS idx_orders_customer_status_placed
  ON public.orders (customer_id, order_status, placed_at DESC);

CREATE INDEX IF NOT EXISTS idx_order_items_order_id
  ON public.order_items (order_id);

CREATE INDEX IF NOT EXISTS idx_order_items_artisan_profile_id
  ON public.order_items (artisan_profile_id);

CREATE INDEX IF NOT EXISTS idx_order_items_product_id
  ON public.order_items (product_id);

CREATE INDEX IF NOT EXISTS idx_payments_order_status_created
  ON public.payments (order_id, payment_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payments_customer_id
  ON public.payments (customer_id);

CREATE INDEX IF NOT EXISTS idx_deliveries_status
  ON public.deliveries (delivery_status);

CREATE INDEX IF NOT EXISTS idx_delivery_events_delivery_occurred
  ON public.delivery_tracking_events (delivery_id, occurred_at ASC);

CREATE INDEX IF NOT EXISTS idx_reviews_product_visible_created
  ON public.reviews (product_id, is_visible, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_reviews_customer_id
  ON public.reviews (customer_id);
