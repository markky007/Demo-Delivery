-- ============================================================================
-- Migration 00037: Festival theme for the customer ordering UI
-- ============================================================================
-- The owner can switch a seasonal theme (e.g. 'christmas') on/off for customers.
-- Default is ON. Writes go through the existing owner-only RLS policy on
-- restaurants; customers (anon) read only the two theme fields through an RPC.

ALTER TABLE public.restaurants
  ADD COLUMN IF NOT EXISTS festival_theme_enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS festival_theme TEXT NOT NULL DEFAULT 'christmas';

CREATE OR REPLACE FUNCTION public.get_customer_theme()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'enabled', r.festival_theme_enabled,
    'theme', r.festival_theme
  )
  FROM public.restaurants r
  ORDER BY r.created_at
  LIMIT 1;
$$;

REVOKE EXECUTE ON FUNCTION public.get_customer_theme() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_customer_theme() TO anon, authenticated, service_role;
