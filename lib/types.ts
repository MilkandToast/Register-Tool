export type AppRole = "super_admin" | "manager" | "facilitator" | "student";
export type AccountStatus = "pending" | "active" | "deactivated";
export type EntryStatus = "signed" | "absent" | "excused";

export interface Profile {
  id: string;
  first_name: string;
  surname: string;
  employee_number: string | null;
  cellphone: string | null;
  email: string;
  status: AccountStatus;
  created_at: string;
  privacy_version: string | null;
  privacy_accepted_at: string | null;
  must_change_password: boolean;
  participant_type: ParticipantType;
  region_id: string | null;
  work_location: string | null;
  department: string | null;
  mentor_name: string | null;
  programme_id?: string | null;
}

export interface Programme {
  id: string;
  name: string;
  start_date: string | null;
  end_date: string | null;
  status: "active" | "deleted";
  created_at: string;
  deleted_at: string | null;
  deleted_summary: { interns: number; days: number; signatures: number } | null;
}

export type ParticipantType = "student" | "intern";

export interface Region {
  id: string;
  name: string;
  sort_order: number;
  active: boolean;
}

export interface InternDay {
  id: string;
  intern_id: string;
  day: string;
  signed_at: string;
  signature_path: string | null; // null when an administrator marked the day
  source: "signed" | "admin";
  correction_reason: string | null;
  first_name_snapshot: string;
  surname_snapshot: string;
  employee_number_snapshot: string | null;
  region_id: string | null;
  work_location_snapshot: string | null;
  department_snapshot: string | null;
  mentor_name_snapshot: string | null;
}

export interface ClassRow {
  id: string;
  code: string;
  name: string;
}

export interface Session {
  id: string;
  class_id: string;
  session_date: string;
  label: string | null;
  starts_at: string | null;
  grace_minutes: number;
  status: "open" | "closed";
  opened_by: string;
  opened_at: string;
  closed_by: string | null;
  closed_at: string | null;
}

export interface Entry {
  id: string;
  session_id: string;
  class_id: string;
  student_id: string;
  status: EntryStatus;
  signed_at: string | null;
  is_late: boolean | null;
  first_name_snapshot: string;
  surname_snapshot: string;
  employee_number_snapshot: string | null;
  signature_path: string | null;
  location_check_id: string | null;
  created_via: string;
}

export interface CodeAttempt {
  session_id: string;
  student_id: string;
  failures: number;
}

export interface SignResult {
  ok: boolean;
  code?: string;
  message?: string;
  class?: string;
  session_date?: string;
  signed_at?: string;
  is_late?: boolean | null;
}

export const STAFF_ROLES: AppRole[] = ["super_admin", "manager", "facilitator"];
