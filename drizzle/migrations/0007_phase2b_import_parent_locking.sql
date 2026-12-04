-- FISFIN Phase 2B hardening: serialize imports against company archive and fiscal-year closure.
-- This closes the race where an import could be created while its company/year is being archived/closed.
-- The existing balance_imports_guard remains the business-rule authority; this trigger acquires
-- parent-row locks first. SECURITY INVOKER preserves the caller's RLS visibility on owned parent rows.

CREATE OR REPLACE FUNCTION public.balance_imports_lock_parent_rows()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  PERFORM 1
    FROM public.companies
   WHERE id = NEW.company_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Entreprise introuvable pour cet import.'
      USING ERRCODE = 'FS013';
  END IF;

  PERFORM 1
    FROM public.fiscal_years
   WHERE id = NEW.fiscal_year_id
     AND company_id = NEW.company_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'L''exercice choisi n''appartient pas à cette entreprise.'
      USING ERRCODE = 'FS013';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.balance_imports_lock_parent_rows() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS balance_imports_00_lock_parent_rows ON public.balance_imports;
CREATE TRIGGER balance_imports_00_lock_parent_rows
  BEFORE INSERT OR UPDATE ON public.balance_imports
  FOR EACH ROW
  EXECUTE FUNCTION public.balance_imports_lock_parent_rows();

COMMENT ON FUNCTION public.balance_imports_lock_parent_rows() IS
  'Sérialise les écritures d''import avec l''archivage entreprise et la clôture exercice en verrouillant les lignes parentes.';
