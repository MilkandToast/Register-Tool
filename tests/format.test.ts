import { describe, expect, it } from "vitest";
import { formatDate, formatTime, isValidCellphone, normaliseCellphone } from "@/lib/format";

describe("cellphone numbers", () => {
  it("normalises South African formats to +27", () => {
    expect(normaliseCellphone("082 123 4567")).toBe("+27821234567");
    expect(normaliseCellphone("+27 82 123-4567")).toBe("+27821234567");
    expect(normaliseCellphone("27821234567")).toBe("+27821234567");
  });
  it("rejects junk", () => {
    expect(isValidCellphone(normaliseCellphone("12"))).toBe(false);
    expect(isValidCellphone("+27821234567")).toBe(true);
  });
});

describe("times are shown in South African time", () => {
  it("converts UTC to SAST (UTC+2)", () => {
    expect(formatTime("2026-12-14T06:05:09Z")).toBe("08:05:09");
  });
  it("keeps the stored session date as is", () => {
    expect(formatDate("2026-12-14")).toContain("14");
    expect(formatDate("2026-12-14")).toContain("2026");
  });
});
