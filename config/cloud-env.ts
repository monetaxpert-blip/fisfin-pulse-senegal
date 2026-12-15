/** Only public connection settings may be embedded in browser bundles. */
export function cloudBrowserDefines(env: Record<string, string | undefined>) {
  return {
    "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(
      env["VITE_SUPABASE_URL"] || "https://twrntmyaxaajvuqmscvi.supabase.co",
    ),
    "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": JSON.stringify(
      env["VITE_SUPABASE_PUBLISHABLE_KEY"] || "sb_publishable_ycRsUHFWCNqKHVkC9eicPw_LeXKO8tY",
    ),
  };
}