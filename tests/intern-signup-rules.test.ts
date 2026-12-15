import { describe, expect, it } from "vitest";
import { cleanManNumber, isValidManNumber, wrongEmailDomain } from "@/lib/intern";

describe("MAN number", () => {
  it("accepts the two shapes on the intake sheet", () => {
    expect(isValidManNumber("AB123")).toBe(true);
    expect(isValidManNumber("abc12")).toBe(true);
  });
  it("rejects anything that is not exactly 5 characters in that shape", () => {
    for (const bad of ["", "AB12", "AB1234", "12345", "A1234", "AB12C", "AB 12", "MAN001"]) expect(isValidManNumber(bad)).toBe(false);
  });
  it("keeps only capitals and digits while typing, at most 5", () => {
    expect(cleanManNumber("ab-12 3456")).toBe("AB123");
    expect(cleanManNumber(" sn9 ")).toBe("SN9");
  });
});

describe("work email warning", () => {
  it("says nothing for TCM emails or half-typed ones", () => {
    for (const ok of ["", "naledi", "naledi@", "naledi@tcm", "naledi@tcmacademy.co.za", "Naledi@TCM.co.za "]) expect(wrongEmailDomain(ok)).toBeNull();
  });
  it("names the wrong domain", () => {
    expect(wrongEmailDomain("naledi@gmail.com")).toBe("gmail.com");
    expect(wrongEmailDomain("naledi@tcmacademy.com")).toBe("tcmacademy.com");
    expect(wrongEmailDomain("naledi@tcmacadamy.co.za")).toBe("tcmacadamy.co.za");
  });
});
