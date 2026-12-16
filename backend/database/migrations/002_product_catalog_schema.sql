-- 002_product_catalog_schema.sql
-- Categories, products, product images, product options/values, variants,
-- variant option combinations, and publication / default-variant invariants.

-- 5. Categories
CREATE TABLE IF NOT EXISTS public.categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  icon_name TEXT,
  display_order INTEGER NOT NULL DEFAULT 0 CHECK (display_order >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

DROP TRIGGER IF EXISTS trg_categories_set_updated_at ON public.categories;
CREATE TRIGGER trg_categories_set_updated_at
  BEFORE UPDATE ON public.categories
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Seed the 8 approved ArtisanConnect product categories (taxonomy reference data only)
INSERT INTO public.categories (slug, name, icon_name, display_order)
VALUES
  ('traditional-clothing', 'Traditional Clothing', 'shirt-outline', 1),
  ('handwoven-textiles', 'Handwoven Textiles', 'layers-outline', 2),
  ('jewelry', 'Jewelry', 'diamond-outline', 3),
  ('pottery-ceramics', 'Pottery & Ceramics', 'cafe-outline', 4),
  ('baskets-weaving', 'Baskets & Weaving', 'basket-outline', 5),
  ('leather-crafts', 'Leather Crafts', 'briefcase-outline', 6),
  ('paintings-artwork', 'Paintings & Artwork', 'color-palette-outline', 7),
  ('home-decorations', 'Home Decorations', 'home-outline', 8)
ON CONFLICT (slug) DO NOTHING;

-- 6. Products
CREATE TABLE IF NOT EXISTS public.products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  artisan_profile_id UUID NOT NULL REFERENCES public.artisan_profiles(id) ON DELETE RESTRICT,
  category_id UUID NOT NULL REFERENCES public.categories(id) ON DELETE RESTRICT,
  name TEXT NOT NULL CHECK (char_length(btrim(name)) >= 2),
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL CHECK (char_length(btrim(description)) >= 1),
  base_price_etb NUMERIC(12, 2) NOT NULL CHECK (base_price_etb >= 0),
  materials JSONB NOT NULL DEFAULT '[]'::jsonb,
  craftsmanship TEXT,
  origin_region TEXT NOT NULL CHECK (char_length(btrim(origin_region)) >= 2),
  specifications JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_handmade BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending', 'published', 'rejected', 'archived')),
  rejection_reason TEXT,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

DROP TRIGGER IF EXISTS trg_products_set_updated_at ON public.products;
CREATE TRIGGER trg_products_set_updated_at
  BEFORE UPDATE ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Enforce: only approved artisans with active user accounts can publish products
CREATE OR REPLACE FUNCTION public.enforce_artisan_can_publish_product()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_verification_status TEXT;
  v_account_status TEXT;
  v_role TEXT;
BEGIN
  IF NEW.status = 'published' THEN
    SELECT ap.verification_status, u.account_status, u.role
    INTO v_verification_status, v_account_status, v_role
    FROM public.artisan_profiles ap
    JOIN public.users u ON u.id = ap.user_id
    WHERE ap.id = NEW.artisan_profile_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Artisan profile % does not exist', NEW.artisan_profile_id;
    END IF;

    IF v_verification_status <> 'approved' THEN
      RAISE EXCEPTION 'Only approved artisans can publish products (current verification_status: %)', v_verification_status;
    END IF;

    IF v_account_status <> 'active' THEN
      RAISE EXCEPTION 'Only active artisan accounts can publish products (current account_status: %)', v_account_status;
    END IF;

    IF v_role NOT IN ('artisan', 'admin') THEN
      RAISE EXCEPTION 'Account role % is not permitted to publish artisan products', v_role;
    END IF;

    IF NEW.published_at IS NULL THEN
      NEW.published_at := timezone('utc', now());
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_artisan_can_publish ON public.products;
CREATE TRIGGER trg_enforce_artisan_can_publish
  BEFORE INSERT OR UPDATE OF status, artisan_profile_id ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_artisan_can_publish_product();

-- 7. Product images (metadata only; binaries stored in Supabase Storage)
CREATE TABLE IF NOT EXISTS public.product_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  storage_bucket TEXT NOT NULL DEFAULT 'product-images',
  storage_path TEXT NOT NULL,
  alt_text TEXT NOT NULL,
  mime_type TEXT,
  file_size_bytes BIGINT CHECK (file_size_bytes IS NULL OR file_size_bytes > 0),
  display_order INTEGER NOT NULL DEFAULT 0 CHECK (display_order >= 0),
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT uq_product_image_path UNIQUE (product_id, storage_path)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_product_images_one_primary
  ON public.product_images (product_id)
  WHERE is_primary = TRUE;

-- 8. Product options (e.g., Size, Tibeb Border Color, Design Style)
CREATE TABLE IF NOT EXISTS public.product_options (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(btrim(name)) >= 1),
  is_required BOOLEAN NOT NULL DEFAULT TRUE,
  display_order INTEGER NOT NULL DEFAULT 0 CHECK (display_order >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT uq_product_option_name UNIQUE (product_id, name),
  CONSTRAINT uq_product_option_id_product UNIQUE (id, product_id)
);

-- 9. Product option values (e.g., S, M, L, Forest Green & Gold)
CREATE TABLE IF NOT EXISTS public.product_option_values (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  option_id UUID NOT NULL REFERENCES public.product_options(id) ON DELETE CASCADE,
  value TEXT NOT NULL CHECK (char_length(btrim(value)) >= 1),
  display_order INTEGER NOT NULL DEFAULT 0 CHECK (display_order >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT uq_option_value UNIQUE (option_id, value),
  CONSTRAINT uq_option_value_id_option UNIQUE (id, option_id)
);

-- 10. Product variants (each purchasable unit has its own price and stock)
CREATE TABLE IF NOT EXISTS public.product_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  sku TEXT UNIQUE,
  title TEXT NOT NULL DEFAULT 'Standard' CHECK (char_length(btrim(title)) >= 1),
  price_etb NUMERIC(12, 2) NOT NULL CHECK (price_etb >= 0),
  stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  combination_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT uq_variant_id_product UNIQUE (id, product_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_product_variants_one_default
  ON public.product_variants (product_id)
  WHERE is_default = TRUE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_product_variants_unique_combination
  ON public.product_variants (product_id, combination_key)
  WHERE combination_key IS NOT NULL;

DROP TRIGGER IF EXISTS trg_product_variants_set_updated_at ON public.product_variants;
CREATE TRIGGER trg_product_variants_set_updated_at
  BEFORE UPDATE ON public.product_variants
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Automatically create a default 'Standard' variant for every newly created product
CREATE OR REPLACE FUNCTION public.create_default_standard_variant()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  INSERT INTO public.product_variants (
    product_id,
    title,
    price_etb,
    stock_quantity,
    is_default,
    is_available,
    combination_key
  )
  VALUES (
    NEW.id,
    'Standard',
    NEW.base_price_etb,
    0,
    TRUE,
    TRUE,
    'standard'
  )
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_products_create_default_variant ON public.products;
CREATE TRIGGER trg_products_create_default_variant
  AFTER INSERT ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.create_default_standard_variant();

-- 11. Mapping between variants and their selected option values
CREATE TABLE IF NOT EXISTS public.variant_option_values (
  variant_id UUID NOT NULL REFERENCES public.product_variants(id) ON DELETE CASCADE,
  option_id UUID NOT NULL REFERENCES public.product_options(id) ON DELETE CASCADE,
  option_value_id UUID NOT NULL REFERENCES public.product_option_values(id) ON DELETE CASCADE,
  PRIMARY KEY (variant_id, option_id),
  CONSTRAINT uq_variant_option_value UNIQUE (variant_id, option_value_id)
);

-- Validate cross-table product ownership and sync canonical combination_key
-- to prevent duplicate variant combinations on the same product.
CREATE OR REPLACE FUNCTION public.validate_variant_option_value()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_variant_product_id UUID;
  v_option_product_id UUID;
  v_value_option_id UUID;
BEGIN
  SELECT product_id INTO v_variant_product_id
  FROM public.product_variants
  WHERE id = NEW.variant_id;

  SELECT product_id INTO v_option_product_id
  FROM public.product_options
  WHERE id = NEW.option_id;

  SELECT option_id INTO v_value_option_id
  FROM public.product_option_values
  WHERE id = NEW.option_value_id;

  IF v_value_option_id IS NULL OR v_value_option_id <> NEW.option_id THEN
    RAISE EXCEPTION 'Option value % does not belong to option %', NEW.option_value_id, NEW.option_id;
  END IF;

  IF v_variant_product_id IS NULL OR v_option_product_id IS NULL OR v_variant_product_id <> v_option_product_id THEN
    RAISE EXCEPTION 'Variant % and option % must belong to the same product', NEW.variant_id, NEW.option_id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_variant_option_value ON public.variant_option_values;
CREATE TRIGGER trg_validate_variant_option_value
  BEFORE INSERT OR UPDATE ON public.variant_option_values
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_variant_option_value();

CREATE OR REPLACE FUNCTION public.sync_variant_combination_key()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_target_variant_id UUID;
  v_new_key TEXT;
BEGIN
  v_target_variant_id := COALESCE(NEW.variant_id, OLD.variant_id);

  SELECT string_agg(option_value_id::text, ',' ORDER BY option_value_id::text)
  INTO v_new_key
  FROM public.variant_option_values
  WHERE variant_id = v_target_variant_id;

  UPDATE public.product_variants
  SET combination_key = CASE
    WHEN v_new_key IS NOT NULL THEN v_new_key
    WHEN is_default THEN 'standard'
    ELSE NULL
  END
  WHERE id = v_target_variant_id;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_variant_combination_key ON public.variant_option_values;
CREATE TRIGGER trg_sync_variant_combination_key
  AFTER INSERT OR UPDATE OR DELETE ON public.variant_option_values
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_variant_combination_key();
