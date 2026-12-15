// Rules and helpers for workplace interns. Pure functions only, so they
// run the same in the browser, on the server and in unit tests. The
// database enforces the same rules (see the interns migration).

export const INTERN_EMAIL_DOMAINS = ["tcmacademy.co.za", "tcm.co.za"];

export function isInternEmail(email: string): boolean {
  const domain = email.trim().toLowerCase().split("@")[1] ?? "";
  return /^[^@\s]+@[^@\s]+$/.test(email.trim()) && INTERN_EMAIL_DOMAINS.includes(domain);
}

// MAN numbers are exactly 5 characters: 2 letters, then a letter or digit,
// then 2 digits (AB123 or ABC12), as on the HR intake sheet.
export const MAN_NUMBER_LENGTH = 5;
export function isValidManNumber(value: string): boolean {
  return /^[A-Z]{2}[A-Z0-9][0-9]{2}$/.test(value.trim().toUpperCase());
}
// what the box keeps while typing: capitals and digits, at most 5
export function cleanManNumber(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, MAN_NUMBER_LENGTH);
}

// The domain part of a typed email when it is not a TCM work address
// (used to warn while typing), or null when it is fine or not finished.
export function wrongEmailDomain(email: string): string | null {
  const at = email.trim().toLowerCase().split("@");
  if (at.length !== 2 || !at[1] || !at[1].includes(".")) return null;
  return INTERN_EMAIL_DOMAINS.includes(at[1]) ? null : at[1];
}

// A manager or mentor is given by name, never by staff (MAN) number.
export function isValidMentorName(name: string): boolean {
  const n = name.trim();
  return n.length <= 100 && /[A-Za-z].*[A-Za-z]/.test(n) && !/\d/.test(n);
}

export function internSignaturePath(day: string, userId: string): string {
  return `intern/${day}/${userId}.png`;
}

// YYYY-MM-DD arithmetic on plain dates (no time zones involved)
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function isWeekend(day: string): boolean {
  const [y, m, d] = day.split("-").map(Number);
  const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return w === 0 || w === 6;
}

export type DayStatus = "present" | "absent";

export interface DayRecord {
  day: string;
  status: DayStatus;
}

// An intern's recent days, newest first: every weekday from the day they
// joined until today, plus any weekend day they signed. Today only shows
// once signed, because the day isn't over yet.
export function recentDays(today: string, joined: string, signedDays: Iterable<string>, limit = 30): DayRecord[] {
  const signed = new Set(signedDays);
  const out: DayRecord[] = [];
  for (let day = today; day >= joined && out.length < limit; day = addDays(day, -1)) {
    if (signed.has(day)) out.push({ day, status: "present" });
    else if (day !== today && !isWeekend(day)) out.push({ day, status: "absent" });
  }
  return out;
}

export interface InternForDay {
  id: string;
  firstName: string;
  surname: string;
  employeeNumber: string | null;
  regionName: string;
  regionOrder: number;
  workLocation: string;
  department: string;
  mentorName: string;
  createdAt: string; // ISO timestamp the account was made
}

export interface InternSigned {
  internId: string;
  signedAt: string;
  signaturePath: string | null;
  // set when an administrator marked the day present instead
  correctionReason?: string | null;
  // what the intern's details were when they signed
  firstName: string;
  surname: string;
  employeeNumber: string | null;
  regionName: string;
  regionOrder: number;
  workLocation: string;
  department: string;
  mentorName: string;
}

export interface InternDayRow {
  internId: string;
  firstName: string;
  surname: string;
  employeeNumber: string | null;
  workLocation: string;
  department: string;
  mentorName: string;
  status: DayStatus;
  signaturePath: string | null;
  // "Marked present by an administrator: reason"
  note?: string | null;
}

export interface InternRegion {
  region: string;
  rows: InternDayRow[];
}

// The intern register for one day, grouped by region and sorted by surname.
// Everyone who signed is Present. On a weekday, active interns whose
// account existed that day and who didn't sign are Absent. Weekends list
// only those who signed.
export function buildInternRegister(day: string, interns: InternForDay[], signed: InternSigned[]): InternRegion[] {
  const groups = new Map<string, { order: number; rows: InternDayRow[] }>();
  const add = (region: string, order: number, row: InternDayRow) => {
    const g = groups.get(region) ?? { order, rows: [] };
    g.rows.push(row);
    groups.set(region, g);
  };
  const signedIds = new Set<string>();
  for (const s of signed) {
    signedIds.add(s.internId);
    add(s.regionName, s.regionOrder, {
      internId: s.internId,
      firstName: s.firstName,
      surname: s.surname,
      employeeNumber: s.employeeNumber,
      workLocation: s.workLocation,
      department: s.department,
      mentorName: s.mentorName,
      status: "present",
      signaturePath: s.signaturePath,
      note: s.correctionReason ? `Marked present by an administrator: ${s.correctionReason}` : null,
    });
  }
  if (!isWeekend(day)) {
    for (const i of interns) {
      if (signedIds.has(i.id) || i.createdAt.slice(0, 10) > day) continue;
      add(i.regionName, i.regionOrder, {
        internId: i.id,
        firstName: i.firstName,
        surname: i.surname,
        employeeNumber: i.employeeNumber,
        workLocation: i.workLocation,
        department: i.department,
        mentorName: i.mentorName,
        status: "absent",
        signaturePath: null,
      });
    }
  }
  const byName = (a: InternDayRow, b: InternDayRow) =>
    a.surname.localeCompare(b.surname) || a.firstName.localeCompare(b.firstName);
  return [...groups.entries()]
    .sort((a, b) => a[1].order - b[1].order || a[0].localeCompare(b[0]))
    .map(([region, g]) => ({ region, rows: g.rows.sort(byName) }));
}

// The sign page belongs to one day. If it was opened before midnight and the
// button is pressed after it, the signature would be saved under yesterday.
export function newDayMessage(pageDay: string, today: string): string | null {
  if (pageDay === today) return null;
  return "The date changed while this page was open, so it has been updated for today. Please press the button again to mark yourself present.";
}

// Turns the server's "upload not found" (usually a wrong date on the device)
// into something an intern can act on.
export function signErrorMessage(message: string): string {
  if (/signature upload not found/i.test(message)) {
    return "Your signature didn't reach us for today's date. Refresh the page and sign again. If it keeps happening, check that the date and time on your device are correct.";
  }
  return message;
}
