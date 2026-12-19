-- 012_product_rls_approved_artisan.sql
-- Restrict product INSERT and UPDATE RLS policies to approved artisans with
-- active accounts, while preserving ownership and admin moderation access.

CREATE OR REPLACE FUNCTION public.current_approved_artisan_profile_id()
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
    AND u.account_status = 'active'
    AND ap.verification_status = 'approved';
$$;

REVOKE ALL ON FUNCTION public.current_approved_artisan_profile_id()
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.current_approved_artisan_profile_id()
TO authenticated, service_role;

DROP POLICY IF EXISTS products_insert_owner_or_admin ON public.products;
CREATE POLICY products_insert_owner_or_admin ON public.products
  FOR INSERT
  WITH CHECK (
    artisan_profile_id = public.current_approved_artisan_profile_id()
    OR public.is_admin()
  );

DROP POLICY IF EXISTS products_update_owner_or_admin ON public.products;
CREATE POLICY products_update_owner_or_admin ON public.products
  FOR UPDATE
  USING (
    artisan_profile_id = public.current_approved_artisan_profile_id()
    OR public.is_admin()
  )
  WITH CHECK (
    artisan_profile_id = public.current_approved_artisan_profile_id()
    OR public.is_admin()
  );
