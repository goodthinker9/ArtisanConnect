-- 009_fix_orders_rls_recursion.sql
-- Break mutual RLS policy recursion between public.orders and public.order_items
-- using SECURITY DEFINER ownership helper functions.

CREATE OR REPLACE FUNCTION public.customer_owns_order(p_order_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.orders
    WHERE id = p_order_id
      AND customer_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.artisan_has_order(p_order_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.order_items
    WHERE order_id = p_order_id
      AND artisan_profile_id = public.current_artisan_profile_id()
  );
$$;

DROP POLICY IF EXISTS orders_select_customer_artisan_or_admin ON public.orders;
CREATE POLICY orders_select_customer_artisan_or_admin ON public.orders
  FOR SELECT
  USING (
    customer_id = auth.uid()
    OR public.artisan_has_order(id)
    OR public.is_admin()
  );

DROP POLICY IF EXISTS order_items_select_customer_artisan_or_admin ON public.order_items;
CREATE POLICY order_items_select_customer_artisan_or_admin ON public.order_items
  FOR SELECT
  USING (
    artisan_profile_id = public.current_artisan_profile_id()
    OR public.customer_owns_order(order_id)
    OR public.is_admin()
  );

DROP POLICY IF EXISTS order_addresses_select_customer_or_admin ON public.order_addresses;
CREATE POLICY order_addresses_select_customer_or_admin ON public.order_addresses
  FOR SELECT
  USING (
    public.customer_owns_order(order_id)
    OR public.is_admin()
  );

DROP POLICY IF EXISTS deliveries_select_customer_artisan_or_admin ON public.deliveries;
CREATE POLICY deliveries_select_customer_artisan_or_admin ON public.deliveries
  FOR SELECT
  USING (
    public.customer_owns_order(order_id)
    OR public.artisan_has_order(order_id)
    OR public.is_admin()
  );

DROP POLICY IF EXISTS delivery_events_select_customer_artisan_or_admin ON public.delivery_tracking_events;
CREATE POLICY delivery_events_select_customer_artisan_or_admin ON public.delivery_tracking_events
  FOR SELECT
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.deliveries d
      WHERE d.id = delivery_tracking_events.delivery_id
        AND (
          public.customer_owns_order(d.order_id)
          OR public.artisan_has_order(d.order_id)
        )
    )
  );
