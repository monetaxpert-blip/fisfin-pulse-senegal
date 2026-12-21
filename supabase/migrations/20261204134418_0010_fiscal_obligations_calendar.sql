-- FISFIN : échéancier fiscal paramétrable par entreprise.
-- Les dates sont saisies par l'utilisateur ; aucune échéance légale n'est préremplie ou déduite.
CREATE TABLE IF NOT EXISTS public.fiscal_obligations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  fiscal_year_id uuid NOT NULL REFERENCES public.fiscal_years(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 3 AND 140),
  category text NOT NULL CHECK (char_length(btrim(category)) BETWEEN 2 AND 60),
  period_label text CHECK (period_label IS NULL OR char_length(period_label) <= 80),
  due_date date NOT NULL,
  status text NOT NULL DEFAULT 'a_faire' CHECK (status IN ('a_faire', 'effectuee', 'reportee')),
  notes text CHECK (notes IS NULL OR char_length(notes) <= 2000),
  source_reference text CHECK (source_reference IS NULL OR char_length(source_reference) <= 500),
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
  completed_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS fiscal_obligations_company_due_idx
  ON public.fiscal_obligations (company_id, due_date)
  WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS fiscal_obligations_fiscal_year_idx
  ON public.fiscal_obligations (fiscal_year_id, due_date)
  WHERE archived_at IS NULL;

ALTER TABLE public.fiscal_obligations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.fiscal_obligations FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON TABLE public.fiscal_obligations TO authenticated;
GRANT ALL ON TABLE public.fiscal_obligations TO service_role;

DROP POLICY IF EXISTS fiscal_obligations_select_company ON public.fiscal_obligations;
CREATE POLICY fiscal_obligations_select_company
  ON public.fiscal_obligations
  FOR SELECT TO authenticated
  USING ((SELECT public.can_access_company(company_id)));

DROP POLICY IF EXISTS fiscal_obligations_insert_company ON public.fiscal_obligations;
CREATE POLICY fiscal_obligations_insert_company
  ON public.fiscal_obligations
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.can_access_company(company_id))
    AND created_by = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS fiscal_obligations_update_company ON public.fiscal_obligations;
CREATE POLICY fiscal_obligations_update_company
  ON public.fiscal_obligations
  FOR UPDATE TO authenticated
  USING ((SELECT public.can_access_company(company_id)))
  WITH CHECK ((SELECT public.can_access_company(company_id)));

CREATE OR REPLACE FUNCTION public.guard_fiscal_obligation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  fiscal_company uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.created_by IS DISTINCT FROM (SELECT auth.uid()) THEN
      RAISE EXCEPTION 'Le créateur de l’échéance doit être l’utilisateur connecté.'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    IF NEW.company_id IS DISTINCT FROM OLD.company_id
       OR NEW.fiscal_year_id IS DISTINCT FROM OLD.fiscal_year_id
       OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
      RAISE EXCEPTION 'L’entreprise, l’exercice et le créateur d’une échéance ne peuvent pas être modifiés.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT company_id INTO fiscal_company
    FROM public.fiscal_years
   WHERE id = NEW.fiscal_year_id;
  IF fiscal_company IS NULL OR fiscal_company IS DISTINCT FROM NEW.company_id THEN
    RAISE EXCEPTION 'L’exercice sélectionné ne correspond pas à l’entreprise de cette échéance.'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.status = 'effectuee' THEN
    NEW.completed_at := COALESCE(NEW.completed_at, now());
  ELSE
    NEW.completed_at := NULL;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.guard_fiscal_obligation() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS fiscal_obligations_guard ON public.fiscal_obligations;
CREATE TRIGGER fiscal_obligations_guard
  BEFORE INSERT OR UPDATE ON public.fiscal_obligations
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_fiscal_obligation();

COMMENT ON TABLE public.fiscal_obligations IS
  'Échéancier fiscal saisi par les utilisateurs. Aucune date légale, règle fiscale ou somme due n’est calculée automatiquement.';
COMMENT ON COLUMN public.fiscal_obligations.source_reference IS
  'Référence documentaire facultative fournie par l’utilisateur pour justifier la date saisie.';
