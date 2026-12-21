-- FISFIN: final security and index hardening for the balance import pipeline.
-- The UUID parser is called by RLS/storage policies and must have a fixed search_path.
CREATE OR REPLACE FUNCTION private.try_uuid(_v text)
RETURNS uuid
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog
AS $$
BEGIN
  RETURN _v::uuid;
EXCEPTION WHEN others THEN
  RETURN NULL;
END
$$;

REVOKE EXECUTE ON FUNCTION private.try_uuid(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.try_uuid(text) TO authenticated, service_role;

-- Cover foreign keys used for company-scoped access and referential checks.
CREATE INDEX IF NOT EXISTS balance_lines_company_id_idx
  ON public.balance_lines (company_id);
CREATE INDEX IF NOT EXISTS balance_import_issues_company_id_idx
  ON public.balance_import_issues (company_id);
CREATE INDEX IF NOT EXISTS profiles_active_company_id_idx
  ON public.profiles (active_company_id);
