-- FISFIN : bucket privé réservé aux sources de balances comptables.
-- Les fichiers sont versionnés par import_id ; aucun remplacement sur un même chemin.
DO $$
DECLARE existing_bucket storage.buckets%ROWTYPE;
BEGIN
  SELECT * INTO existing_bucket FROM storage.buckets WHERE id = 'balances';
  IF NOT FOUND THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'balances',
      'balances',
      false,
      10485760,
      ARRAY['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']::text[]
    );
  ELSIF existing_bucket.name IS DISTINCT FROM 'balances'
     OR existing_bucket.public IS DISTINCT FROM false
     OR existing_bucket.file_size_limit IS DISTINCT FROM 10485760
     OR existing_bucket.allowed_mime_types IS DISTINCT FROM
        ARRAY['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']::text[] THEN
    RAISE EXCEPTION 'Le bucket balances existe avec une configuration incompatible. Vérifier sa confidentialité, sa limite de taille et ses types MIME avant migration.';
  END IF;
END
$$;

COMMENT ON TABLE storage.buckets IS
  'Configuration des buckets Supabase Storage. Le bucket balances est privé, limité à 10 Mo et réservé aux fichiers XLSX.';
