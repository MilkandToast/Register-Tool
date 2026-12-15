// Programmes (intakes) of interns: the final export before a completed
// programme is deleted, and the reminder for programmes that ended a while
// ago but still hold records.

import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "@/lib/intern";
import type { Profile, Programme } from "@/lib/types";

// a programme that ended this many days ago and still has interns is flagged
export const PROGRAMME_GRACE_DAYS = 30;

export function endedLongAgo(p: Pick<Programme, "end_date" | "status">, internCount: number, today: string): boolean {
  return p.status === "active" && !!p.end_date && internCount > 0 && p.end_date < addDays(today, -PROGRAMME_GRACE_DAYS);
}

export interface ProgrammeDay {
  intern_id: string;
  day: string;
  signature_path: string | null;
  source?: "signed" | "admin";
  correction_reason?: string | null;
}

// All attendance of these interns, 1000 rows at a time (the API's page size).
export async function loadProgrammeDays(supabase: SupabaseClient, internIds: string[]): Promise<ProgrammeDay[]> {
  const out: ProgrammeDay[] = [];
  if (!internIds.length) return out;
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("intern_days")
      .select("intern_id, day, signature_path, source, correction_reason")
      .in("intern_id", internIds)
      .order("day")
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as ProgrammeDay[]));
    if (!data || data.length < 1000) return out;
  }
}

// Final export of a programme: one sheet of interns, one of every day they
// were present (signed, or marked by an administrator with the reason).
export async function buildProgrammeXlsx(
  programme: Pick<Programme, "name" | "start_date" | "end_date">,
  interns: Profile[],
  days: ProgrammeDay[],
  regionName: (id: string | null) => string,
): Promise<ArrayBuffer> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "TCM Attendance";
  const byId = new Map(interns.map((p) => [p.id, p]));
  const present = new Map<string, number>();
  for (const d of days) present.set(d.intern_id, (present.get(d.intern_id) ?? 0) + 1);

  const ws = wb.addWorksheet("Interns", { views: [{ state: "frozen", ySplit: 3 }] });
  ws.addRow([`Final export: ${programme.name}`]).font = { bold: true, size: 13 };
  ws.addRow([`Programme dates: ${programme.start_date ?? "?"} to ${programme.end_date ?? "?"}. ${interns.length} interns, ${days.length} days present.`]);
  const h = ws.addRow(["Name", "Surname", "Employee no.", "Email", "Region", "Location", "Department", "Manager or mentor", "Account", "Days present"]);
  h.font = { bold: true };
  for (const p of [...interns].sort((a, b) => a.surname.localeCompare(b.surname))) {
    ws.addRow([p.first_name, p.surname, p.employee_number ?? "", p.email, regionName(p.region_id), p.work_location ?? "", p.department ?? "", p.mentor_name ?? "", p.status, present.get(p.id) ?? 0]);
  }
  ws.columns.forEach((c, k) => (c.width = [16, 18, 12, 32, 14, 18, 18, 22, 12, 12][k]));
  ws.getColumn(3).numFmt = "@";

  const ds = wb.addWorksheet("Attendance", { views: [{ state: "frozen", ySplit: 1 }] });
  ds.addRow(["Date", "Name", "Surname", "Employee no.", "Region", "Present by", "Reason (if marked by an administrator)"]).font = { bold: true };
  for (const d of days) {
    const p = byId.get(d.intern_id);
    ds.addRow([d.day, p?.first_name ?? "", p?.surname ?? "", p?.employee_number ?? "", regionName(p?.region_id ?? null),
      d.source === "admin" ? "Administrator" : "Signature", d.source === "admin" ? (d.correction_reason ?? "") : ""]);
  }
  ds.columns.forEach((c, k) => (c.width = [12, 16, 18, 12, 14, 14, 40][k]));
  ds.getColumn(4).numFmt = "@";
  ds.autoFilter = { from: "A1", to: "G1" };
  return wb.xlsx.writeBuffer() as Promise<ArrayBuffer>;
}
