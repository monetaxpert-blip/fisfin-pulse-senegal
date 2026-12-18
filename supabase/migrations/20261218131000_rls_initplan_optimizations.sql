-- FISFIN 0015: avoid per-row auth.uid() evaluation in RLS predicates.
-- Authorization semantics are unchanged; only auth.uid() evaluation is wrapped.
DROP POLICY IF EXISTS "log select" ON public.activity_log;
CREATE POLICY "log select" ON public.activity_log
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (company_id IS NOT NULL AND public.can_access_company(company_id))
  );

DROP POLICY IF EXISTS "imports insert draft" ON public.balance_imports;
CREATE POLICY "imports insert draft" ON public.balance_imports
  FOR INSERT TO authenticated
  WITH CHECK (
    public.can_access_company(company_id)
    AND created_by = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS "access select companies" ON public.companies;
CREATE POLICY "access select companies" ON public.companies
  FOR SELECT TO authenticated
  USING (
    owner_id = (SELECT auth.uid())
    OR public.can_access_company(id)
  );

DROP POLICY IF EXISTS "owner insert companies" ON public.companies;
CREATE POLICY "owner insert companies" ON public.companies
  FOR INSERT TO authenticated
  WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "owner update companies" ON public.companies;
CREATE POLICY "owner update companies" ON public.companies
  FOR UPDATE TO authenticated
  USING (public.is_company_owner(id))
  WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "fy insert" ON public.fiscal_years;
CREATE POLICY "fy insert" ON public.fiscal_years
  FOR INSERT TO authenticated
  WITH CHECK (
    public.can_access_company(company_id)
    AND created_by = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS "own profile insert" ON public.profiles;
CREATE POLICY "own profile insert" ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "own profile select" ON public.profiles;
CREATE POLICY "own profile select" ON public.profiles
  FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "own profile update" ON public.profiles;
CREATE POLICY "own profile update" ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()))
  WITH CHECK (id = (SELECT auth.uid()));
