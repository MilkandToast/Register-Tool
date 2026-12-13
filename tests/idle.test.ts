import { describe, expect, it } from "vitest";
import { IDLE_MS, isIdle } from "@/lib/idle";

describe("isIdle", () => {
  const now = 1_800_000_000_000;
  it("treats a missing or bad cookie as idle", () => {
    expect(isIdle(undefined, now)).toBe(true);
    expect(isIdle("", now)).toBe(true);
    expect(isIdle("abc", now)).toBe(true);
  });
  it("is active within 5 minutes", () => {
    expect(isIdle(String(now - 60_000), now)).toBe(false);
    expect(isIdle(String(now - IDLE_MS), now)).toBe(false);
  });
  it("is idle after 5 minutes", () => {
    expect(isIdle(String(now - IDLE_MS - 1), now)).toBe(true);
  });
});
