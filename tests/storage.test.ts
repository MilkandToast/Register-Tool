import { describe, expect, it } from "vitest";
import { formatBytes, usageLevel } from "@/lib/storage";

describe("storage meter", () => {
  it("shows sizes in readable units", () => {
    expect(formatBytes(900)).toBe("900 B");
    expect(formatBytes(5 * 1024 + 300)).toBe("5.3 KB");
    expect(formatBytes(312 * 1024 * 1024)).toBe("312.0 MB");
    expect(formatBytes(1024 * 1024 * 1024)).toBe("1.00 GB");
  });

  it("warns from 80% of a limit", () => {
    expect(usageLevel(0, 100)).toEqual({ percent: 0, warn: false });
    expect(usageLevel(79, 100)).toEqual({ percent: 79, warn: false });
    expect(usageLevel(80, 100)).toEqual({ percent: 80, warn: true });
    expect(usageLevel(150, 100)).toEqual({ percent: 100, warn: true });
  });
});
