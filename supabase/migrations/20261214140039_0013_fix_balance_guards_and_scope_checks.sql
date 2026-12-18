-- FISFIN 0013: correct child trigger record access and prevent company-scope error leakage.
-- Additive hardening only; no existing accounting data is rewritten.

CREATE OR REPLACE FUNCTION public.balance_children_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  parent public.balance_imports;
  r record;
BEGIN
  r := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;

  SELECT * INTO parent
    FROM public.balance_imports
   WHERE id = r.import_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Import introuvable.' USING ERRCODE = 'FS012';
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.company_id := parent.company_id;
    IF parent.status NOT IN ('brouillon', 'analyse') THEN
      RAISE EXCEPTION 'Une balance validée, remplacée ou archivée ne peut pas être modifiée.'
        USING ERRCODE = 'FS012';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF parent.status NOT IN ('brouillon', 'analyse') THEN
      RAISE EXCEPTION 'Une balance validée, remplacée ou archivée ne peut pas être modifiée.'
        USING ERRCODE = 'FS012';
    END IF;
    RETURN OLD;
  END IF;

  -- Do not reference issue-only columns on balance_lines records:
  -- PL/pgSQL may evaluate record fields even when a combined AND is false.
  IF TG_TABLE_NAME = 'balance_import_issues' THEN
    IF parent.status = 'analyse'
       AND (NEW.import_id, NEW.company_id, NEW.source_row, NEW.code, NEW.severity, NEW.message, NEW.details, NEW.created_at)
           IS NOT DISTINCT FROM
           (OLD.import_id, OLD.company_id, OLD.source_row, OLD.code, OLD.severity, OLD.message, OLD.details, OLD.created_at) THEN
      RETURN NEW;
    END IF;
  END IF;

  RAISE EXCEPTION 'Les lignes et anomalies d''un import ne peuvent pas être modifiées.'
    USING ERRCODE = 'FS012';
END;
$$;

CREATE OR REPLACE FUNCTION public.balance_imports_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  fy public.fiscal_years;
  expected_end date;
  ok_transition boolean;
