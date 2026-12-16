-- 007_security_and_policies.sql
-- Security helper functions, anti-escalation triggers, and Row-Level Security (RLS)
-- across all 21 ArtisanConnect tables.

-- Security helpers (run as SECURITY DEFINER to avoid recursive RLS lookups)
CREATE OR REPLACE FUNCTION public.current_app_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role
  FROM public.users
  WHERE id = auth.uid()
    AND account_status = 'active';
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users
    WHERE id = auth.uid()
      AND role = 'admin'
      AND account_status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.current_artisan_profile_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT ap.id
  FROM public.artisan_profiles ap
  JOIN public.users u ON u.id = ap.user_id
  WHERE ap.user_id = auth.uid()
    AND u.account_status = 'active';
$$;

CREATE OR REPLACE FUNCTION public.is_trusted_backend_actor()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    current_user IN ('postgres', 'supabase_admin')
    OR COALESCE(auth.role(), '') = 'service_role'
    OR public.is_admin();
$$;

-- Prevent non-admin users from escalating role or changing account_status
CREATE OR REPLACE FUNCTION public.protect_user_sensitive_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF (NEW.role IS DISTINCT FROM OLD.role OR NEW.account_status IS DISTINCT FROM OLD.account_status)
     AND NOT public.is_trusted_backend_actor() THEN
    RAISE EXCEPTION 'Only administrators or trusted backend services may change user role or account_status';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_user_sensitive_fields ON public.users;
CREATE TRIGGER trg_protect_user_sensitive_fields
  BEFORE UPDATE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_user_sensitive_fields();

-- Prevent artisans from self-approving verification_status or verified_by metadata
CREATE OR REPLACE FUNCTION public.protect_artisan_verification_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT public.is_trusted_backend_actor() THEN
      IF NEW.verification_status <> 'not_submitted' OR NEW.verified_at IS NOT NULL OR NEW.verified_by IS NOT NULL THEN
        RAISE EXCEPTION 'Artisan verification status can only be reviewed and set by administrators';
      END IF;
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF (
      NEW.verification_status IS DISTINCT FROM OLD.verification_status
      OR NEW.verified_at IS DISTINCT FROM OLD.verified_at
      OR NEW.verified_by IS DISTINCT FROM OLD.verified_by
    ) AND NOT public.is_trusted_backend_actor() THEN
      RAISE EXCEPTION 'Artisan verification status and reviewer metadata cannot be modified directly';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_artisan_verification_fields ON public.artisan_profiles;
CREATE TRIGGER trg_protect_artisan_verification_fields
  BEFORE INSERT OR UPDATE ON public.artisan_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_artisan_verification_fields();

-- Enable RLS on all 21 application tables
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.artisan_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.artisan_verification_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.artisan_verification_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_option_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.variant_option_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.carts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cart_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_tracking_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;

-- =========================================================
-- A. USERS & ARTISAN MANAGEMENT POLICIES
-- =========================================================

-- users
DROP POLICY IF EXISTS users_select_own_or_admin ON public.users;
CREATE POLICY users_select_own_or_admin ON public.users
  FOR SELECT
  USING (auth.uid() = id OR public.is_admin());

DROP POLICY IF EXISTS users_update_own_or_admin ON public.users;
CREATE POLICY users_update_own_or_admin ON public.users
  FOR UPDATE
  USING (auth.uid() = id OR public.is_admin())
  WITH CHECK (auth.uid() = id OR public.is_admin());

-- artisan_profiles
DROP POLICY IF EXISTS artisan_profiles_select_public_approved_or_owner ON public.artisan_profiles;
CREATE POLICY artisan_profiles_select_public_approved_or_owner ON public.artisan_profiles
  FOR SELECT
  USING (
    (
      verification_status = 'approved'
      AND EXISTS (
        SELECT 1 FROM public.users u
        WHERE u.id = artisan_profiles.user_id AND u.account_status = 'active'
      )
    )
    OR user_id = auth.uid()
    OR public.is_admin()
  );

