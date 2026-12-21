-- FISFIN 0016: remove the unused legacy fiscal-obligations feature.
-- The table was confirmed empty and is not referenced by application code.
-- Abort rather than deleting user data if any row appears before deployment.
DO $migration$
DECLARE row_count bigint;
BEGIN
  IF to_regclass('public.fiscal_obligations') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.fiscal_obligations' INTO row_count;
    IF row_count > 0 THEN
      RAISE EXCEPTION 'Migration annulée : public.fiscal_obligations contient % ligne(s). Exportez-les et examinez-les avant suppression.', row_count;
    END IF;
  END IF;
END
$migration$;
--> statement-breakpoint
DROP TABLE IF EXISTS public.fiscal_obligations;
