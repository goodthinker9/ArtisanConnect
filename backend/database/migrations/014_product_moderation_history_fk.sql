-- 014_product_moderation_history_fk.sql
-- Correct moderation history retention and rejection-reason integrity.

-- Moderation history must survive product deletion.
ALTER TABLE public.product_moderation_reviews
  DROP CONSTRAINT IF EXISTS product_moderation_reviews_product_id_fkey;

ALTER TABLE public.product_moderation_reviews
  ADD CONSTRAINT product_moderation_reviews_product_id_fkey
  FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE RESTRICT;

-- Approved decisions must not carry a rejection reason.
ALTER TABLE public.product_moderation_reviews
  DROP CONSTRAINT IF EXISTS product_moderation_review_approved_requires_null_reason;

ALTER TABLE public.product_moderation_reviews
  ADD CONSTRAINT product_moderation_review_approved_requires_null_reason
  CHECK (decision <> 'approved' OR rejection_reason IS NULL);

-- Rejected decisions must carry a non-empty rejection reason.
ALTER TABLE public.product_moderation_reviews
  DROP CONSTRAINT IF EXISTS product_moderation_review_rejected_requires_reason;

ALTER TABLE public.product_moderation_reviews
  ADD CONSTRAINT product_moderation_review_rejected_requires_reason
  CHECK (decision <> 'rejected' OR (rejection_reason IS NOT NULL AND btrim(rejection_reason) <> ''));