DROP POLICY IF EXISTS artisan_profiles_insert_owner_or_admin ON public.artisan_profiles;
CREATE POLICY artisan_profiles_insert_owner_or_admin ON public.artisan_profiles
  FOR INSERT
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS artisan_profiles_update_owner_or_admin ON public.artisan_profiles;
CREATE POLICY artisan_profiles_update_owner_or_admin ON public.artisan_profiles
  FOR UPDATE
  USING (user_id = auth.uid() OR public.is_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

-- artisan_verification_documents (strictly private: owner artisan + admin only)
DROP POLICY IF EXISTS verification_docs_select_owner_or_admin ON public.artisan_verification_documents;
CREATE POLICY verification_docs_select_owner_or_admin ON public.artisan_verification_documents
  FOR SELECT
  USING (
    artisan_profile_id = public.current_artisan_profile_id()
    OR public.is_admin()
  );

DROP POLICY IF EXISTS verification_docs_insert_owner_or_admin ON public.artisan_verification_documents;
CREATE POLICY verification_docs_insert_owner_or_admin ON public.artisan_verification_documents
  FOR INSERT
  WITH CHECK (
    (
      artisan_profile_id = public.current_artisan_profile_id()
      AND uploaded_by = auth.uid()
    )
    OR public.is_admin()
  );

DROP POLICY IF EXISTS verification_docs_update_admin_only ON public.artisan_verification_documents;
CREATE POLICY verification_docs_update_admin_only ON public.artisan_verification_documents
  FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- artisan_verification_reviews (owner artisan can read own feedback; only admin can insert)
DROP POLICY IF EXISTS verification_reviews_select_owner_or_admin ON public.artisan_verification_reviews;
CREATE POLICY verification_reviews_select_owner_or_admin ON public.artisan_verification_reviews
  FOR SELECT
  USING (
    artisan_profile_id = public.current_artisan_profile_id()
    OR public.is_admin()
  );

DROP POLICY IF EXISTS verification_reviews_insert_admin_only ON public.artisan_verification_reviews;
CREATE POLICY verification_reviews_insert_admin_only ON public.artisan_verification_reviews
  FOR INSERT
  WITH CHECK (public.is_admin() AND reviewer_id = auth.uid());

-- =========================================================
-- B. PRODUCT CATALOG POLICIES
-- =========================================================

-- categories
DROP POLICY IF EXISTS categories_select_active_or_admin ON public.categories;
CREATE POLICY categories_select_active_or_admin ON public.categories
  FOR SELECT
  USING (is_active = TRUE OR public.is_admin());

DROP POLICY IF EXISTS categories_admin_manage ON public.categories;
CREATE POLICY categories_admin_manage ON public.categories
  FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- products
DROP POLICY IF EXISTS products_select_published_or_owner_or_admin ON public.products;
CREATE POLICY products_select_published_or_owner_or_admin ON public.products
  FOR SELECT
  USING (
    (
      status = 'published'
      AND EXISTS (
        SELECT 1
        FROM public.artisan_profiles ap
        JOIN public.users u ON u.id = ap.user_id
        WHERE ap.id = products.artisan_profile_id
          AND ap.verification_status = 'approved'
          AND u.account_status = 'active'
      )
    )
    OR artisan_profile_id = public.current_artisan_profile_id()
    OR public.is_admin()
  );

DROP POLICY IF EXISTS products_insert_owner_or_admin ON public.products;
CREATE POLICY products_insert_owner_or_admin ON public.products
  FOR INSERT
  WITH CHECK (
    artisan_profile_id = public.current_artisan_profile_id()
    OR public.is_admin()
  );

DROP POLICY IF EXISTS products_update_owner_or_admin ON public.products;
CREATE POLICY products_update_owner_or_admin ON public.products
  FOR UPDATE
  USING (
    artisan_profile_id = public.current_artisan_profile_id()
    OR public.is_admin()
  )
  WITH CHECK (
    artisan_profile_id = public.current_artisan_profile_id()
    OR public.is_admin()
  );

DROP POLICY IF EXISTS products_delete_owner_or_admin ON public.products;
CREATE POLICY products_delete_owner_or_admin ON public.products
  FOR DELETE
  USING (
    artisan_profile_id = public.current_artisan_profile_id()
    OR public.is_admin()
  );

-- Helper check inline for child catalog tables referencing products(id)
-- product_images
DROP POLICY IF EXISTS product_images_select ON public.product_images;
CREATE POLICY product_images_select ON public.product_images
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_images.product_id
        AND (
          p.status = 'published'
          OR p.artisan_profile_id = public.current_artisan_profile_id()
          OR public.is_admin()
        )
    )
  );

DROP POLICY IF EXISTS product_images_manage_owner_or_admin ON public.product_images;
CREATE POLICY product_images_manage_owner_or_admin ON public.product_images
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_images.product_id
        AND (p.artisan_profile_id = public.current_artisan_profile_id() OR public.is_admin())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_images.product_id
        AND (p.artisan_profile_id = public.current_artisan_profile_id() OR public.is_admin())
    )
  );

-- product_options
DROP POLICY IF EXISTS product_options_select ON public.product_options;
CREATE POLICY product_options_select ON public.product_options
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_options.product_id
        AND (
          p.status = 'published'
          OR p.artisan_profile_id = public.current_artisan_profile_id()
          OR public.is_admin()
        )
    )
  );

