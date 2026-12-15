import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { ABSENCE_FLAG, buildInternReportXlsx, buildReport, filterInterns, markFor, monthOf, weekOf, type ReportIntern } from "@/lib/intern-report";

const intern = (id: string, surname: string, over: Partial<ReportIntern> = {}): ReportIntern => ({
  id, firstName: "A", surname, employeeNumber: id.toUpperCase(), region: "Gauteng", regionOrder: 1,
  workLocation: "Midrand", department: "IT", mentorName: "Jane Doe", joined: "2026-11-01", active: true, ...over,
});

describe("periods", () => {
  it("finds Monday to Friday of a week", () => {
    expect(weekOf("2026-12-16")).toMatchObject({ from: "2026-12-14", to: "2026-12-18" });
    expect(weekOf("2026-12-13").from).toBe("2026-12-07"); // Sunday belongs to the week before
    expect(weekOf("2026-12-14").days).toHaveLength(5);
  });
  it("lists every day of a month", () => {
    expect(monthOf("2026-02-10")).toMatchObject({ from: "2026-02-01", to: "2026-02-28" });
    expect(monthOf("2026-12-31").days).toHaveLength(31);
  });
});

describe("marks", () => {
  const i = intern("i1", "Alpha", { joined: "2026-12-09" });
  it("Present when signed, Absent on an unsigned weekday, blank otherwise", () => {
    expect(markFor(i, "2026-12-10", true, "2026-12-16")).toBe("present");
    expect(markFor(i, "2026-12-10", false, "2026-12-16")).toBe("absent");
    expect(markFor(i, "2026-12-12", false, "2026-12-16")).toBe("none"); // Saturday
    expect(markFor(i, "2026-12-08", false, "2026-12-16")).toBe("none"); // before joining
    expect(markFor(i, "2026-12-17", false, "2026-12-16")).toBe("none"); // future
    expect(markFor({ ...i, active: false }, "2026-12-10", false, "2026-12-16")).toBe("none");
  });
});

describe("buildReport", () => {
  const month = monthOf("2026-12-01").days;
  const signed = new Map([
    ["good", new Set(month.filter((d) => d <= "2026-12-11"))],
    ["gone", new Set(["2026-12-02"])],
  ]);
  const rows = buildReport(
    [intern("good", "Zulu"), intern("bad", "Botha"), intern("gone", "Gone", { active: false }), intern("never", "Never", { active: false })],
    signed, month, "2026-12-11", ABSENCE_FLAG,
  );
  it("counts and flags 3+ absences, flagged first", () => {
    expect(rows.map((r) => r.intern.id)).toEqual(["bad", "gone", "good"]);
    expect(rows[0]).toMatchObject({ present: 0, absent: 8, flagged: true });
    // today (unsigned) is "not signed yet", not one of the 8
    expect(rows.find((r) => r.intern.id === "good")).toMatchObject({ present: 11, absent: 0, flagged: false });
  });
  it("shows deactivated interns only for days they signed", () => {
    expect(rows.find((r) => r.intern.id === "gone")).toMatchObject({ present: 1, absent: 0 });
    expect(rows.find((r) => r.intern.id === "never")).toBeUndefined();
  });
});

describe("filters and Excel", () => {
  const list = [intern("a", "A", { region: "KZN", mentorName: "John Smith" }), intern("b", "B", { workLocation: "East London", region: "Eastern Cape" })];
  it("filters by region and by location, department or mentor", () => {
    expect(filterInterns(list, { region: "KZN", text: "" }).map((i) => i.id)).toEqual(["a"]);
    expect(filterInterns(list, { region: "all", text: "east london" }).map((i) => i.id)).toEqual(["b"]);
    expect(filterInterns(list, { region: "all", text: "smith" }).map((i) => i.id)).toEqual(["a"]);
  });
  it("writes the weekly register layout", async () => {
    const week = weekOf("2026-12-14");
    const rows = buildReport(list, new Map([["a", new Set(["2026-12-14"])]]), week.days, "2026-12-15");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await buildInternReportXlsx({ title: "Week", days: week.days, rows, monthly: false, today: "2026-12-15" }));
    const ws = wb.worksheets[0];
    expect((ws.getRow(3).values as unknown[]).slice(1)).toEqual(
      ["Region", "Location", "Department", "Manager or mentor", "Name", "Surname", "MAN no.", "Mon, 14 Dec", "Tue, 15 Dec", "Wed, 16 Dec", "Thu, 17 Dec", "Fri, 18 Dec", "Present", "Absent"],
    );
    const a = (ws.getRow(4).values as unknown[]).slice(1);
    expect(a.slice(7, 14)).toEqual(["Present", "Not signed yet", "", "", "", 1, 0]);
  });
});
