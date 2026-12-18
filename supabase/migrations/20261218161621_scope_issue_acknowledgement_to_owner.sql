-- Do not reveal whether another company's issue UUID exists before access checks.
CREATE OR REPLACE FUNCTION public.acknowledge_balance_issue(_issue_id uuid, _note text DEFAULT NULL::text)
RETURNS public.balance_import_issues
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  iss public.balance_import_issues;
  imp public.balance_imports;
BEGIN
  SELECT *
    INTO iss
    FROM public.balance_import_issues
   WHERE id = _issue_id
     AND private.has_company_access(auth.uid(), company_id);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Anomalie introuvable ou accès non autorisé.' USING ERRCODE = '42501';
  END IF;

  imp := private.lock_import_for_caller(iss.import_id);

  IF iss.severity <> 'a_verifier' THEN
    RAISE EXCEPTION 'Seule une anomalie à vérifier peut être confirmée. Une anomalie bloquante doit être corrigée.' USING ERRCODE = 'FS015';
  END IF;
  IF imp.status <> 'analyse' THEN
    RAISE EXCEPTION 'Cet import n''est plus en cours de vérification.' USING ERRCODE = 'FS011';
  END IF;
  IF _note IS NOT NULL AND char_length(_note) > 500 THEN
    RAISE EXCEPTION 'Commentaire limité à 500 caractères.' USING ERRCODE = '23514';
  END IF;

  UPDATE public.balance_import_issues
     SET acknowledged_by = auth.uid(),
         acknowledged_at = now(),
         acknowledgement_note = nullif(btrim(coalesce(_note, '')), '')
   WHERE id = iss.id AND acknowledged_at IS NULL
   RETURNING * INTO iss;

  IF iss.id IS NULL THEN
    SELECT * INTO iss FROM public.balance_import_issues WHERE id = _issue_id;
  END IF;

  RETURN iss;
END
$function$;
