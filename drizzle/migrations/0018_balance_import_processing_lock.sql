-- FISFIN 0018: private server-side lock for balance reprocessing.
-- No client role can read or modify this table; the service role owns the lock lifecycle.
CREATE TABLE public.balance_import_processing_locks (
  import_id uuid PRIMARY KEY REFERENCES public.balance_imports(id) ON DELETE CASCADE,
  token uuid NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE public.balance_import_processing_locks ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE public.balance_import_processing_locks FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT ALL ON TABLE public.balance_import_processing_locks TO service_role;
--> statement-breakpoint
CREATE INDEX balance_import_processing_locks_started_idx
  ON public.balance_import_processing_locks (started_at);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION private.guard_balance_import_processing()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO pg_catalog
AS $function$
DECLARE
  lock_exists boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM public.balance_import_processing_locks
    WHERE import_id = OLD.id
  ) INTO lock_exists;

  IF lock_exists AND TG_OP = 'UPDATE' AND NEW.status = 'valide' THEN
    RAISE EXCEPTION 'Cet import est encore en cours de traitement par le serveur.'
      USING ERRCODE = '55000';
  END IF;

  IF lock_exists AND auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Cet import est verrouillé pendant son retraitement serveur.'
      USING ERRCODE = '55000';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER balance_imports_processing_guard
  BEFORE UPDATE OR DELETE ON public.balance_imports
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_balance_import_processing();
--> statement-breakpoint
REVOKE ALL ON FUNCTION private.guard_balance_import_processing() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION private.guard_balance_import_child_processing()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO pg_catalog
AS $function$
DECLARE
  v_locked boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.balance_import_processing_locks WHERE import_id = NEW.import_id
    ) INTO v_locked;
  ELSIF TG_OP = 'DELETE' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.balance_import_processing_locks WHERE import_id = OLD.import_id
    ) INTO v_locked;
  ELSE
    SELECT EXISTS (
      SELECT 1 FROM public.balance_import_processing_locks
      WHERE import_id = OLD.import_id OR import_id = NEW.import_id
    ) INTO v_locked;
  END IF;

  IF v_locked AND auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Les lignes de cet import sont verrouillées pendant le retraitement serveur.'
      USING ERRCODE = '55000';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER balance_lines_processing_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.balance_lines
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_balance_import_child_processing();
--> statement-breakpoint
CREATE TRIGGER balance_import_issues_processing_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.balance_import_issues
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_balance_import_child_processing();
--> statement-breakpoint
REVOKE ALL ON FUNCTION private.guard_balance_import_child_processing() FROM PUBLIC, anon, authenticated;