DROP POLICY IF EXISTS product_options_manage_owner_or_admin ON public.product_options;
CREATE POLICY product_options_manage_owner_or_admin ON public.product_options
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_options.product_id
        AND (p.artisan_profile_id = public.current_artisan_profile_id() OR public.is_admin())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_options.product_id
        AND (p.artisan_profile_id = public.current_artisan_profile_id() OR public.is_admin())
    )
  );

-- product_option_values
DROP POLICY IF EXISTS product_option_values_select ON public.product_option_values;
CREATE POLICY product_option_values_select ON public.product_option_values
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.product_options po
      JOIN public.products p ON p.id = po.product_id
      WHERE po.id = product_option_values.option_id
        AND (
          p.status = 'published'
          OR p.artisan_profile_id = public.current_artisan_profile_id()
          OR public.is_admin()
        )
    )
  );

DROP POLICY IF EXISTS product_option_values_manage_owner_or_admin ON public.product_option_values;
CREATE POLICY product_option_values_manage_owner_or_admin ON public.product_option_values
  FOR ALL
  USING (
    EXISTS (
      SELECT 1
      FROM public.product_options po
      JOIN public.products p ON p.id = po.product_id
      WHERE po.id = product_option_values.option_id
        AND (p.artisan_profile_id = public.current_artisan_profile_id() OR public.is_admin())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.product_options po
      JOIN public.products p ON p.id = po.product_id
      WHERE po.id = product_option_values.option_id
        AND (p.artisan_profile_id = public.current_artisan_profile_id() OR public.is_admin())
    )
  );

-- product_variants
DROP POLICY IF EXISTS product_variants_select ON public.product_variants;
CREATE POLICY product_variants_select ON public.product_variants
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_variants.product_id
        AND (
          p.status = 'published'
          OR p.artisan_profile_id = public.current_artisan_profile_id()
          OR public.is_admin()
        )
    )
  );

DROP POLICY IF EXISTS product_variants_manage_owner_or_admin ON public.product_variants;
CREATE POLICY product_variants_manage_owner_or_admin ON public.product_variants
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_variants.product_id
        AND (p.artisan_profile_id = public.current_artisan_profile_id() OR public.is_admin())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_variants.product_id
        AND (p.artisan_profile_id = public.current_artisan_profile_id() OR public.is_admin())
    )
  );

-- variant_option_values
DROP POLICY IF EXISTS variant_option_values_select ON public.variant_option_values;
CREATE POLICY variant_option_values_select ON public.variant_option_values
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.product_variants pv
      JOIN public.products p ON p.id = pv.product_id
      WHERE pv.id = variant_option_values.variant_id
        AND (
          p.status = 'published'
          OR p.artisan_profile_id = public.current_artisan_profile_id()
          OR public.is_admin()
        )
    )
  );

DROP POLICY IF EXISTS variant_option_values_manage_owner_or_admin ON public.variant_option_values;
CREATE POLICY variant_option_values_manage_owner_or_admin ON public.variant_option_values
  FOR ALL
  USING (
    EXISTS (
      SELECT 1
      FROM public.product_variants pv
      JOIN public.products p ON p.id = pv.product_id
      WHERE pv.id = variant_option_values.variant_id
        AND (p.artisan_profile_id = public.current_artisan_profile_id() OR public.is_admin())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.product_variants pv
      JOIN public.products p ON p.id = pv.product_id
      WHERE pv.id = variant_option_values.variant_id
        AND (p.artisan_profile_id = public.current_artisan_profile_id() OR public.is_admin())
    )
  );

-- =========================================================
-- C. SHOPPING CART POLICIES
-- =========================================================

-- carts
DROP POLICY IF EXISTS carts_customer_or_admin ON public.carts;
CREATE POLICY carts_customer_or_admin ON public.carts
  FOR ALL
  USING (customer_id = auth.uid() OR public.is_admin())
  WITH CHECK (customer_id = auth.uid() OR public.is_admin());

-- cart_items
DROP POLICY IF EXISTS cart_items_customer_or_admin ON public.cart_items;
CREATE POLICY cart_items_customer_or_admin ON public.cart_items
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.carts c
      WHERE c.id = cart_items.cart_id
        AND (c.customer_id = auth.uid() OR public.is_admin())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.carts c
      WHERE c.id = cart_items.cart_id
        AND (c.customer_id = auth.uid() OR public.is_admin())
    )
  );

-- =========================================================
-- D. ORDERS & ADDRESSES POLICIES
-- =========================================================

