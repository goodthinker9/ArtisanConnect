-- 022_fix_delivery_delete_guard.sql
-- Fix guard_deliveries_direct_write() so DELETE operations return OLD.
-- The previous RETURN NEW returned NULL for DELETE, which silently cancelled trusted deletes.

CREATE OR REPLACE FUNCTION public.guard_deliveries_direct_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF NOT (
    current_user IN ('postgres', 'supabase_admin')
    OR COALESCE(auth.role(), '') = 'service_role'
  ) THEN
    RAISE EXCEPTION 'deliveries writes are only allowed through trusted backend RPCs';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

-- Preserve ownership and grants.
ALTER FUNCTION public.guard_deliveries_direct_write() OWNER TO postgres;

REVOKE ALL ON FUNCTION public.guard_deliveries_direct_write() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.guard_deliveries_direct_write() TO service_role;
