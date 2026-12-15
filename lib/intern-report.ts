// Intern attendance reports: today, a week (Monday to Friday) or a month.
// Pure functions, shared by the Admin reports tab, its Excel exports and
// the unit tests.

import { addDays, isWeekend } from "@/lib/intern";

export type Mark = "present" | "absent" | "none";

export interface ReportIntern {
  id: string;
  firstName: string;
  surname: string;
  employeeNumber: string | null;
  region: string;
  regionOrder: number;
  workLocation: string;
  department: string;
  mentorName: string;
  joined: string; // YYYY-MM-DD, South African date the account was made
  active: boolean;
}

export interface ReportRow {
  intern: ReportIntern;
  marks: Mark[];
  present: number;
  absent: number;
  flagged: boolean;
}

export interface Period {
  from: string;
  to: string;
  days: string[];
}

// 3 or more absences in a month is flagged
export const ABSENCE_FLAG = 3;

export function weekdayIndex(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

// Monday to Friday of the week that holds this day
export function weekOf(day: string): Period {
  const w = weekdayIndex(day);
  const monday = addDays(day, w === 0 ? -6 : 1 - w);
  const days = [0, 1, 2, 3, 4].map((i) => addDays(monday, i));
  return { from: days[0], to: days[4], days };
}

// every day of the month that holds this day
export function monthOf(day: string): Period {
  const first = `${day.slice(0, 7)}-01`;
  const days: string[] = [];
  for (let d = first; d.slice(0, 7) === first.slice(0, 7); d = addDays(d, 1)) days.push(d);
  return { from: first, to: days[days.length - 1], days };
}

// One mark per day. Signed is Present. An unsigned weekday is Absent from
// the day the intern joined up to today, but only while the account is
// active (we don't know when a deactivated intern left). Everything else
// (weekends, future days, before joining) is blank.
export function markFor(intern: ReportIntern, day: string, signed: boolean, today: string): Mark {
  if (signed) return "present";
  if (!intern.active || isWeekend(day) || day > today || day < intern.joined) return "none";
  return "absent";
}

export function buildReport(
  interns: ReportIntern[],
  signedDays: Map<string, Set<string>>,
  days: string[],
  today: string,
  flagAt = Number.POSITIVE_INFINITY,
): ReportRow[] {
  const rows = interns
    // deactivated interns only appear if they signed in this period
    .filter((i) => i.active || days.some((d) => signedDays.get(i.id)?.has(d)))
    .map((intern) => {
      const signed = signedDays.get(intern.id);
      const marks = days.map((d) => markFor(intern, d, !!signed?.has(d), today));
      const present = marks.filter((m) => m === "present").length;
      // today isn't over yet: an unsigned today shows "Not signed yet" and
      // is not counted (or flagged) as an absence until the day has passed
      const absent = marks.filter((m, k) => m === "absent" && days[k] !== today).length;
      return { intern, marks, present, absent, flagged: absent >= flagAt };
    });
  return rows.sort(
    (a, b) =>
      Number(b.flagged) - Number(a.flagged) ||
      a.intern.regionOrder - b.intern.regionOrder ||
      a.intern.surname.localeCompare(b.intern.surname) ||
      a.intern.firstName.localeCompare(b.intern.firstName),
  );
}

export interface ReportFilter {
  region: string; // "all" or a region name
  text: string; // matches name, MAN no., location, department or mentor
}

export function filterInterns(interns: ReportIntern[], f: ReportFilter): ReportIntern[] {
  const term = f.text.trim().toLowerCase();
  return interns.filter(
    (i) =>
      (f.region === "all" || i.region === f.region) &&
      (!term ||
        `${i.firstName} ${i.surname} ${i.employeeNumber ?? ""} ${i.workLocation} ${i.department} ${i.mentorName}`
          .toLowerCase()
          .includes(term)),
  );
}

export function dayHeading(day: string, short = false): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Intl.DateTimeFormat("en-ZA", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    ...(short ? {} : { month: "short" }),
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export interface ReportExport {
  title: string; // e.g. "Intern attendance, week of Mon 14 Dec 2026, Gauteng"
  days: string[];
  rows: ReportRow[];
  monthly: boolean;
  today?: string; // an unsigned today reads "Not signed yet", not Absent
}

export async function buildInternReportXlsx(r: ReportExport): Promise<ArrayBuffer> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "TCM Attendance";
  const ws = wb.addWorksheet(r.monthly ? "Month" : "Week", { views: [{ state: "frozen", ySplit: 3, xSplit: 6 }] });
  const fixed = ["Region", "Location", "Department", "Manager or mentor", "Name", "Surname", "MAN no."];
  const dayCols = r.days.map((d) => dayHeading(d, r.monthly));
  const tail = r.monthly ? ["Present", "Absent", `${ABSENCE_FLAG}+ absences`] : ["Present", "Absent"];
  ws.addRow([r.title]).font = { bold: true, size: 13 };
  ws.addRow([`Present = signed in that day. Absent = a weekday without a signature. Blank = weekend, before joining or not yet.`]);
  const header = ws.addRow([...fixed, ...dayCols, ...tail]);
  header.font = { bold: true };
  const label = (m: Mark, day: string) =>
    m === "present" ? (r.monthly ? "P" : "Present") : m === "absent" ? (day === r.today ? (r.monthly ? "-" : "Not signed yet") : r.monthly ? "A" : "Absent") : "";
  for (const row of r.rows) {
    const i = row.intern;
    const cells = [i.region, i.workLocation, i.department, i.mentorName, i.firstName, i.surname, i.employeeNumber ?? "", ...row.marks.map((m, k) => label(m, r.days[k])), row.present, row.absent];
    if (r.monthly) cells.push(row.flagged ? "Yes" : "");
    const added = ws.addRow(cells);
    row.marks.forEach((m, k) => {
      if (m === "absent" && r.days[k] !== r.today) added.getCell(fixed.length + 1 + k).font = { color: { argb: "FFB91C1C" } };
    });
  }
  ws.columns.forEach((c, k) => {
    c.width = k < fixed.length ? [14, 18, 18, 22, 16, 18, 12][k] : k < fixed.length + r.days.length ? (r.monthly ? 7 : 12) : 10;
  });
  ws.getColumn(7).numFmt = "@";
  ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3, column: fixed.length + dayCols.length + tail.length } };
  return wb.xlsx.writeBuffer() as Promise<ArrayBuffer>;
}
