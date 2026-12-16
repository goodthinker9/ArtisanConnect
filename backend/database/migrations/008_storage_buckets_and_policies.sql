-- 008_storage_buckets_and_policies.sql
-- Supabase Storage buckets and access policies for product images,
-- artisan profile images, and strictly private verification documents.

-- 1. Provision Storage buckets idempotently
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'product-images',
    'product-images',
    TRUE,
    5242880, -- 5 MB
    ARRAY['image/jpeg', 'image/png', 'image/webp']
  ),
  (
    'artisan-profiles',
    'artisan-profiles',
    TRUE,
    5242880, -- 5 MB
    ARRAY['image/jpeg', 'image/png', 'image/webp']
  ),
  (
    'artisan-verification-documents',
    'artisan-verification-documents',
    FALSE, -- strictly private
    10485760, -- 10 MB
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
  )
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 2. Storage object policies (objects use {auth.uid()}/<filename> path ownership)

-- Public read access for product images
DROP POLICY IF EXISTS product_images_public_read ON storage.objects;
CREATE POLICY product_images_public_read ON storage.objects
  FOR SELECT
  USING (bucket_id = 'product-images');

DROP POLICY IF EXISTS product_images_artisan_insert ON storage.objects;
CREATE POLICY product_images_artisan_insert ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'product-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND (public.current_artisan_profile_id() IS NOT NULL OR public.is_admin())
  );

DROP POLICY IF EXISTS product_images_artisan_update ON storage.objects;
CREATE POLICY product_images_artisan_update ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'product-images'
    AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_admin())
  )
  WITH CHECK (
    bucket_id = 'product-images'
    AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_admin())
  );

DROP POLICY IF EXISTS product_images_artisan_delete ON storage.objects;
CREATE POLICY product_images_artisan_delete ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'product-images'
    AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_admin())
  );

-- Public read access for artisan profile images
DROP POLICY IF EXISTS artisan_profiles_public_read ON storage.objects;
CREATE POLICY artisan_profiles_public_read ON storage.objects
  FOR SELECT
  USING (bucket_id = 'artisan-profiles');

DROP POLICY IF EXISTS artisan_profiles_owner_insert ON storage.objects;
CREATE POLICY artisan_profiles_owner_insert ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'artisan-profiles'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS artisan_profiles_owner_update ON storage.objects;
CREATE POLICY artisan_profiles_owner_update ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'artisan-profiles'
    AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_admin())
  )
  WITH CHECK (
    bucket_id = 'artisan-profiles'
    AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_admin())
  );

DROP POLICY IF EXISTS artisan_profiles_owner_delete ON storage.objects;
CREATE POLICY artisan_profiles_owner_delete ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'artisan-profiles'
    AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_admin())
  );

-- Strictly private verification documents: NEVER publicly readable
DROP POLICY IF EXISTS verification_docs_private_select ON storage.objects;
CREATE POLICY verification_docs_private_select ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'artisan-verification-documents'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin()
    )
  );

DROP POLICY IF EXISTS verification_docs_owner_insert ON storage.objects;
CREATE POLICY verification_docs_owner_insert ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'artisan-verification-documents'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS verification_docs_admin_update ON storage.objects;
CREATE POLICY verification_docs_admin_update ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'artisan-verification-documents'
    AND public.is_admin()
  )
  WITH CHECK (
    bucket_id = 'artisan-verification-documents'
    AND public.is_admin()
  );

DROP POLICY IF EXISTS verification_docs_admin_delete ON storage.objects;
CREATE POLICY verification_docs_admin_delete ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'artisan-verification-documents'
    AND public.is_admin()
  );
