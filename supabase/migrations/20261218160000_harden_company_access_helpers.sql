-- Harden company-scope helpers: keep membership checks behind the non-exposed private schema.
-- These policies retain the existing owner-only access model.
DROP POLICY IF EXISTS "log select" ON public.activity_log;
CREATE POLICY "log select" ON public.activity_log
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (company_id IS NOT NULL AND private.has_company_access((SELECT auth.uid()), company_id))
  );

DROP POLICY IF EXISTS "issues select" ON public.balance_import_issues;
CREATE POLICY "issues select" ON public.balance_import_issues
  FOR SELECT TO authenticated
  USING (private.has_company_access((SELECT auth.uid()), company_id));

DROP POLICY IF EXISTS "imports insert draft" ON public.balance_imports;
CREATE POLICY "imports insert draft" ON public.balance_imports
  FOR INSERT TO authenticated
  WITH CHECK (
    private.has_company_access((SELECT auth.uid()), company_id)
    AND created_by = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS "imports select" ON public.balance_imports;
CREATE POLICY "imports select" ON public.balance_imports
  FOR SELECT TO authenticated
  USING (private.has_company_access((SELECT auth.uid()), company_id));

DROP POLICY IF EXISTS "lines select" ON public.balance_lines;
CREATE POLICY "lines select" ON public.balance_lines
  FOR SELECT TO authenticated
  USING (private.has_company_access((SELECT auth.uid()), company_id));

DROP POLICY IF EXISTS "access select companies" ON public.companies;
CREATE POLICY "access select companies" ON public.companies
  FOR SELECT TO authenticated
  USING (
    owner_id = (SELECT auth.uid())
    OR private.has_company_access((SELECT auth.uid()), id)
  );

DROP POLICY IF EXISTS "owner update companies" ON public.companies;
CREATE POLICY "owner update companies" ON public.companies
  FOR UPDATE TO authenticated
  USING (private.has_company_access((SELECT auth.uid()), id))
  WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "fy delete" ON public.fiscal_years;
CREATE POLICY "fy delete" ON public.fiscal_years
  FOR DELETE TO authenticated
  USING (private.has_company_access((SELECT auth.uid()), company_id));

DROP POLICY IF EXISTS "fy insert" ON public.fiscal_years;
CREATE POLICY "fy insert" ON public.fiscal_years
  FOR INSERT TO authenticated
  WITH CHECK (
    private.has_company_access((SELECT auth.uid()), company_id)
    AND created_by = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS "fy select" ON public.fiscal_years;
CREATE POLICY "fy select" ON public.fiscal_years
  FOR SELECT TO authenticated
  USING (private.has_company_access((SELECT auth.uid()), company_id));

DROP POLICY IF EXISTS "fy update" ON public.fiscal_years;
CREATE POLICY "fy update" ON public.fiscal_years
  FOR UPDATE TO authenticated
  USING (private.has_company_access((SELECT auth.uid()), company_id))
  WITH CHECK (private.has_company_access((SELECT auth.uid()), company_id));

DROP POLICY IF EXISTS "balances read" ON storage.objects;
CREATE POLICY "balances read" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'balances'
    AND private.has_company_access(
      (SELECT auth.uid()),
      private.try_uuid(split_part(name, '/', 1))
    )
  );

-- Public wrappers were only needed by RLS policies. They are no longer a callable
-- membership/ownership oracle through the public RPC schema.
REVOKE EXECUTE ON FUNCTION public.can_access_company(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.is_company_owner(uuid) FROM PUBLIC, anon, authenticated;

-- This row-locking helper is only called by guarded SECURITY DEFINER RPC functions.
REVOKE EXECUTE ON FUNCTION private.lock_import_for_caller(uuid) FROM PUBLIC, anon, authenticated;

-- RLS and the private storage policy still need this scoped predicate.
GRANT EXECUTE ON FUNCTION private.has_company_access(uuid, uuid) TO authenticated;
