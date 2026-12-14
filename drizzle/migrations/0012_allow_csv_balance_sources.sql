-- FISFIN: autorise les fichiers CSV dans le même circuit privé et immuable que les classeurs XLSX.
-- Les limites de taille, le chemin par import et les contrôles d'accès restent inchangés.

UPDATE storage.buckets
   SET allowed_mime_types = ARRAY[
     'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
     'text/csv'
   ]::text[]
 WHERE id = 'balances';

--> statement-breakpoint

CREATE OR REPLACE FUNCTION private.balance_upload_allowed(_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
     AND array_length(string_to_array(_name, '/'), 1) = 3
     AND split_part(_name, '/', 3) IN ('source.xlsx', 'source.csv')
     AND EXISTS (
       SELECT 1
         FROM public.balance_imports i
        WHERE i.id = private.try_uuid(split_part(_name, '/', 2))
          AND i.company_id = private.try_uuid(split_part(_name, '/', 1))
          AND i.status = 'brouillon'
          AND i.created_by = auth.uid()
          AND private.has_company_access(auth.uid(), i.company_id)
     )
$$;

REVOKE EXECUTE ON FUNCTION private.balance_upload_allowed(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION private.balance_upload_allowed(text) TO authenticated;
