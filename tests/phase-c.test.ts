import { describe, expect, it } from "vitest";
import { newDayMessage, signErrorMessage } from "@/lib/intern";

describe("signing across midnight", () => {
  it("says nothing on the same day", () => {
    expect(newDayMessage("2026-12-15", "2026-12-15")).toBeNull();
  });
  it("asks the intern to press again after midnight", () => {
    expect(newDayMessage("2026-12-15", "2026-12-16")).toMatch(/date changed/);
  });
  it("turns the server's upload error into a clear step", () => {
    expect(signErrorMessage("Signature upload not found. Please sign again.")).toMatch(/date and time on your device/);
    expect(signErrorMessage("Your account is not active yet.")).toBe("Your account is not active yet.");
  });
});
