import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { backupWarnings, previousWeekday } from "@/components/admin/BackupReminder";
import { buildRegisterPdf, buildRegisterXlsx } from "@/lib/exports";
import { buildInternRegister } from "@/lib/intern";

describe("backup reminder", () => {
  it("finds the previous working day", () => {
    expect(previousWeekday("2026-12-15")).toBe("2026-12-14"); // Tue -> Mon
    expect(previousWeekday("2026-12-14")).toBe("2026-12-11"); // Mon -> Fri
  });
  it("warns about a missed previous day at once, and today only from 15:00", () => {
    expect(backupWarnings("2026-12-15", 9, new Set())).toEqual(["2026-12-14"]);
    expect(backupWarnings("2026-12-15", 9, new Set(["2026-12-14"]))).toEqual([]);
    expect(backupWarnings("2026-12-15", 16, new Set(["2026-12-14"]))).toEqual(["2026-12-15"]);
    expect(backupWarnings("2026-12-15", 16, new Set(["2026-12-14", "2026-12-15"]))).toEqual([]);
    expect(backupWarnings("2026-12-19", 16, new Set(["2026-12-18"]))).toEqual([]); // Saturday
  });
});

describe("admin-marked intern days", () => {
  const interns = [{ id: "a", firstName: "Naledi", surname: "Khumalo", employeeNumber: "GP101", regionName: "Gauteng", regionOrder: 1,
    workLocation: "Midrand", department: "IT", mentorName: "Jane Doe", createdAt: "2026-12-01" }];
  const signed = [{ internId: "a", signedAt: "2026-12-14T08:00:00Z", signaturePath: null, correctionReason: "At work, forgot to sign",
    firstName: "Naledi", surname: "Khumalo", employeeNumber: "GP101", regionName: "Gauteng", regionOrder: 1, workLocation: "Midrand", department: "IT", mentorName: "Jane Doe" }];
  it("are Present with a note and no signature", () => {
    const [g] = buildInternRegister("2026-12-14", interns, signed);
    expect(g.rows[0]).toMatchObject({ status: "present", signaturePath: null, note: "Marked present by an administrator: At work, forgot to sign" });
  });
  it("print in the PDF and Excel without a signature", async () => {
    const [g] = buildInternRegister("2026-12-14", interns, signed);
    const section = { region: g.region, day: "2026-12-14", rows: g.rows.map((r) => ({ ...r, status: r.status as "present", signature: null })) };
    const pdf = await PDFDocument.load(await buildRegisterPdf([], [section]));
    expect(pdf.getPageCount()).toBe(1);
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await buildRegisterXlsx([], [section]));
    expect(String(wb.getWorksheet("Interns")!.getRow(2).getCell(10).value)).toContain("forgot to sign");
  });
});