BEGIN
  -- Check authorization before looking up the requested fiscal year/company.
  -- This avoids disclosing whether another user's company/year exists.
  IF TG_OP = 'INSERT'
     AND auth.uid() IS NOT NULL
     AND NOT private.has_company_access(auth.uid(), NEW.company_id) THEN
    RAISE EXCEPTION 'Accès non autorisé à cette entreprise.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO fy FROM public.fiscal_years WHERE id = NEW.fiscal_year_id;
  IF NOT FOUND OR fy.company_id <> NEW.company_id THEN
    RAISE EXCEPTION 'L''exercice choisi n''appartient pas à cette entreprise.' USING ERRCODE = 'FS013';
  END IF;
  IF private.company_is_archived(NEW.company_id) THEN
    RAISE EXCEPTION 'Entreprise archivée : restaurez-la avant toute opération d''import.' USING ERRCODE = 'FS007';
  END IF;
  IF fy.status = 'cloture' THEN
    RAISE EXCEPTION 'Exercice clôturé : rouvrez-le avec un motif avant d''importer ou de modifier une balance.'
      USING ERRCODE = 'FS010';
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.status := 'brouillon'; NEW.is_reference := false; NEW.version := 1;
    NEW.supersedes_import_id := NULL; NEW.replacement_reason := NULL;
    NEW.file_path := NULL; NEW.file_sha256 := NULL; NEW.content_sha256 := NULL;
    NEW.parser_version := NULL; NEW.summary := '{}'::jsonb; NEW.analysed_at := NULL;
    NEW.validated_by := NULL; NEW.validated_at := NULL; NEW.archived_by := NULL;
    NEW.archived_at := NULL; NEW.archive_reason := NULL; NEW.abandoned_at := NULL;
    NEW.created_at := now(); NEW.updated_at := now();
    NEW.currency := (SELECT currency FROM public.companies WHERE id = NEW.company_id);
    IF auth.uid() IS NOT NULL THEN NEW.created_by := auth.uid(); END IF;

    IF NEW.period_start < fy.start_date OR NEW.period_end > fy.end_date THEN
      RAISE EXCEPTION 'La période doit être comprise dans l''exercice (% au %).', fy.start_date, fy.end_date USING ERRCODE = 'FS013';
    END IF;
    IF NEW.balance_type = 'annuelle' THEN
      IF NEW.period_start <> fy.start_date OR NEW.period_end <> fy.end_date THEN
        RAISE EXCEPTION 'Une balance annuelle couvre l''exercice complet (% au %).', fy.start_date, fy.end_date USING ERRCODE = 'FS013';
      END IF;
    ELSE
      expected_end := least((date_trunc('month', NEW.period_end) + interval '1 month - 1 day')::date, fy.end_date);
      IF NEW.period_end <> expected_end THEN
        RAISE EXCEPTION 'Une balance mensuelle se termine le dernier jour du mois (ou à la fin de l''exercice).' USING ERRCODE = 'FS013';
      END IF;
      IF NEW.amount_basis = 'cumulee' AND NEW.period_start <> fy.start_date THEN
        RAISE EXCEPTION 'Une balance cumulée commence au début de l''exercice (%).', fy.start_date USING ERRCODE = 'FS013';
      END IF;
      IF NEW.amount_basis = 'periodique'
         AND NEW.period_start <> greatest(date_trunc('month', NEW.period_end)::date, fy.start_date) THEN
        RAISE EXCEPTION 'Une balance de mouvements mensuels couvre un seul mois.' USING ERRCODE = 'FS013';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF (NEW.company_id, NEW.fiscal_year_id, NEW.balance_type, NEW.amount_basis, NEW.period_start, NEW.period_end,
      NEW.currency, NEW.created_by, NEW.created_at, NEW.file_name, NEW.file_size)
     IS DISTINCT FROM
     (OLD.company_id, OLD.fiscal_year_id, OLD.balance_type, OLD.amount_basis, OLD.period_start, OLD.period_end,
      OLD.currency, OLD.created_by, OLD.created_at, OLD.file_name, OLD.file_size) THEN
    RAISE EXCEPTION 'Les informations d''identification d''un import ne peuvent pas être modifiées.' USING ERRCODE = 'FS012';
  END IF;

  ok_transition := NEW.status = OLD.status
    OR (OLD.status = 'brouillon' AND NEW.status IN ('analyse', 'abandonne'))
    OR (OLD.status = 'analyse' AND NEW.status IN ('brouillon', 'valide', 'abandonne'))
    OR (OLD.status = 'valide' AND NEW.status IN ('remplace', 'archive'));
  IF NOT ok_transition OR (OLD.status IN ('remplace', 'archive', 'abandonne') AND NEW IS DISTINCT FROM OLD) THEN
    RAISE EXCEPTION 'Changement de statut d''import non autorisé (% vers %).', OLD.status, NEW.status USING ERRCODE = 'FS011';
  END IF;

  IF OLD.status NOT IN ('brouillon', 'analyse')
     AND (NEW.file_path, NEW.file_sha256, NEW.content_sha256, NEW.sheet_name, NEW.header_row, NEW.column_mapping,
          NEW.excluded_rows, NEW.parser_version, NEW.summary, NEW.analysed_at, NEW.version, NEW.supersedes_import_id,
          NEW.replacement_reason, NEW.validated_by, NEW.validated_at)
         IS DISTINCT FROM
         (OLD.file_path, OLD.file_sha256, OLD.content_sha256, OLD.sheet_name, OLD.header_row, OLD.column_mapping,
          OLD.excluded_rows, OLD.parser_version, OLD.summary, OLD.analysed_at, OLD.version, OLD.supersedes_import_id,
          OLD.replacement_reason, OLD.validated_by, OLD.validated_at) THEN
    RAISE EXCEPTION 'Une balance validée, remplacée ou archivée ne peut pas être modifiée.' USING ERRCODE = 'FS012';
  END IF;
  IF NEW.status <> 'valide' THEN NEW.is_reference := false; END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
