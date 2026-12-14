// Reading the intern intake sheet and planning a roster import. Pure
// functions, so the preview is the same in the browser and in tests.
//
// Only Name, Surname, MAN No, Outlook Email and the region are read. ID
// numbers, phone numbers and gender are never read, so they never leave
// the super admin's computer.

import { isInternEmail } from "@/lib/intern";

export type Cell = unknown;
export interface SheetData {
  name: string;
  rows: Cell[][];
}

export interface RosterRow {
  email: string | null;
  otherEmail: string | null;
  employeeNumber: string | null;
  firstName: string;
  surname: string;
  region: string | null;
  status: "active" | "resigned";
  tab: string;
}

export interface SkippedRow {
  tab: string;
  name: string;
  reason: string;
}

export interface ParsedRoster {
  rows: RosterRow[];
  skipped: SkippedRow[];
  skippedTabs: string[];
}

// sheet tab or "Region Tab" value -> region name in the app
const REGION_ALIASES: Record<string, string> = {
  gauteng: "Gauteng",
  "free state": "Free State",
  "western cape": "Western Cape",
  "cape town": "Western Cape",
  kzn: "KZN",
  "kwazulu-natal": "KZN",
  "eastern cape": "Eastern Cape",
  "port elizabeth": "Eastern Cape",
  "east london": "Eastern Cape",
  mthatha: "Eastern Cape",
  queenstown: "Eastern Cape",
};

// classroom learners (System Support, Technical Support) are not interns
const CLASSROOM_TABS = ["nqf4", "nqf5"];

export function regionFor(name: string): string | null {
  return REGION_ALIASES[name.trim().toLowerCase()] ?? null;
}

