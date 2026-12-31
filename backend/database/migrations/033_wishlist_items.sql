-- 033_wishlist_items.sql
-- Backend-persisted customer wishlist items with strict ownership RLS and least-privilege grants.
-- NOTE: Create-only migration file. Do NOT apply without explicit approval.

CREATE TABLE IF NOT EXISTS public.wishlist_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT uq_wishlist_items_user_product UNIQUE (user_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_wishlist_items_user_created
  ON public.wishlist_items (user_id, created_at DESC, id DESC);

ALTER TABLE public.wishlist_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS wishlist_items_select_owner ON public.wishlist_items;
CREATE POLICY wishlist_items_select_owner ON public.wishlist_items
  FOR SELECT
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS wishlist_items_insert_owner ON public.wishlist_items;
CREATE POLICY wishlist_items_insert_owner ON public.wishlist_items
  FOR INSERT
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.products p
      JOIN public.artisan_profiles ap ON ap.id = p.artisan_profile_id
      JOIN public.categories c ON c.id = p.category_id
      WHERE p.id = wishlist_items.product_id
        AND p.status = 'published'
        AND ap.verification_status = 'approved'
        AND public.is_public_eligible_artisan(p.artisan_profile_id) = TRUE
        AND c.is_active = TRUE
    )
  );

DROP POLICY IF EXISTS wishlist_items_delete_owner ON public.wishlist_items;
CREATE POLICY wishlist_items_delete_owner ON public.wishlist_items
  FOR DELETE
  USING (user_id = auth.uid());

REVOKE ALL ON TABLE public.wishlist_items FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.wishlist_items TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.wishlist_items TO service_role;
