import { describe, expect, it } from "vitest";
import { safeRedirectPath } from "@/lib/redirect";

describe("safeRedirectPath", () => {
  it("keeps same-site paths", () => {
    expect(safeRedirectPath("/reset-password")).toBe("/reset-password");
    expect(safeRedirectPath("/staff/history?day=2026-12-14")).toBe("/staff/history?day=2026-12-14");
  });
  it("rejects anything that could leave the site", () => {
    for (const bad of [null, "", "https://evil.example", "//evil.example", "/\\evil.example", "/\\/evil.example", "\\evil.example", "/\tevil", "/%0d%0a"]) {
      const out = safeRedirectPath(bad);
      expect(new URL(out, "https://app.example").origin).toBe("https://app.example");
    }
    expect(safeRedirectPath("/\\evil.example")).toBe("/");
    expect(safeRedirectPath("//evil.example")).toBe("/");
  });
});
