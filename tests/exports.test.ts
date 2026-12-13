import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildRegisterPdf, type ExportRow } from "@/lib/exports";

// 1x1 white PNG
const PNG = Uint8Array.from(
  Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC", "base64"),
);

function rows(n: number): ExportRow[] {
  return Array.from({ length: n }, (_, i) => ({
    firstName: `Name${i}`,
    surname: `Surname${i}`,
    employeeNumber: String(i).padStart(5, "0"),
    status: i % 4 === 0 ? "absent" : "signed",
    signedAt: i % 4 === 0 ? null : "2026-12-14T06:05:09Z",
    isLate: i % 5 === 0,
    signature: i % 4 === 0 ? null : PNG,
  }));
}

describe("PDF register", () => {
  it("fits a 20-student class on one page with signatures", async () => {
    const bytes = await buildRegisterPdf([
      { className: "System Support", sessionDate: "2026-12-14", label: "Morning", openedAt: "2026-12-14T05:55:00Z", closedAt: "2026-12-14T07:00:00Z", openedBy: "Facilitator", closedBy: "Facilitator", rows: rows(20) },
    ]);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
  });

  it("runs longer lists across pages", async () => {
    const bytes = await buildRegisterPdf([
      { className: "Technical Support", sessionDate: "2026-12-14", label: null, openedAt: "2026-12-14T05:55:00Z", closedAt: null, openedBy: "Miriam", closedBy: null, rows: rows(60) },
    ]);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThan(1);
  });
});
