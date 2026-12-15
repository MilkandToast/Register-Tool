import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { HistoryList } from "@/components/HistoryList";
import { StatusPill } from "@/components/StatusPill";
import { formatTime } from "@/lib/format";
import { loadLearnerEntries } from "@/lib/learner-data";
import { getViewer } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

// A learner's last 30 registers, with totals.
export default async function StudentHistoryPage() {
  const viewer = await getViewer();
  if (viewer.profile?.participant_type === "intern") redirect("/intern/history");
  const entries = await loadLearnerEntries(await createClient(), viewer.userId, 30);
  const count = (f: (e: (typeof entries)[number]) => boolean) => entries.filter(f).length;

  return (
    <AppShell viewer={viewer} current="/student/history">
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">My attendance</h1>
      <HistoryList
        totals={[
          { label: "Signed", value: count((e) => e.status === "signed" && !e.is_late), tone: "text-emerald-700" },
          { label: "Late", value: count((e) => e.status === "signed" && !!e.is_late), tone: "text-amber-700" },
          { label: "Absent", value: count((e) => e.status === "absent"), tone: "text-red-700" },
          { label: "Excused", value: count((e) => e.status === "excused"), tone: "text-sky-700" },
        ]}
        items={entries.map((e) => ({
          key: e.id,
          day: e.attendance_sessions?.session_date,
          detail: [e.signed_at ? `Signed at ${formatTime(e.signed_at)}` : "", e.attendance_sessions?.label ?? ""].filter(Boolean).join(" · "),
          pill: <StatusPill status={e.status} late={e.is_late} />,
        }))}
        note="Your last 30 registers. Speak to your facilitator if something is wrong."
      />
    </AppShell>
  );
}
