-- Duplicate fingerprints are period-scoped: identical balances can legitimately recur in another month.
CREATE OR REPLACE FUNCTION public.validate_balance_import(
  _import_id uuid,
  _replace boolean DEFAULT false,
  _reason text DEFAULT NULL::text,
  _make_reference boolean DEFAULT false
)
RETURNS public.balance_imports
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  imp public.balance_imports;
  prev public.balance_imports;
  ref_id uuid;
  n int;
BEGIN
  imp := private.lock_import_for_caller(_import_id);
  IF imp.status <> 'analyse' THEN
    RAISE EXCEPTION 'Seul un import analysé peut être validé.' USING ERRCODE = 'FS011';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(imp.fiscal_year_id::text || imp.period_start::text || imp.period_end::text));

  SELECT count(*) INTO n
    FROM public.balance_import_issues
   WHERE import_id = imp.id AND severity = 'bloquant';
  IF n > 0 THEN
    RAISE EXCEPTION 'Des anomalies bloquantes empêchent la validation (%).', n USING ERRCODE = 'FS015';
  END IF;

  SELECT count(*) INTO n
    FROM public.balance_import_issues
   WHERE import_id = imp.id AND severity = 'a_verifier' AND acknowledged_at IS NULL;
  IF n > 0 THEN
    RAISE EXCEPTION 'Toutes les anomalies à vérifier doivent être confirmées (% restantes).', n USING ERRCODE = 'FS016';
  END IF;

  IF imp.file_sha256 IS NULL OR imp.content_sha256 IS NULL OR imp.analysed_at IS NULL THEN
    RAISE EXCEPTION 'L''analyse de cet import est incomplète.' USING ERRCODE = 'FS011';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.balance_imports existing
     WHERE existing.company_id = imp.company_id
       AND existing.fiscal_year_id = imp.fiscal_year_id
       AND existing.period_start = imp.period_start
       AND existing.period_end = imp.period_end
       AND existing.balance_type = imp.balance_type
       AND existing.amount_basis = imp.amount_basis
       AND existing.status = 'valide'
       AND existing.id <> imp.id
       AND (existing.file_sha256 = imp.file_sha256 OR existing.content_sha256 = imp.content_sha256)
  ) THEN
    RAISE EXCEPTION 'Ce fichier ou ce contenu a déjà été importé pour cette période.' USING ERRCODE = 'FS017';
  END IF;

  SELECT * INTO prev
    FROM public.balance_imports
   WHERE fiscal_year_id = imp.fiscal_year_id
     AND balance_type = imp.balance_type
     AND amount_basis = imp.amount_basis
     AND period_start = imp.period_start
     AND period_end = imp.period_end
     AND status = 'valide'
   FOR UPDATE;

  IF FOUND THEN
    IF NOT coalesce(_replace, false) THEN
      RAISE EXCEPTION 'Une balance validée existe déjà pour cette période. Choisissez explicitement de la remplacer, avec un motif.' USING ERRCODE = 'FS014';
    END IF;
    IF _reason IS NULL OR char_length(btrim(_reason)) NOT BETWEEN 10 AND 500 THEN
      RAISE EXCEPTION 'Un motif de 10 à 500 caractères est obligatoire.' USING ERRCODE = 'FS018';
    END IF;
    UPDATE public.balance_imports SET status = 'remplace', is_reference = false WHERE id = prev.id;
    imp.version := prev.version + 1;
    imp.supersedes_import_id := prev.id;
    imp.replacement_reason := btrim(_reason);
  END IF;

  SELECT id INTO ref_id
    FROM public.balance_imports
   WHERE fiscal_year_id = imp.fiscal_year_id
     AND period_start = imp.period_start
     AND period_end = imp.period_end
     AND is_reference
   FOR UPDATE;

  IF ref_id IS NOT NULL AND coalesce(_make_reference, false) THEN
    UPDATE public.balance_imports SET is_reference = false WHERE id = ref_id;
    ref_id := NULL;
  END IF;

  UPDATE public.balance_imports
     SET status = 'valide',
         validated_by = auth.uid(),
         validated_at = now(),
         version = imp.version,
         supersedes_import_id = imp.supersedes_import_id,
         replacement_reason = imp.replacement_reason,
         is_reference = (ref_id IS NULL)
   WHERE id = imp.id
   RETURNING * INTO imp;

  RETURN imp;
END
$function$;
