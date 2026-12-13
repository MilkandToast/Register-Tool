"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Entry, Profile, Session } from "@/lib/types";

export interface RosterRow {
  studentId: string;
  firstName: string;
  surname: string;
  employeeNumber: string | null;
  entry: Entry | null;
  distance: number | null;
  accuracy: number | null;
  locationResult: string | null;
  codeFailures: number;
}

// Students currently in the class, merged with this session's entries.
// For a closed session the entries themselves are the roster (snapshots),
// plus anyone who joined later is left out on purpose.
export async function loadRoster(
  supabase: SupabaseClient,
  session: Session,
): Promise<RosterRow[]> {
  const [{ data: entries, error: entriesError }, { data: checks }, { data: attempts }] = await Promise.all([
    supabase.from("attendance_entries").select("*").eq("session_id", session.id),
    supabase.from("location_checks").select("id, distance_m, accuracy_m, result").eq("session_id", session.id),
    supabase.from("code_attempts").select("student_id, failures").eq("session_id", session.id),
  ]);
  const failuresByStudent = new Map((attempts ?? []).map((a) => [a.student_id as string, a.failures as number]));
  if (entriesError) throw entriesError;
  const checkById = new Map((checks ?? []).map((c) => [c.id as string, c]));
  const byStudent = new Map((entries as Entry[]).map((e) => [e.student_id, e]));

  const rows: RosterRow[] = [];
  if (session.status === "open") {
    const { data: members, error } = await supabase
      .from("class_memberships")
      .select("student_id, profiles!class_memberships_student_id_fkey(id, first_name, surname, employee_number, status)")
      .eq("class_id", session.class_id)
      .is("valid_to", null);
    if (error) throw error;
    for (const m of members ?? []) {
      const p = m.profiles as unknown as Profile;
      if (!p || p.status !== "active") continue;
      byStudent.delete(p.id);
      const entry = (entries as Entry[]).find((e) => e.student_id === p.id) ?? null;
      const check = entry?.location_check_id ? checkById.get(entry.location_check_id) : undefined;
      rows.push({
        studentId: p.id,
        firstName: entry?.first_name_snapshot ?? p.first_name,
        surname: entry?.surname_snapshot ?? p.surname,
        employeeNumber: entry?.employee_number_snapshot ?? p.employee_number,
        entry,
        distance: (check?.distance_m as number | null) ?? null,
        accuracy: (check?.accuracy_m as number | null) ?? null,
        locationResult: (check?.result as string | null) ?? null,
        codeFailures: failuresByStudent.get(p.id) ?? 0,
      });
    }
  }
  // entries for students no longer listed (moved class, deactivated) or closed sessions
  for (const e of byStudent.values()) {
    const check = e.location_check_id ? checkById.get(e.location_check_id) : undefined;
    rows.push({
      studentId: e.student_id,
      firstName: e.first_name_snapshot,
      surname: e.surname_snapshot,
      employeeNumber: e.employee_number_snapshot,
      entry: e,
      distance: (check?.distance_m as number | null) ?? null,
      accuracy: (check?.accuracy_m as number | null) ?? null,
      locationResult: (check?.result as string | null) ?? null,
      codeFailures: failuresByStudent.get(e.student_id) ?? 0,
    });
  }
  return rows.sort(
    (a, b) => a.surname.localeCompare(b.surname) || a.firstName.localeCompare(b.firstName),
  );
}
