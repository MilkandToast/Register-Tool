import { describe, expect, it } from "vitest";
import { cellText, parseRosterSheets, planRosterImport, regionFor, toImportRows, type InternAccount, type SheetData } from "@/lib/roster";

const HEAD = ["No.", "Name", "Surname", "Gender", "ID Number", "MAN No", "Contact Number", "Outlook Email", "Region", "Department", "Mentor"];
const person = (n: number, first: string, surname: string, man: string, email: unknown) =>
  [n, first, surname, "F", "0000000000000", man, "0820000000", email, "x", "IT", "Someone"];

const sheets: SheetData[] = [
  { name: "Summary", rows: [["Total", 5]] },
  { name: "Gauteng", rows: [["2026 intake"], [], HEAD,
    person(1, "Ann", "Alpha", "aa101", "ann.alpha@tcmacademy.co.za"),
    person(2, "Ben", "Beta", "BB102", { text: "Ben.Beta@TCM.co.za", hyperlink: "mailto:ben.beta@tcm.co.za" }),
    person(3, "Cee", "Gamma", "CG103", "cee@gmail.com"),
    [], ] },
  { name: "KZN", rows: [[], [], HEAD, person(1, "Dee", "Delta", "DD104", "dee.delta@tcmacademy.co.za / dee.delta@tcm.co.za")] },
  { name: "Cape Town", rows: [[], [], ["No.", "Name", "Surname", "Gender", "ID Number", "MAN No", "Contact Number", "Outlook Email", "Region", "Mentor and Location"],
    person(1, "Eve", "Echo", "EE105", "eve.echo@tcmacademy.co.za")] },
  { name: "NQF4", rows: [[], [], HEAD, person(1, "Class", "Room", "CR1", "class.room@tcmacademy.co.za")] },
  { name: "Resigned", rows: [[], [], ["No.", "Name", "Surname", "Gender", "ID Number", "MAN No", "Contact Number", "Outlook Email", "Region Tab", "Last Working Day"],
    [1, "Fay", "Foxtrot", "F", "0000000000000", "FF106", "0820000000", null, "Port Elizabeth", "2026-10-01"],
    [2, "Ann", "Alpha", "F", "0000000000000", "AA101", "0820000000", "ann.alpha@tcmacademy.co.za", "Gauteng", "2026-11-01"],
    [3, "Gus", "Golf", "M", "", "", "", "", "KZN", ""]] },
];

describe("roster sheet", () => {
  const parsed = parseRosterSheets(sheets);

  it("maps sheet tabs to the app's regions", () => {
    expect(regionFor("Cape Town")).toBe("Western Cape");
    expect(regionFor("Port Elizabeth")).toBe("Eastern Cape");
    expect(regionFor("Mthatha")).toBe("Eastern Cape");
    expect(regionFor("NQF4")).toBeNull();
  });

  it("reads hyperlink and rich-text cells", () => {
    expect(cellText({ richText: [{ text: "a" }, { text: "b " }] })).toBe("ab");
    expect(cellText({ text: "x@tcm.co.za", hyperlink: "mailto:x@tcm.co.za" })).toBe("x@tcm.co.za");
    expect(cellText(null)).toBe("");
  });

  it("reads people, skips classroom tabs and bad emails", () => {
    expect(parsed.skippedTabs).toEqual(["Summary", "NQF4 (classroom learners)"]);
    expect(parsed.skipped.map((s) => s.reason)).toEqual(["Email is not a TCM address", "No email or MAN number"]);
    const ben = parsed.rows.find((r) => r.surname === "Beta")!;
    expect(ben).toMatchObject({ email: "ben.beta@tcm.co.za", employeeNumber: "BB102", region: "Gauteng", status: "active" });
    const dee = parsed.rows.find((r) => r.surname === "Delta")!;
    expect(dee).toMatchObject({ email: "dee.delta@tcmacademy.co.za", otherEmail: "dee.delta@tcm.co.za", region: "KZN" });
    expect(parsed.rows.find((r) => r.surname === "Echo")!.region).toBe("Western Cape");
  });

  it("lets the Resigned tab win over a region tab", () => {
    const ann = parsed.rows.filter((r) => r.surname === "Alpha");
    expect(ann).toHaveLength(1);
    expect(ann[0].status).toBe("resigned");
    expect(parsed.rows.find((r) => r.surname === "Foxtrot")).toMatchObject({ email: null, employeeNumber: "FF106", region: "Eastern Cape", status: "resigned" });
  });

  it("never sends ID numbers, phones or gender", () => {
    const sent = JSON.stringify(toImportRows(parsed.rows));
    expect(sent).not.toContain("0000000000000");
    expect(sent).not.toContain("0820000000");
    expect(Object.keys(toImportRows(parsed.rows)[0]).sort()).toEqual(["email", "employee_number", "first_name", "other_email", "region", "status", "surname"]);
  });

  it("plans what an import will do", () => {
    const acc = (id: string, email: string, man: string, status: InternAccount["status"]): InternAccount =>
      ({ id, email, employee_number: man, first_name: id, surname: id, status, region: null });
    const plan = planRosterImport(
      parsed.rows,
      [{ email: "eve.echo@tcmacademy.co.za", other_email: null, employee_number: "EE105", first_name: "Eve", surname: "Echo", region: "Western Cape", status: "active" },
       { email: "ben.beta@tcm.co.za", other_email: null, employee_number: "BB102", first_name: "Benjamin", surname: "Beta", region: "Gauteng", status: "active" }],
      [
        acc("ben", "ben.beta@tcm.co.za", "bb102", "pending"),
        acc("dee", "dee.delta@tcm.co.za", "WRONG", "pending"),
        acc("ann", "ann.alpha@tcmacademy.co.za", "AA101", "active"),
        acc("fay", "fay@tcmacademy.co.za", "FF106", "active"),
        acc("zed", "zed@tcmacademy.co.za", "ZZ1", "pending"),
      ],
    );
    expect(plan.unchanged).toBe(1);
    expect(plan.changed.map((r) => r.surname)).toEqual(["Beta"]);
    expect(plan.added.map((r) => r.surname).sort()).toEqual(["Alpha", "Delta", "Foxtrot"]);
    expect(plan.approve.map((a) => a.id)).toEqual(["ben"]);
    expect(plan.mismatched.map((m) => [m.account.id, m.rosterNumber])).toEqual([["dee", "DD104"]]);
    expect(plan.deactivate.map((a) => a.id).sort()).toEqual(["ann", "fay"]);
    expect(plan.notOnSheet.map((a) => a.id)).toEqual(["zed"]);
  });
});
