-- Pin search_path explicitly on application-owned SECURITY DEFINER routines.
-- All non-catalog objects are schema-qualified in these functions.
ALTER FUNCTION private.balance_upload_allowed(text) SET search_path = pg_catalog, public;
ALTER FUNCTION private.company_is_archived(uuid) SET search_path = pg_catalog, public;
ALTER FUNCTION private.fiscal_year_has_accounting_data(uuid) SET search_path = pg_catalog, public;
ALTER FUNCTION private.has_company_access(uuid, uuid) SET search_path = pg_catalog, public;
ALTER FUNCTION private.lock_import_for_caller(uuid) SET search_path = pg_catalog, public;

ALTER FUNCTION public.abandon_balance_import(uuid) SET search_path = pg_catalog, public;
ALTER FUNCTION public.acknowledge_balance_issue(uuid, text) SET search_path = pg_catalog, public;
ALTER FUNCTION public.archive_balance_import(uuid, text) SET search_path = pg_catalog, public;
ALTER FUNCTION public.can_access_company(uuid) SET search_path = pg_catalog, public;
ALTER FUNCTION public.companies_clear_active_on_archive() SET search_path = pg_catalog, public;
ALTER FUNCTION public.companies_guard_archive() SET search_path = pg_catalog, public;
ALTER FUNCTION public.fiscal_years_guard_delete() SET search_path = pg_catalog, public;
ALTER FUNCTION public.fiscal_years_lifecycle() SET search_path = pg_catalog, public;
ALTER FUNCTION public.handle_new_user() SET search_path = pg_catalog, public;
ALTER FUNCTION public.is_company_owner(uuid) SET search_path = pg_catalog, public;
ALTER FUNCTION public.log_balance_import_change() SET search_path = pg_catalog, public;
ALTER FUNCTION public.log_balance_issue_ack() SET search_path = pg_catalog, public;
ALTER FUNCTION public.log_company_change() SET search_path = pg_catalog, public;
ALTER FUNCTION public.log_fiscal_year_change() SET search_path = pg_catalog, public;
ALTER FUNCTION public.profiles_validate_active_company() SET search_path = pg_catalog, public;
ALTER FUNCTION public.set_reference_balance_import(uuid) SET search_path = pg_catalog, public;
ALTER FUNCTION public.validate_balance_import(uuid, boolean, text, boolean) SET search_path = pg_catalog, public;

