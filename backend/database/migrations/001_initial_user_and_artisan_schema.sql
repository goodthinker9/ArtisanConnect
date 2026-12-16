-- 001_initial_user_and_artisan_schema.sql
-- User accounts linked to Supabase Auth, artisan profiles, verification documents,
-- and append-only admin verification decision reviews.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Shared updated_at trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = timezone('utc', now());
  RETURN NEW;
END;
$$;

-- 1. Application users linked 1:1 with Supabase Auth (auth.users)
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL CHECK (char_length(btrim(full_name)) >= 2),
  phone_number TEXT,
  role TEXT NOT NULL DEFAULT 'customer'
    CHECK (role IN ('customer', 'artisan', 'admin')),
  account_status TEXT NOT NULL DEFAULT 'active'
    CHECK (account_status IN ('active', 'suspended', 'deactivated')),
  avatar_path TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

DROP TRIGGER IF EXISTS trg_users_set_updated_at ON public.users;
CREATE TRIGGER trg_users_set_updated_at
  BEFORE UPDATE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Automatically provision a customer profile row when a Supabase Auth user is created.
-- Always defaults role to 'customer' and ignores any client-supplied role metadata.
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_full_name TEXT;
  v_email TEXT;
BEGIN
  v_email := COALESCE(NEW.email, NEW.id::text || '@placeholder.local');
  v_full_name := NULLIF(btrim(COALESCE(NEW.raw_user_meta_data->>'full_name', '')), '');
  IF v_full_name IS NULL OR char_length(v_full_name) < 2 THEN
    v_full_name := COALESCE(NULLIF(split_part(v_email, '@', 1), ''), 'ArtisanConnect User');
    IF char_length(v_full_name) < 2 THEN
      v_full_name := 'User ' || left(NEW.id::text, 6);
    END IF;
  END IF;

  INSERT INTO public.users (id, email, full_name, phone_number, role, account_status)
  VALUES (
    NEW.id,
    v_email,
    v_full_name,
    NULLIF(btrim(COALESCE(NEW.phone, '')), ''),
    'customer',
    'active'
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_auth_user();

-- 2. Artisan profiles (verification status kept separate from users.account_status)
CREATE TABLE IF NOT EXISTS public.artisan_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE CASCADE,
  business_name TEXT NOT NULL CHECK (char_length(btrim(business_name)) >= 2),
  slug TEXT NOT NULL UNIQUE,
  craft_specialty TEXT NOT NULL CHECK (char_length(btrim(craft_specialty)) >= 2),
  bio TEXT,
  region TEXT NOT NULL CHECK (char_length(btrim(region)) >= 2),
  city TEXT NOT NULL CHECK (char_length(btrim(city)) >= 2),
  profile_image_bucket TEXT NOT NULL DEFAULT 'artisan-profiles',
  profile_image_path TEXT,
  profile_image_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  verification_status TEXT NOT NULL DEFAULT 'not_submitted'
    CHECK (verification_status IN ('not_submitted', 'pending', 'approved', 'rejected', 'suspended')),
  is_accepting_orders BOOLEAN NOT NULL DEFAULT TRUE,
  verified_at TIMESTAMPTZ,
  verified_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

DROP TRIGGER IF EXISTS trg_artisan_profiles_set_updated_at ON public.artisan_profiles;
CREATE TRIGGER trg_artisan_profiles_set_updated_at
  BEFORE UPDATE ON public.artisan_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 3. Artisan verification documents (private storage metadata, supports resubmissions by round)
CREATE TABLE IF NOT EXISTS public.artisan_verification_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  artisan_profile_id UUID NOT NULL REFERENCES public.artisan_profiles(id) ON DELETE CASCADE,
  submission_round INTEGER NOT NULL DEFAULT 1 CHECK (submission_round >= 1),
  document_type TEXT NOT NULL
    CHECK (document_type IN ('national_id', 'business_license', 'craft_certificate', 'workshop_photo', 'other')),
  storage_bucket TEXT NOT NULL DEFAULT 'artisan-verification-documents',
  storage_path TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0),
  document_status TEXT NOT NULL DEFAULT 'submitted'
    CHECK (document_status IN ('submitted', 'accepted', 'rejected', 'superseded')),
  notes TEXT,
  uploaded_by UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT uq_verification_doc_path UNIQUE (artisan_profile_id, storage_path)
);

DROP TRIGGER IF EXISTS trg_verification_docs_set_updated_at ON public.artisan_verification_documents;
CREATE TRIGGER trg_verification_docs_set_updated_at
  BEFORE UPDATE ON public.artisan_verification_documents
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 4. Append-only audit history of admin verification decisions
CREATE TABLE IF NOT EXISTS public.artisan_verification_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  artisan_profile_id UUID NOT NULL REFERENCES public.artisan_profiles(id) ON DELETE CASCADE,
  reviewer_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  previous_status TEXT NOT NULL
    CHECK (previous_status IN ('not_submitted', 'pending', 'approved', 'rejected', 'suspended')),
  decision TEXT NOT NULL
    CHECK (decision IN ('approved', 'rejected', 'suspended', 'reopened_pending')),
  submission_round INTEGER NOT NULL DEFAULT 1 CHECK (submission_round >= 1),
  review_notes TEXT NOT NULL CHECK (char_length(btrim(review_notes)) > 0),
  rejection_reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- Preserve every verification decision by disallowing edits/deletes on review records
CREATE OR REPLACE FUNCTION public.prevent_verification_review_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'artisan_verification_reviews is append-only and cannot be modified or deleted';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_verification_review_mutation ON public.artisan_verification_reviews;
CREATE TRIGGER trg_prevent_verification_review_mutation
  BEFORE UPDATE OR DELETE ON public.artisan_verification_reviews
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_verification_review_mutation();

-- When an artisan submits or resubmits verification docs while not_submitted or rejected,
-- safely transition their profile status to 'pending' for admin review.
CREATE OR REPLACE FUNCTION public.handle_verification_doc_submission()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.artisan_profiles
  SET verification_status = 'pending'
  WHERE id = NEW.artisan_profile_id
    AND verification_status IN ('not_submitted', 'rejected');

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_verification_doc_submitted ON public.artisan_verification_documents;
CREATE TRIGGER trg_verification_doc_submitted
  AFTER INSERT ON public.artisan_verification_documents
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_verification_doc_submission();
