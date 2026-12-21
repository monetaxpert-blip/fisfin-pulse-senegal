-- FISFIN 0014: authorize company scope before parent-row lookup/locking.
CREATE OR REPLACE FUNCTION public.balance_imports_lock_parent_rows()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT'
     AND auth.uid() IS NOT NULL
     AND NOT private.has_company_access(auth.uid(), NEW.company_id) THEN
    RAISE EXCEPTION 'Accès non autorisé à cette entreprise.'
      USING ERRCODE = '42501';
  END IF;

  PERFORM 1 FROM public.companies WHERE id = NEW.company_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Entreprise introuvable pour cet import.' USING ERRCODE = 'FS013';
  END IF;

  PERFORM 1 FROM public.fiscal_years
   WHERE id = NEW.fiscal_year_id AND company_id = NEW.company_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'L''exercice choisi n''appartient pas à cette entreprise.'
      USING ERRCODE = 'FS013';
  END IF;

  RETURN NEW;
END;
$$;
