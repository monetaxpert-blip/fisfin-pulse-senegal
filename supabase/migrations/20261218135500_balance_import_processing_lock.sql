-- FISFIN 0018: prevent concurrent server-side reprocessing of the same import.
ALTER TABLE public.balance_imports
  ADD COLUMN processing_token uuid,
  ADD COLUMN processing_started_at timestamptz;
--> statement-breakpoint
CREATE INDEX balance_imports_processing_started_idx
  ON public.balance_imports (processing_started_at)
  WHERE processing_token IS NOT NULL;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION private.guard_balance_import_processing_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO pg_catalog
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.processing_token := NULL;
    NEW.processing_started_at := NULL;
    RETURN NEW;
  END IF;

  IF auth.uid() IS NOT NULL
     AND (NEW.processing_token, NEW.processing_started_at)
         IS DISTINCT FROM
         (OLD.processing_token, OLD.processing_started_at) THEN
    RAISE EXCEPTION 'Les verrous de traitement d''un import sont gérés exclusivement par le serveur.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER balance_import_processing_fields_guard
  BEFORE INSERT OR UPDATE ON public.balance_imports
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_balance_import_processing_fields();
--> statement-breakpoint
REVOKE ALL ON FUNCTION private.guard_balance_import_processing_fields() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.prevent_validation_while_processing()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO pg_catalog
AS $function$
BEGIN
  IF NEW.status = 'valide' AND OLD.processing_token IS NOT NULL THEN
    RAISE EXCEPTION 'Cet import est encore en cours de traitement par le serveur.'
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER balance_imports_processing_validation_guard
  BEFORE UPDATE OF status ON public.balance_imports
  FOR EACH ROW
  EXECUTE FUNCTION private.prevent_validation_while_processing();
--> statement-breakpoint
REVOKE ALL ON FUNCTION private.prevent_validation_while_processing() FROM PUBLIC, anon, authenticated;
