-- FISFIN security and processing-lock regression checks.
DO $$
DECLARE
  v_table regclass;
BEGIN
  IF to_regclass('public.fiscal_obligations') IS NOT NULL THEN
    RAISE EXCEPTION 'Legacy fiscal_obligations table must not exist.';
  END IF;

  v_table := to_regclass('public.balance_import_processing_locks');
  IF v_table IS NULL THEN
    RAISE EXCEPTION 'Processing lock table is missing.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class
    WHERE oid = v_table AND relrowsecurity
  ) THEN
    RAISE EXCEPTION 'Processing lock table must have RLS enabled.';
  END IF;

  IF has_table_privilege('authenticated', v_table, 'SELECT')
     OR has_table_privilege('authenticated', v_table, 'INSERT')
     OR has_table_privilege('authenticated', v_table, 'UPDATE')
     OR has_table_privilege('authenticated', v_table, 'DELETE') THEN
    RAISE EXCEPTION 'Authenticated role must not access processing locks.';
  END IF;

  IF NOT has_table_privilege('service_role', v_table, 'INSERT')
     OR NOT has_table_privilege('service_role', v_table, 'DELETE') THEN
    RAISE EXCEPTION 'Service role must manage processing locks.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.balance_imports'::regclass
      AND tgname = 'balance_imports_processing_guard'
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'Processing guard trigger is missing.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.balance_lines'::regclass
      AND tgname = 'balance_lines_processing_guard'
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'Balance lines processing guard is missing.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.balance_import_issues'::regclass
      AND tgname = 'balance_import_issues_processing_guard'
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'Balance import issues processing guard is missing.';
  END IF;

  IF NOT has_function_privilege('authenticated', 'private.balance_upload_allowed(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Storage upload policy helper must remain executable by authenticated users.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'private'
      AND p.proname = 'guard_balance_import_processing'
      AND p.prosecdef
      AND coalesce(p.proconfig::text, '') LIKE '%search_path=pg_catalog%'
  ) THEN
    RAISE EXCEPTION 'Parent processing guard must be SECURITY DEFINER with a locked search_path.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'private'
      AND p.proname = 'guard_balance_import_child_processing'
      AND p.prosecdef
      AND coalesce(p.proconfig::text, '') LIKE '%search_path=pg_catalog%'
  ) THEN
    RAISE EXCEPTION 'Child processing guard must be SECURITY DEFINER with a locked search_path.';
  END IF;

  IF has_function_privilege('authenticated', 'private.has_company_access(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'private.lock_import_for_caller(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'private.try_uuid(text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'private.company_is_archived(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'private.fiscal_year_has_accounting_data(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Internal private helpers must not be directly executable by authenticated users.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'private'
      AND p.proname = 'guard_balance_import_processing'
      AND p.prosecdef
      AND coalesce(p.proconfig::text, '') LIKE '%search_path=pg_catalog%'
  ) THEN
    RAISE EXCEPTION 'Processing guard must be SECURITY DEFINER with a locked search_path.';
  END IF;
END;
$$;
