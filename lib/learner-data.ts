import type { createClient } from "@/lib/supabase/server";
import type { Entry } from "@/lib/types";

type Server = Awaited<ReturnType<typeof createClient>>;
export type LearnerEntry = Entry & { attendance_sessions: { session_date: string; label: string | null } };

// A learner's most recent register entries, newest first.
export async function loadLearnerEntries(supabase: Server, userId: string, limit = 30): Promise<LearnerEntry[]> {
  const { data } = await supabase
    .from("attendance_entries")
    .select("*, attendance_sessions(session_date, label)")
    .eq("student_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit);
  return (data ?? []) as LearnerEntry[];
}
