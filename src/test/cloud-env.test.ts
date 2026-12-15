import { describe, expect, it } from "vitest";
import { cloudBrowserDefines } from "../../config/cloud-env";

describe("Cloud browser configuration", () => {
  it("provides public connection settings when deployment variables are missing", () => {
    const defines = cloudBrowserDefines({});
    expect(JSON.parse(defines["import.meta.env.VITE_SUPABASE_URL"])).toBe("https://twrntmyaxaajvuqmscvi.supabase.co");
    expect(JSON.parse(defines["import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY"])).toBe("sb_publishable_ycRsUHFWCNqKHVkC9eicPw_LeXKO8tY");
  });

  it("preserves the injected preview settings", () => {
    const defines = cloudBrowserDefines({ VITE_SUPABASE_URL: "https://preview.example.test", VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test" });
    expect(JSON.parse(defines["import.meta.env.VITE_SUPABASE_URL"])).toBe("https://preview.example.test");
    expect(JSON.parse(defines["import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY"])).toBe("sb_publishable_test");
  });

  it("never embeds server credentials or server-only URLs", () => {
    const defines = cloudBrowserDefines({ SUPABASE_URL: "http://private.invalid", SUPABASE_SERVICE_ROLE_KEY: "private-test-value" });
    expect(Object.keys(defines)).toEqual(["import.meta.env.VITE_SUPABASE_URL", "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY"]);
    expect(JSON.stringify(defines)).not.toContain("private-test-value");
    expect(JSON.stringify(defines)).not.toContain("private.invalid");
  });
});