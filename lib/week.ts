// The "This week" strip on the sign screens: Monday to Friday of the
// current week, one status per day. Pure functions, unit tested.
import { addDays } from "@/lib/intern";

export type WeekTone = "ok" | "late" | "absent" | "excused" | "none";
export interface WeekDay {
  day: string; // YYYY-MM-DD
  short: string; // Mon, Tue, ...
  label: string; // Signed, Late, Absent, Excused, Present, Today, or a dash
  tone: WeekTone;
}

const SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri"];

// Monday of the week that holds `day` (a Saturday or Sunday belongs to the week just ended).
export function mondayOf(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  return addDays(day, w === 0 ? -6 : 1 - w);
}

export function weekDays(today: string): { day: string; short: string }[] {
  const mon = mondayOf(today);
  return SHORT.map((short, i) => ({ day: addDays(mon, i), short }));
}

// Classroom learners: one entry per day from their registers. A day with no
// register shows a dash; today without an entry shows "Today".
export function learnerWeek(
  today: string,
  entries: { day: string; status: "signed" | "absent" | "excused"; late: boolean | null }[],
): WeekDay[] {
  const byDay = new Map(entries.map((e) => [e.day, e]));
  return weekDays(today).map(({ day, short }) => {
    const e = byDay.get(day);
    if (e?.status === "signed") return { day, short, label: e.late ? "Late" : "Signed", tone: e.late ? "late" : "ok" };
    if (e?.status === "absent") return { day, short, label: "Absent", tone: "absent" };
    if (e?.status === "excused") return { day, short, label: "Excused", tone: "excused" };
    return { day, short, label: day === today ? "Today" : "—", tone: "none" };
  });
}

// Interns: a signed day is Present; a past weekday since they joined without
// a signature is Absent (the same rule as the reports); today and later wait.
export function internWeek(today: string, joined: string, signedDays: Iterable<string>): WeekDay[] {
  const signed = new Set(signedDays);
  return weekDays(today).map(({ day, short }) => {
    if (signed.has(day)) return { day, short, label: "Present", tone: "ok" };
    if (day < today && day >= joined) return { day, short, label: "Absent", tone: "absent" };
    return { day, short, label: day === today ? "Today" : "—", tone: "none" };
  });
}
