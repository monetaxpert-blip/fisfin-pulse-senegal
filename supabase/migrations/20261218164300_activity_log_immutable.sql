-- Keep the audit trail append-only, including for privileged application roles.
CREATE OR REPLACE FUNCTION public.prevent_activity_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  RAISE EXCEPTION 'Le journal d’activité est immuable : modification et suppression interdites.'
    USING ERRCODE = 'FS023';
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.prevent_activity_log_mutation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS activity_log_immutable ON public.activity_log;
CREATE TRIGGER activity_log_immutable
  BEFORE UPDATE OR DELETE ON public.activity_log
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_activity_log_mutation();
