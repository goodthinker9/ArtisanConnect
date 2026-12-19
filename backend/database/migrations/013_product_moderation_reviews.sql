-- 013_product_moderation_reviews.sql
-- Immutable product moderation history for admin approve/reject decisions.

CREATE TABLE IF NOT EXISTS public.product_moderation_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  reviewer_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  previous_status TEXT NOT NULL
    CHECK (previous_status IN ('draft', 'pending', 'published', 'rejected', 'archived')),
  decision TEXT NOT NULL
    CHECK (decision IN ('approved', 'rejected')),
  review_notes TEXT,
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT product_moderation_review_rejection_reason_required
    CHECK (decision <> 'rejected' OR rejection_reason IS NOT NULL),
  CONSTRAINT product_moderation_review_approved_requires_null_reason
    CHECK (decision <> 'approved' OR rejection_reason IS NULL),
  CONSTRAINT product_moderation_review_rejected_requires_reason
    CHECK (decision <> 'rejected' OR (rejection_reason IS NOT NULL AND btrim(rejection_reason) <> ''))
);

CREATE INDEX IF NOT EXISTS idx_product_moderation_reviews_product_created
  ON public.product_moderation_reviews (product_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_product_moderation_reviews_reviewer
  ON public.product_moderation_reviews (reviewer_id);

-- Preserve every moderation decision by disallowing edits and deletes.
CREATE OR REPLACE FUNCTION public.prevent_product_moderation_review_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'product_moderation_reviews is append-only and cannot be modified or deleted';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_product_moderation_review_mutation
  ON public.product_moderation_reviews;
CREATE TRIGGER trg_prevent_product_moderation_review_mutation
  BEFORE UPDATE OR DELETE ON public.product_moderation_reviews
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_product_moderation_review_mutation();

ALTER TABLE public.product_moderation_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS product_moderation_reviews_select_owner_or_admin
  ON public.product_moderation_reviews;
CREATE POLICY product_moderation_reviews_select_owner_or_admin
  ON public.product_moderation_reviews
  FOR SELECT
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.products p
      WHERE p.id = product_moderation_reviews.product_id
        AND p.artisan_profile_id = public.current_artisan_profile_id()
    )
  );

DROP POLICY IF EXISTS product_moderation_reviews_insert_admin_only
  ON public.product_moderation_reviews;
CREATE POLICY product_moderation_reviews_insert_admin_only
  ON public.product_moderation_reviews
  FOR INSERT
  WITH CHECK (
    public.is_admin()
    AND reviewer_id = auth.uid()
  );

GRANT SELECT, INSERT ON TABLE public.product_moderation_reviews TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.product_moderation_reviews TO service_role;