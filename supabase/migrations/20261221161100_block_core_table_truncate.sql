-- TRUNCATE bypasses row-level DELETE guards. Protect every core FISFIN table.
-- The row-level guards remain in place for DELETE/UPDATE; these statement-level
-- triggers close the separate TRUNCATE path, including for privileged app roles.
ALTER FUNCTION public.prevent_truncate() SET search_path = pg_catalog;

REVOKE TRUNCATE ON TABLE
  public.profiles,
  public.companies,
  public.fiscal_years,
  public.activity_log,
  public.balance_imports,
  public.balance_lines,
  public.balance_import_issues
FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS profiles_no_truncate ON public.profiles;
CREATE TRIGGER profiles_no_truncate
  BEFORE TRUNCATE ON public.profiles
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.prevent_truncate();

DROP TRIGGER IF EXISTS companies_no_truncate ON public.companies;
CREATE TRIGGER companies_no_truncate
  BEFORE TRUNCATE ON public.companies
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.prevent_company_delete();

DROP TRIGGER IF EXISTS fiscal_years_no_truncate ON public.fiscal_years;
CREATE TRIGGER fiscal_years_no_truncate
  BEFORE TRUNCATE ON public.fiscal_years
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.prevent_truncate();

DROP TRIGGER IF EXISTS activity_log_no_truncate ON public.activity_log;
CREATE TRIGGER activity_log_no_truncate
  BEFORE TRUNCATE ON public.activity_log
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.prevent_truncate();

DROP TRIGGER IF EXISTS balance_imports_no_truncate ON public.balance_imports;
CREATE TRIGGER balance_imports_no_truncate
  BEFORE TRUNCATE ON public.balance_imports
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.prevent_balance_import_delete();

DROP TRIGGER IF EXISTS balance_lines_no_truncate ON public.balance_lines;
CREATE TRIGGER balance_lines_no_truncate
  BEFORE TRUNCATE ON public.balance_lines
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.prevent_truncate();

DROP TRIGGER IF EXISTS balance_import_issues_no_truncate ON public.balance_import_issues;
CREATE TRIGGER balance_import_issues_no_truncate
  BEFORE TRUNCATE ON public.balance_import_issues
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.prevent_truncate();