// exceljs gives hyperlinks and rich text as objects
export function cellText(c: Cell): string {
  if (c == null) return "";
  if (typeof c === "string") return c.trim();
  if (typeof c === "number" || typeof c === "boolean") return String(c);
  if (typeof c === "object") {
    const o = c as { text?: unknown; richText?: { text: string }[]; result?: unknown; hyperlink?: string };
    if (Array.isArray(o.richText)) return o.richText.map((r) => r.text).join("").trim();
    if (o.text != null) return cellText(o.text);
    if (o.result != null) return cellText(o.result);
    if (typeof o.hyperlink === "string") return o.hyperlink.replace(/^mailto:/i, "").trim();
  }
  return "";
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

export function parseRosterSheets(sheets: SheetData[]): ParsedRoster {
  const rows: RosterRow[] = [];
  const skipped: SkippedRow[] = [];
  const skippedTabs: string[] = [];

  for (const sheet of sheets) {
    const tab = sheet.name.trim();
    const resigned = tab.toLowerCase() === "resigned";
    if (CLASSROOM_TABS.includes(tab.toLowerCase())) {
      skippedTabs.push(`${tab} (classroom learners)`);
      continue;
    }
    const tabRegion = regionFor(tab);
    // header row: the first of the top rows that has both MAN No and Outlook Email
    const headerAt = sheet.rows.slice(0, 6).findIndex((r) => {
      const h = r.map((c) => norm(cellText(c)));
      return h.includes("manno") && h.includes("outlookemail");
    });
    if (headerAt < 0 || (!resigned && !tabRegion)) {
      skippedTabs.push(tab);
      continue;
    }
    const header = sheet.rows[headerAt].map((c) => norm(cellText(c)));
    const col = (k: string) => header.indexOf(k);
    const iName = col("name");
    const iSurname = col("surname");
    const iMan = col("manno");
    const iEmail = col("outlookemail");
    const iRegionTab = col("regiontab");

    for (const r of sheet.rows.slice(headerAt + 1)) {
      const firstName = cellText(r[iName]);
      const surname = cellText(r[iSurname]);
      const employeeNumber = cellText(r[iMan]).toUpperCase() || null;
      // a cell may hold two addresses, e.g. "a@tcmacademy.co.za / a@tcm.co.za"
      const emails = cellText(r[iEmail]).toLowerCase().split(/[\s/,;]+/).filter(Boolean);
      const tcm = emails.filter(isInternEmail);
      const rawEmail = tcm[0] ?? emails[0] ?? "";
      const otherEmail = tcm[1] ?? null;
      if (!firstName && !surname && !employeeNumber && !rawEmail) continue;
      const who = `${firstName} ${surname}`.trim() || employeeNumber || rawEmail;
      const region = resigned ? (iRegionTab >= 0 ? regionFor(cellText(r[iRegionTab])) : null) : tabRegion;

      if (rawEmail && !isInternEmail(rawEmail)) {
        if (resigned && employeeNumber) {
          // still useful: the MAN number is enough to find the account
          rows.push({ email: null, otherEmail: null, employeeNumber, firstName, surname, region, status: "resigned", tab });
        } else {
          skipped.push({ tab, name: who, reason: "Email is not a TCM address" });
        }
        continue;
      }
      if (!rawEmail && !resigned) {
        skipped.push({ tab, name: who, reason: "No email" });
        continue;
      }
      if (!employeeNumber && !resigned) {
        skipped.push({ tab, name: who, reason: "No MAN number" });
        continue;
      }
      if (!rawEmail && !employeeNumber) {
        skipped.push({ tab, name: who, reason: "No email or MAN number" });
        continue;
      }
      rows.push({ email: rawEmail || null, otherEmail, employeeNumber, firstName, surname, region, status: resigned ? "resigned" : "active", tab });
    }
  }

  // the same person twice: a later tab (e.g. Resigned) wins
  const byKey = new Map<string, RosterRow>();
  for (const row of rows) {
    const key = row.email ?? `man:${row.employeeNumber}`;
    const earlier = byKey.get(key);
    if (earlier && earlier.status === row.status) {
      skipped.push({ tab: row.tab, name: `${row.firstName} ${row.surname}`.trim(), reason: `Listed twice (also on ${earlier.tab})` });
      continue;
    }
    byKey.set(key, row);
  }
  return { rows: [...byKey.values()], skipped, skippedTabs };
}

export interface ExistingRoster {
  email: string | null;
  other_email: string | null;
  employee_number: string | null;
  first_name: string;
  surname: string;
  region: string | null;
  status: "active" | "resigned";
}

export interface InternAccount {
  id: string;
  email: string;
  employee_number: string | null;
  first_name: string;
  surname: string;
  status: "pending" | "active" | "deactivated";
  region: string | null;
}

export interface RosterPlan {
  added: RosterRow[];
  changed: RosterRow[];
  unchanged: number;
  approve: InternAccount[];
  deactivate: InternAccount[];
  // an account with a roster email but a different MAN number
  mismatched: { account: InternAccount; rosterNumber: string | null }[];
  // waiting interns the sheet doesn't list
  notOnSheet: InternAccount[];
}

const up = (s: string | null) => (s ?? "").toUpperCase();

// What importing would do, without doing it (mirrors import_intern_roster).
export function planRosterImport(rows: RosterRow[], existing: ExistingRoster[], accounts: InternAccount[]): RosterPlan {
  const plan: RosterPlan = { added: [], changed: [], unchanged: 0, approve: [], deactivate: [], mismatched: [], notOnSheet: [] };
  const merged = new Map<string, ExistingRoster>();
  for (const e of existing) merged.set(e.email ?? `man:${up(e.employee_number)}`, e);

  for (const row of rows) {
    const old =
      (row.email ? existing.find((e) => e.email === row.email) : undefined) ??
      (row.employeeNumber ? existing.find((e) => up(e.employee_number) === up(row.employeeNumber)) : undefined);
    const after: ExistingRoster = {
      email: row.email ?? old?.email ?? null,
      other_email: row.otherEmail,
      employee_number: row.employeeNumber ?? old?.employee_number ?? null,
      first_name: row.firstName,
      surname: row.surname,
      region: row.region ?? old?.region ?? null,
      status: row.status,
    };
    if (!old) plan.added.push(row);
    else if (JSON.stringify({ ...old, employee_number: up(old.employee_number) }) !== JSON.stringify({ ...after, employee_number: up(after.employee_number) })) plan.changed.push(row);
    else plan.unchanged++;
    if (old) merged.delete(old.email ?? `man:${up(old.employee_number)}`);
    merged.set(after.email ?? `man:${up(after.employee_number)}`, after);
  }

  const roster = [...merged.values()];
  const onSheet = new Set(rows.flatMap((r) => [r.email, r.otherEmail]).filter(Boolean));
  for (const a of accounts) {
    const active = roster.find((r) => r.status === "active" && (r.email === a.email || r.other_email === a.email));
    if (a.status === "pending" && active) {
      if (up(active.employee_number) === up(a.employee_number)) plan.approve.push(a);
      else plan.mismatched.push({ account: a, rosterNumber: active.employee_number });
    }
    const resigned = roster.some(
      (r) => r.status === "resigned" && ((r.email && r.email === a.email) || (r.other_email && r.other_email === a.email) || (r.employee_number && up(r.employee_number) === up(a.employee_number))),
    );
    if (resigned && a.status !== "deactivated") plan.deactivate.push(a);
    if (a.status === "pending" && !active && !onSheet.has(a.email) && !resigned) plan.notOnSheet.push(a);
  }
  return plan;
}

// what is sent to import_intern_roster
export function toImportRows(rows: RosterRow[]) {
  return rows.map((r) => ({
    email: r.email,
    other_email: r.otherEmail,
    employee_number: r.employeeNumber,
    first_name: r.firstName,
    surname: r.surname,
    region: r.region,
    status: r.status,
  }));
}
