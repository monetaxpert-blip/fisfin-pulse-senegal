CREATE INDEX IF NOT EXISTS balance_imports_company_file_hash
  ON public.balance_imports (company_id, file_sha256)
  WHERE file_sha256 IS NOT NULL;
