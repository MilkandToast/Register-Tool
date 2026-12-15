import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { HistoryList } from "@/components/HistoryList";
import { todayLocal } from "@/lib/format";
import { addDays, recentDays } from "@/lib/intern";
import { getViewer } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

const HISTORY_DAYS = 30;

// An intern's last 30 working days (and any weekend day they signed).
export default async function InternHistoryPage() {
  const viewer = await getViewer();
  const profile = viewer.profile;
  if (profile?.participant_type !== "intern") redirect("/student/history");

  const today = todayLocal();
  const { data } = await (await createClient())
    .from("intern_days")
    .select("day, source")
    .eq("intern_id", viewer.userId)
    .gte("day", addDays(today, -HISTORY_DAYS * 2))
    .order("day", { ascending: false });
  const rows = (data ?? []) as { day: string; source: string }[];
  const byAdmin = new Set(rows.filter((r) => r.source === "admin").map((r) => r.day));
  const joined = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" }).format(new Date(profile.created_at));
  const days = recentDays(today, joined, rows.map((r) => r.day), HISTORY_DAYS);
  const present = days.filter((d) => d.status === "present").length;

  return (
    <AppShell viewer={viewer} current="/intern/history">
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">My attendance</h1>
      <HistoryList
        totals={[
          { label: "Present", value: present, tone: "text-emerald-700" },
          { label: "Absent", value: days.length - present, tone: "text-red-700" },
        ]}
        items={days.map((d) => ({
          key: d.day,
          day: d.day,
          detail: byAdmin.has(d.day) ? "Marked by an administrator" : d.status === "absent" ? "No signature" : "",
          pill:
            d.status === "present" ? (
              <span className="pill bg-emerald-100 text-emerald-800">Present</span>
            ) : (
              <span className="pill bg-red-100 text-red-800">Absent</span>
            ),
        }))}
        note="Your last 30 working days. A weekday without a signature counts as absent."
      />
    </AppShell>
  );
}
