-- FISFIN Phase 2B hardening: protect immutable import records and source files.
-- Additive only. Does not alter existing data or grants.
--
-- RLS policies do not protect against service_role because it bypasses RLS.
-- These triggers enforce the immutability invariant at the database layer.

CREATE OR REPLACE FUNCTION public.prevent_balance_import_delete()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'Un import comptable ne peut jamais être supprimé. Utilisez le retrait ou l''abandon avec traçabilité.'
    USING ERRCODE = 'FS022';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.prevent_balance_import_delete() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS balance_imports_immutable_delete ON public.balance_imports;
CREATE TRIGGER balance_imports_immutable_delete
  BEFORE DELETE ON public.balance_imports
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_balance_import_delete();

-- Storage RLS restrictions in migration 0005 cover authenticated/anon roles,
-- but service_role bypasses RLS. This trigger also rejects privileged UPDATE/DELETE.
CREATE OR REPLACE FUNCTION public.prevent_balance_source_object_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.bucket_id = 'balances' THEN
      RAISE EXCEPTION 'Un fichier source comptable du bucket balances ne peut pas être supprimé.'
        USING ERRCODE = 'FS023';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.bucket_id = 'balances' OR NEW.bucket_id = 'balances' THEN
    RAISE EXCEPTION 'Un fichier source comptable du bucket balances ne peut pas être modifié ou déplacé.'
      USING ERRCODE = 'FS023';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.prevent_balance_source_object_mutation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS balances_source_immutable ON storage.objects;
CREATE TRIGGER balances_source_immutable
  BEFORE UPDATE OR DELETE ON storage.objects
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_balance_source_object_mutation();

COMMENT ON FUNCTION public.prevent_balance_import_delete() IS
  'Empêche toute suppression d''un import, y compris par service_role ; utiliser archive/abandon.';
COMMENT ON FUNCTION public.prevent_balance_source_object_mutation() IS
  'Empêche UPDATE/DELETE des objets du bucket balances, y compris par service_role.';
