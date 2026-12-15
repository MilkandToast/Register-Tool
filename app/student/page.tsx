import { AppShell } from "@/components/AppShell";
import { SignRegister } from "@/components/SignRegister";
import { SessionWatcher } from "@/components/SessionWatcher";
import { StatusPill } from "@/components/StatusPill";
import { redirect } from "next/navigation";
import { formatDate, formatTime, todayLocal } from "@/lib/format";
import { getViewer } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import type { ClassRow, Entry, Session } from "@/lib/types";

export default async function StudentPage() {
  const viewer = await getViewer();
  const profile = viewer.profile;
  if (profile?.participant_type === "intern") redirect("/intern");
  const supabase = await createClient();

  const { data: membership } = await supabase
    .from("class_memberships")
    .select("class_id, classes(id, code, name)")
    .eq("student_id", viewer.userId)
    .is("valid_to", null)
    .maybeSingle();
  const cls = (membership?.classes ?? null) as unknown as ClassRow | null;

  let openSession: Session | null = null;
  if (cls) {
    const { data } = await supabase
      .from("attendance_sessions")
      .select("*")
      .eq("class_id", cls.id)
      .eq("status", "open")
      .maybeSingle();
    // a register left open from an earlier day cannot be signed
    const s = (data as Session | null) ?? null;
    openSession = s && s.session_date === todayLocal() ? s : null;
  }

  const { data: entriesData } = await supabase
    .from("attendance_entries")
    .select("*, attendance_sessions(session_date, label)")
    .eq("student_id", viewer.userId)
    .order("created_at", { ascending: false })
    .limit(30);
  const entries = (entriesData ?? []) as (Entry & { attendance_sessions: { session_date: string; label: string | null } })[];
  const signedThisSession = openSession ? entries.find((e) => e.session_id === openSession!.id) : undefined;

  let body: React.ReactNode;
  if (!profile) {
    body = <p className="alert-error">Your profile could not be loaded. Please log out and in again.</p>;
  } else if (profile.status === "pending") {
    body = (
      <div className="alert-info">
        <p className="font-semibold">Waiting for approval</p>
        <p>An administrator needs to approve your account and assign your class before you can sign.</p>
      </div>
    );
  } else if (profile.status === "deactivated") {
    body = <p className="alert-error">This account has been deactivated. Please speak to your facilitator.</p>;
  } else if (!cls) {
    body = (
      <div className="alert-info">
        <p className="font-semibold">No class yet</p>
        <p>An administrator still needs to assign you to System Support or Technical Support.</p>
      </div>
    );
  } else if (!openSession) {
    body = (
      <div className="card text-center">
        <p className="text-lg font-semibold">The register is closed</p>
        <p className="mt-1 text-sm text-slate-600">Attendance is not available right now. This page updates by itself when your facilitator opens the register.</p>
      </div>
    );
  } else if (signedThisSession && signedThisSession.status === "signed") {
    body = (
      <div className="card text-center">
        <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-2xl text-emerald-700">✓</div>
        <p className="text-lg font-semibold">You have signed today&apos;s register</p>
        <p className="mt-1 text-sm text-slate-600">{cls.name} · {formatDate(openSession.session_date)}</p>
        <p className="mt-3 text-3xl font-semibold tabular-nums">{formatTime(signedThisSession.signed_at)}</p>
        <p className="text-xs text-slate-500">Recorded by the server, South African time</p>
      </div>
    );
  } else if (signedThisSession) {
    body = (
      <div className="card text-center">
        <p className="text-lg font-semibold">Your attendance for today is recorded</p>
        <p className="mt-1 text-sm text-slate-600">{cls.name} · {formatDate(openSession.session_date)}</p>
        <div className="mt-3"><StatusPill status={signedThisSession.status} late={signedThisSession.is_late} /></div>
        <p className="mt-2 text-xs text-slate-500">Your facilitator updated this entry. Speak to them if it is wrong.</p>
      </div>
    );
  } else {
    body = <SignRegister session={openSession} className={cls.name} userId={viewer.userId} />;
  }

  return (
    <AppShell viewer={viewer} current="/student">
      {cls && <SessionWatcher classId={cls.id} />}
      <div className="mb-4">
        <h1 className="text-2xl font-semibold tracking-tight">Hello{profile?.first_name ? `, ${profile.first_name}` : ""}</h1>
        {cls && <p className="text-sm text-slate-600">{cls.name}</p>}
      </div>
      {body}

      {entries.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">My attendance</h2>
          <div className="card overflow-x-auto p-0">
            <table className="table">
              <thead>
                <tr><th>Date</th><th>Status</th><th>Signed at</th></tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id}>
                    <td>{formatDate(e.attendance_sessions?.session_date)}{e.attendance_sessions?.label ? ` · ${e.attendance_sessions.label}` : ""}</td>
                    <td><StatusPill status={e.status} late={e.is_late} /></td>
                    <td className="tabular-nums">{formatTime(e.signed_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </AppShell>
  );
}
