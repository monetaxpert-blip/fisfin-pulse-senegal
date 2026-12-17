-- Allow the trusted server-side role to evaluate company ownership checks
-- used by balance-import triggers and private storage authorization.
-- Keep this helper unavailable to anon and preserve authenticated access.
GRANT USAGE ON SCHEMA private TO service_role;
GRANT EXECUTE ON FUNCTION private.has_company_access(uuid, uuid) TO service_role;