-- addresses
DROP POLICY IF EXISTS addresses_customer_or_admin ON public.addresses;
CREATE POLICY addresses_customer_or_admin ON public.addresses
  FOR ALL
  USING (user_id = auth.uid() OR public.is_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

-- orders (customers read only their own orders; writes happen via trusted backend/RPC)
DROP POLICY IF EXISTS orders_select_customer_artisan_or_admin ON public.orders;
CREATE POLICY orders_select_customer_artisan_or_admin ON public.orders
  FOR SELECT
  USING (
    customer_id = auth.uid()
    OR public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.order_items oi
      WHERE oi.order_id = orders.id
        AND oi.artisan_profile_id = public.current_artisan_profile_id()
    )
  );

DROP POLICY IF EXISTS orders_admin_manage ON public.orders;
CREATE POLICY orders_admin_manage ON public.orders
  FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- order_items
DROP POLICY IF EXISTS order_items_select_customer_artisan_or_admin ON public.order_items;
CREATE POLICY order_items_select_customer_artisan_or_admin ON public.order_items
  FOR SELECT
  USING (
    artisan_profile_id = public.current_artisan_profile_id()
    OR public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_items.order_id
        AND o.customer_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS order_items_admin_manage ON public.order_items;
CREATE POLICY order_items_admin_manage ON public.order_items
  FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- order_addresses
DROP POLICY IF EXISTS order_addresses_select_customer_or_admin ON public.order_addresses;
CREATE POLICY order_addresses_select_customer_or_admin ON public.order_addresses
  FOR SELECT
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_addresses.order_id
        AND o.customer_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS order_addresses_admin_manage ON public.order_addresses;
CREATE POLICY order_addresses_admin_manage ON public.order_addresses
  FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- =========================================================
-- E. PAYMENTS & DELIVERY POLICIES
-- =========================================================

-- payments (customers may ONLY read their own payments; never insert/update/delete directly)
DROP POLICY IF EXISTS payments_select_customer_or_admin ON public.payments;
CREATE POLICY payments_select_customer_or_admin ON public.payments
  FOR SELECT
  USING (customer_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS payments_admin_manage ON public.payments;
CREATE POLICY payments_admin_manage ON public.payments
  FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- deliveries
DROP POLICY IF EXISTS deliveries_select_customer_artisan_or_admin ON public.deliveries;
CREATE POLICY deliveries_select_customer_artisan_or_admin ON public.deliveries
  FOR SELECT
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = deliveries.order_id
        AND (
          o.customer_id = auth.uid()
          OR EXISTS (
            SELECT 1 FROM public.order_items oi
            WHERE oi.order_id = o.id
              AND oi.artisan_profile_id = public.current_artisan_profile_id()
          )
        )
    )
  );

DROP POLICY IF EXISTS deliveries_admin_manage ON public.deliveries;
CREATE POLICY deliveries_admin_manage ON public.deliveries
  FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- delivery_tracking_events
DROP POLICY IF EXISTS delivery_events_select_customer_artisan_or_admin ON public.delivery_tracking_events;
CREATE POLICY delivery_events_select_customer_artisan_or_admin ON public.delivery_tracking_events
  FOR SELECT
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.deliveries d
      JOIN public.orders o ON o.id = d.order_id
      WHERE d.id = delivery_tracking_events.delivery_id
        AND (
          o.customer_id = auth.uid()
          OR EXISTS (
            SELECT 1 FROM public.order_items oi
            WHERE oi.order_id = o.id
              AND oi.artisan_profile_id = public.current_artisan_profile_id()
          )
        )
    )
  );

DROP POLICY IF EXISTS delivery_events_admin_manage ON public.delivery_tracking_events;
CREATE POLICY delivery_events_admin_manage ON public.delivery_tracking_events
  FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- =========================================================
-- F. REVIEWS POLICIES
-- =========================================================

-- reviews
DROP POLICY IF EXISTS reviews_select_visible_or_owner_or_admin ON public.reviews;
CREATE POLICY reviews_select_visible_or_owner_or_admin ON public.reviews
  FOR SELECT
  USING (is_visible = TRUE OR customer_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS reviews_insert_verified_customer ON public.reviews;
CREATE POLICY reviews_insert_verified_customer ON public.reviews
  FOR INSERT
  WITH CHECK (
    customer_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.order_items oi
      JOIN public.orders o ON o.id = oi.order_id
      WHERE oi.id = reviews.order_item_id
        AND oi.product_id = reviews.product_id
        AND o.customer_id = auth.uid()
        AND o.order_status = 'delivered'
    )
  );

DROP POLICY IF EXISTS reviews_update_owner_or_admin ON public.reviews;
CREATE POLICY reviews_update_owner_or_admin ON public.reviews
  FOR UPDATE
  USING (customer_id = auth.uid() OR public.is_admin())
  WITH CHECK (customer_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS reviews_delete_owner_or_admin ON public.reviews;
CREATE POLICY reviews_delete_owner_or_admin ON public.reviews
  FOR DELETE
  USING (customer_id = auth.uid() OR public.is_admin());
