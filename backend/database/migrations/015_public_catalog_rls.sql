-- 015_public_catalog_rls.sql
-- Enforce public catalog visibility across products, artisan_profiles, and
-- product child tables without granting anon/authenticated SELECT access to public.users.

-- 1. Narrowly scoped SECURITY DEFINER helper to verify artisan/account eligibility
CREATE OR REPLACE FUNCTION public.is_public_eligible_artisan(p_artisan_profile_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.artisan_profiles ap
    JOIN public.users u ON u.id = ap.user_id
    WHERE ap.id = p_artisan_profile_id
      AND ap.verification_status = 'approved'
      AND u.account_status = 'active'
      AND u.role IN ('artisan', 'admin')
  );
$$;

REVOKE ALL ON FUNCTION public.is_public_eligible_artisan(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_public_eligible_artisan(UUID)
  TO anon, authenticated, service_role;

-- 2. Public artisan profile SELECT policy (avoid direct SELECT on public.users)
DROP POLICY IF EXISTS artisan_profiles_select_public_approved_or_owner ON public.artisan_profiles;
CREATE POLICY artisan_profiles_select_public_approved_or_owner ON public.artisan_profiles
  FOR SELECT
  USING (
    public.is_public_eligible_artisan(id)
    OR user_id = auth.uid()
    OR public.is_admin()
  );

-- 3. Products SELECT policy (enforce published + eligible artisan + active category)
DROP POLICY IF EXISTS products_select_published_or_owner_or_admin ON public.products;
CREATE POLICY products_select_published_or_owner_or_admin ON public.products
  FOR SELECT
  USING (
    (
      status = 'published'
      AND public.is_public_eligible_artisan(artisan_profile_id)
      AND EXISTS (
        SELECT 1
        FROM public.categories c
        WHERE c.id = products.category_id
          AND c.is_active = TRUE
      )
    )
    OR artisan_profile_id = public.current_artisan_profile_id()
    OR public.is_admin()
  );

-- 4. Child-table SELECT policies (enforce full public eligibility of parent product)

-- product_images
DROP POLICY IF EXISTS product_images_select ON public.product_images;
CREATE POLICY product_images_select ON public.product_images
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.products p
      WHERE p.id = product_images.product_id
        AND (
          (
            p.status = 'published'
            AND public.is_public_eligible_artisan(p.artisan_profile_id)
            AND EXISTS (
              SELECT 1
              FROM public.categories c
              WHERE c.id = p.category_id
                AND c.is_active = TRUE
            )
          )
          OR p.artisan_profile_id = public.current_artisan_profile_id()
          OR public.is_admin()
        )
    )
  );

-- product_options
DROP POLICY IF EXISTS product_options_select ON public.product_options;
CREATE POLICY product_options_select ON public.product_options
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.products p
      WHERE p.id = product_options.product_id
        AND (
          (
            p.status = 'published'
            AND public.is_public_eligible_artisan(p.artisan_profile_id)
            AND EXISTS (
              SELECT 1
              FROM public.categories c
              WHERE c.id = p.category_id
                AND c.is_active = TRUE
            )
          )
          OR p.artisan_profile_id = public.current_artisan_profile_id()
          OR public.is_admin()
        )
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
          (
            p.status = 'published'
            AND public.is_public_eligible_artisan(p.artisan_profile_id)
            AND EXISTS (
              SELECT 1
              FROM public.categories c
              WHERE c.id = p.category_id
                AND c.is_active = TRUE
            )
          )
          OR p.artisan_profile_id = public.current_artisan_profile_id()
          OR public.is_admin()
        )
    )
  );

-- product_variants
DROP POLICY IF EXISTS product_variants_select ON public.product_variants;
CREATE POLICY product_variants_select ON public.product_variants
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.products p
      WHERE p.id = product_variants.product_id
        AND (
          (
            p.status = 'published'
            AND public.is_public_eligible_artisan(p.artisan_profile_id)
            AND EXISTS (
              SELECT 1
              FROM public.categories c
              WHERE c.id = p.category_id
                AND c.is_active = TRUE
            )
          )
          OR p.artisan_profile_id = public.current_artisan_profile_id()
          OR public.is_admin()
        )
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
          (
            p.status = 'published'
            AND public.is_public_eligible_artisan(p.artisan_profile_id)
            AND EXISTS (
              SELECT 1
              FROM public.categories c
              WHERE c.id = p.category_id
                AND c.is_active = TRUE
            )
          )
          OR p.artisan_profile_id = public.current_artisan_profile_id()
          OR public.is_admin()
        )
    )
  );
