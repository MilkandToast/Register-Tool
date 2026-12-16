import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";
import { SECURITY_HEADERS } from "../lib/security-headers";

const get = (key: string) => SECURITY_HEADERS.find((h) => h.key === key)?.value;

describe("security headers", () => {
  it("blocks the app from loading inside other sites", () => {
    expect(get("Content-Security-Policy")).toBe("frame-ancestors 'none'");
    expect(get("X-Frame-Options")).toBe("DENY");
  });

  it("keeps location for signing but turns off camera and mic", () => {
    const p = get("Permissions-Policy") ?? "";
    expect(p).toContain("geolocation=(self)");
    expect(p).toContain("camera=()");
    expect(p).toContain("microphone=()");
  });

  it("applies to every page", async () => {
    const rules = await nextConfig.headers!();
    expect(rules).toEqual([{ source: "/:path*", headers: SECURITY_HEADERS }]);
  });
});
