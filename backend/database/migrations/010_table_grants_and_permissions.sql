-- 010_table_grants_and_permissions.sql
-- Explicit least-privilege GRANT/REVOKE configuration for anon, authenticated,
-- and service_role across all ArtisanConnect tables, sequences, and functions.

-- 1. Remove overly broad default TRUNCATE / REFERENCES / TRIGGER grants from untrusted roles
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated;

-- Keep schema_migrations private to postgres / service_role
GRANT ALL ON TABLE public.schema_migrations TO postgres, service_role;

-- 2. Grant full table/sequence privileges to service_role (backend server)
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;

-- 3. Anon role: read-only access ONLY to public catalog & visible reviews (enforced by RLS)
GRANT SELECT ON TABLE
  public.categories,
  public.artisan_profiles,
  public.products,
  public.product_images,
  public.product_options,
  public.product_option_values,
  public.product_variants,
  public.variant_option_values,
  public.reviews
TO anon;

-- 4. Authenticated role: scoped CRUD privileges (strictly filtered by RLS + triggers)
GRANT SELECT, UPDATE ON TABLE public.users TO authenticated;

GRANT SELECT, INSERT, UPDATE ON TABLE
  public.artisan_profiles,
  public.artisan_verification_documents
TO authenticated;

GRANT SELECT, INSERT ON TABLE public.artisan_verification_reviews TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.categories,
  public.products,
  public.product_images,
  public.product_options,
  public.product_option_values,
  public.product_variants,
  public.variant_option_values,
  public.carts,
  public.cart_items,
  public.addresses,
  public.orders,
  public.order_items,
  public.order_addresses,
  public.payments,
  public.deliveries,
  public.delivery_tracking_events,
  public.reviews
TO authenticated;

GRANT USAGE, SELECT ON SEQUENCE public.order_reference_seq TO authenticated;

-- Execute permissions for RLS helper functions and cart/order RPCs
GRANT EXECUTE ON FUNCTION
  public.current_app_role(),
  public.is_admin(),
  public.current_artisan_profile_id(),
  public.is_trusted_backend_actor(),
  public.customer_owns_order(UUID),
  public.artisan_has_order(UUID)
TO anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
  public.upsert_cart_item(UUID, UUID, INTEGER),
  public.create_order_from_cart(UUID, UUID)
TO service_role;
