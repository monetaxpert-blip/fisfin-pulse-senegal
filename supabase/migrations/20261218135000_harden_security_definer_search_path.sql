-- FISFIN 0017: lock SECURITY DEFINER search paths to pg_catalog.
-- Every application object referenced by these routines is schema-qualified.
-- This prevents an object in a writable schema from shadowing built-ins.
ALTER FUNCTION private.balance_upload_allowed(text) SET search_path = pg_catalog;
--> statement-breakpoint
ALTER FUNCTION private.company_is_archived(uuid) SET search_path = pg_catalog;
--> statement-breakpoint
ALTER FUNCTION private.fiscal_year_has_accounting_data(uuid) SET search_path = pg_catalog;
--> statement-breakpoint
ALTER FUNCTION private.has_company_access(uuid, uuid) SET search_path = pg_catalog;
--> statement-breakpoint
ALTER FUNCTION private.lock_import_for_caller(uuid) SET search_path = pg_catalog;
--> statement-breakpoint
ALTER FUNCTION public.abandon_balance_import(uuid) SET search_path = pg_catalog;
--> statement-breakpoint
ALTER FUNCTION public.acknowledge_balance_issue(uuid, text) SET search_path = pg_catalog;
--> statement-breakpoint
ALTER FUNCTION public.archive_balance_import(uuid, text) SET search_path = pg_catalog;
--> statement-breakpoint
ALTER FUNCTION public.balance_children_guard() SET search_path = pg_catalog;
--> statement-breakpoint
ALTER FUNCTION public.balance_imports_guard() SET search_path = pg_catalog;
--> statement-breakpoint
ALTER FUNCTION public.can_access_company(uuid) SET search_path = pg_catalog;
--> statement-breakpoint
ALTER FUNCTION public.companies_clear_active_on_archive() SET search_path = pg_catalog;
--> statement-breakpoint
ALTER FUNCTION public.companies_guard_archive() SET search_path = pg_catalog;
--> statement-breakpoint
ALTER FUNCTION public.fiscal_years_guard_delete() SET search_path = pg_catalog;
--> statement-breakpoint
ALTER FUNCTION public.fiscal_years_lifecycle() SET search_path = pg_catalog;
--> statement-breakpoint
ALTER FUNCTION public.handle_new_user() SET search_path = pg_catalog;
--> statement-breakpoint
ALTER FUNCTION public.is_company_owner(uuid) SET search_path = pg_catalog;
--> statement-breakpoint
ALTER FUNCTION public.log_balance_import_change() SET search_path = pg_catalog;
--> statement-breakpoint
ALTER FUNCTION public.log_balance_issue_ack() SET search_path = pg_catalog;
--> statement-breakpoint
ALTER FUNCTION public.log_company_change() SET search_path = pg_catalog;
--> statement-breakpoint
ALTER FUNCTION public.log_fiscal_year_change() SET search_path = pg_catalog;
--> statement-breakpoint
ALTER FUNCTION public.profiles_validate_active_company() SET search_path = pg_catalog;
--> statement-breakpoint
ALTER FUNCTION public.set_reference_balance_import(uuid) SET search_path = pg_catalog;
--> statement-breakpoint
ALTER FUNCTION public.validate_balance_import(uuid, boolean, text, boolean) SET search_path = pg_catalog;

-- Internal helpers are invoked by SECURITY DEFINER owners or triggers, not directly by API users.
REVOKE EXECUTE ON FUNCTION private.company_is_archived(uuid) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION private.fiscal_year_has_accounting_data(uuid) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION private.has_company_access(uuid, uuid) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION private.lock_import_for_caller(uuid) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION private.try_uuid(text) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION private.balance_upload_allowed(text) FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION private.balance_upload_allowed(text) TO authenticated;
