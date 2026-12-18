-- A source file may legitimately be reused for a different accounting period.
-- The one-valid-per-slot constraint and validate_balance_import RPC already prevent
-- duplicate validated content within the same fiscal year / period / balance basis.
DROP INDEX IF EXISTS public.balance_imports_file_once_valid;
