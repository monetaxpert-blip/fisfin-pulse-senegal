-- Avoid locking an import belonging to another company before authorization is checked.
CREATE OR REPLACE FUNCTION private.lock_import_for_caller(_import_id uuid)
RETURNS public.balance_imports
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $function$
DECLARE
  imp public.balance_imports;
BEGIN
  SELECT *
    INTO imp
    FROM public.balance_imports
   WHERE id = _import_id
     AND private.has_company_access(auth.uid(), company_id)
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Import introuvable ou accès non autorisé.' USING ERRCODE = '42501';
  END IF;

  RETURN imp;
END
$function$;

REVOKE EXECUTE ON FUNCTION private.lock_import_for_caller(uuid) FROM PUBLIC, anon, authenticated;
