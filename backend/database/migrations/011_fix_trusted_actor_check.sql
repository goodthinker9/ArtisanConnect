-- 011_fix_trusted_actor_check.sql
-- Ensure is_trusted_backend_actor() runs as SECURITY INVOKER so current_user
-- reflects the actual invoking database role ('authenticated' vs 'postgres'/'service_role')
-- rather than elevating to the function owner.

CREATE OR REPLACE FUNCTION public.is_trusted_backend_actor()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT
    current_user IN ('postgres', 'supabase_admin')
    OR COALESCE(auth.role(), '') = 'service_role'
    OR public.is_admin();
$$;

GRANT EXECUTE ON FUNCTION public.is_trusted_backend_actor()
TO anon, authenticated, service_role;
