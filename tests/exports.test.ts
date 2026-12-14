import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildRegisterPdf, buildRegisterXlsx, type ExportRow, type InternExportSection } from "@/lib/exports";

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

function interns(region: string, n: number): InternExportSection {
  return {
    region,
    day: "2026-12-14",
    rows: Array.from({ length: n }, (_, i) => ({
      firstName: `Intern${i}`,
      surname: `Surname${i}`,
      employeeNumber: `MAN${i}`,
      workLocation: "East London",
      department: "Field Support",
      mentorName: "Jane Doe",
      status: i % 3 === 0 ? "absent" : "present",
      signature: i % 3 === 0 ? null : PNG,
    })),
  };
}

describe("intern register", () => {
  it("adds a section per region after the classroom registers", async () => {
    const bytes = await buildRegisterPdf(
      [{ className: "System Support", sessionDate: "2026-12-14", label: null, openedAt: "2026-12-14T05:55:00Z", closedAt: null, openedBy: "F", closedBy: null, rows: rows(5) }],
      [interns("Gauteng", 39), interns("KZN", 14)],
    );
    const doc = await PDFDocument.load(bytes);
    // 1 class page, Gauteng over 2 pages, KZN on 1
    expect(doc.getPageCount()).toBe(4);
  });

  it("works for a day with only interns", async () => {
    const doc = await PDFDocument.load(await buildRegisterPdf([], [interns("Free State", 9)]));
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toBe("Intern attendance register 2026-12-14");
  });

  it("puts interns on their own Excel sheet", async () => {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await buildRegisterXlsx([], [interns("KZN", 3)]));
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Interns"]);
    const ws = wb.getWorksheet("Interns")!;
    expect(ws.rowCount).toBe(4);
    expect(ws.getRow(2).getCell(9).value).toBe("Absent");
    expect(ws.getRow(3).getCell(9).value).toBe("Present");
    expect(ws.getRow(2).getCell(5).value).toBe("Jane Doe");
  });
});
