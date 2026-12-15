import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { SessionWatcher } from "@/components/SessionWatcher";
import { SignRegister } from "@/components/SignRegister";
import { StatusCard } from "@/components/StatusCard";
import { StatusPill } from "@/components/StatusPill";
import { WeekStrip } from "@/components/WeekStrip";
import { formatDate, formatTime, todayLocal } from "@/lib/format";
import { loadLearnerEntries } from "@/lib/learner-data";
import { getViewer } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import type { ClassRow, Session } from "@/lib/types";
import { learnerWeek } from "@/lib/week";

export default async function StudentPage() {
  const viewer = await getViewer();
  const profile = viewer.profile;
  if (profile?.participant_type === "intern") redirect("/intern");
  const supabase = await createClient();
  const today = todayLocal();

  const [{ data: membership }, entries] = await Promise.all([
    supabase
      .from("class_memberships")
      .select("class_id, classes(id, code, name)")
      .eq("student_id", viewer.userId)
      .is("valid_to", null)
      .maybeSingle(),
    // this week's registers only need the last few entries
    loadLearnerEntries(supabase, viewer.userId, 10),
  ]);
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
    openSession = s && s.session_date === today ? s : null;
  }
  const mine = openSession ? entries.find((e) => e.session_id === openSession!.id) : undefined;

  let body: React.ReactNode;
  if (!profile) {
    body = <StatusCard tone="red" kicker="Problem" title="Your profile could not be loaded">Please log out and in again.</StatusCard>;
  } else if (profile.status === "pending") {
    body = (
      <StatusCard tone="amber" kicker="Waiting for approval" title="Your account isn't approved yet">
        An administrator needs to approve your account and assign your class before you can sign.
      </StatusCard>
    );
  } else if (profile.status === "deactivated") {
    body = <StatusCard tone="red" kicker="Deactivated" title="This account has been deactivated">Please speak to your facilitator.</StatusCard>;
  } else if (!cls) {
    body = (
      <StatusCard tone="amber" kicker="No class yet" title="You haven't been put in a class">
        An administrator still needs to assign you to System Support or Technical Support.
      </StatusCard>
    );
  } else if (!openSession) {
    body = (
      <StatusCard tone="grey" kicker="Register closed" title={`${cls.name} · ${formatDate(today)}`}>
        Attendance is not available right now. This page updates by itself when your facilitator opens the register.
      </StatusCard>
    );
  } else if (mine?.status === "signed") {
    body = (
      <StatusCard tone="green" kicker="Signed" title="You're in for today">
        {cls.name} · {formatDate(openSession.session_date)} · signed at{" "}
        <span className="font-semibold tabular-nums text-slate-900">{formatTime(mine.signed_at)}</span>
        {mine.is_late ? " · marked late" : ""}
      </StatusCard>
    );
  } else if (mine) {
    body = (
      <StatusCard tone="blue" kicker="Recorded" title="Your attendance for today is recorded">
        <span className="mr-2 align-middle"><StatusPill status={mine.status} late={mine.is_late} /></span>
        Your facilitator updated this entry. Speak to them if it is wrong.
      </StatusCard>
    );
  } else {
    body = (
      <div className="space-y-3">
        <StatusCard
          tone="open"
          kicker="Register open"
          title={`${cls.name} · ${formatDate(openSession.session_date)}${openSession.label ? ` · ${openSession.label}` : ""}`}
        />
        <SignRegister session={openSession} userId={viewer.userId} />
      </div>
    );
  }

  const week = learnerWeek(
    today,
    entries.map((e) => ({ day: e.attendance_sessions?.session_date, status: e.status, late: e.is_late })),
  );

  return (
    <AppShell viewer={viewer} current="/student">
      {cls && <SessionWatcher classId={cls.id} />}
      <div className="mb-4">
        <h1 className="text-2xl font-semibold tracking-tight">Hello{profile?.first_name ? `, ${profile.first_name}` : ""}</h1>
        {cls && <p className="text-sm text-slate-600">{cls.name}</p>}
      </div>
      <div className="space-y-6">
        {body}
        {profile?.status === "active" && cls && <WeekStrip days={week} today={today} />}
      </div>
    </AppShell>
  );
}
