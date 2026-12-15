import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { InternSignIn } from "@/components/InternSignIn";
import { StatusCard } from "@/components/StatusCard";
import { WeekStrip } from "@/components/WeekStrip";
import { formatDate, todayLocal } from "@/lib/format";
import { addDays, recentDays } from "@/lib/intern";
import { getViewer } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { internWeek } from "@/lib/week";

export default async function InternPage() {
  const viewer = await getViewer();
  const profile = viewer.profile;
  if (profile?.participant_type !== "intern") redirect("/");

  const today = todayLocal();
  const monthStart = today.slice(0, 8) + "01";
  // one small query: the days signed since the start of this month or week, whichever is earlier
  const since = addDays(today, -7) < monthStart ? addDays(today, -7) : monthStart;
  const supabase = await createClient();
  const { data } = await supabase
    .from("intern_days")
    .select("day")
    .eq("intern_id", viewer.userId)
    .gte("day", since)
    .order("day", { ascending: false });
  const signed = (data ?? []).map((d) => d.day as string);
  const signedToday = signed.includes(today);
  const joined = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" }).format(new Date(profile.created_at));
  const month = recentDays(today, joined > monthStart ? joined : monthStart, signed, 31);
  const present = month.filter((d) => d.status === "present").length;
  const absent = month.length - present;

  let body: React.ReactNode;
  if (profile.status === "pending") {
    body = (
      <StatusCard tone="amber" kicker="Waiting for approval" title="Your account isn't approved yet">
        An administrator needs to approve your account before you can sign in each day.
      </StatusCard>
    );
  } else if (profile.status === "deactivated") {
    body = <StatusCard tone="red" kicker="Deactivated" title="This account has been deactivated">Please speak to your manager or mentor.</StatusCard>;
  } else if (signedToday) {
    body = <StatusCard tone="green" kicker="Present" title="You're marked present today">{formatDate(today)}</StatusCard>;
  } else {
    body = (
      <div className="space-y-3">
        <StatusCard tone="open" kicker={formatDate(today)} title="You haven't signed in yet today" />
        <InternSignIn userId={viewer.userId} day={today} />
      </div>
    );
  }

  return (
    <AppShell viewer={viewer} current="/intern">
      <div className="mb-4">
        <h1 className="text-2xl font-semibold tracking-tight">Hello{profile.first_name ? `, ${profile.first_name}` : ""}</h1>
        <p className="text-sm text-slate-600">{[profile.work_location, profile.department].filter(Boolean).join(" · ")}</p>
      </div>
      <div className="space-y-6">
        {body}
        {profile.status === "active" && (
          <>
            <WeekStrip days={internWeek(today, joined, signed)} today={today} />
            <p className="text-sm text-slate-600">
              This month so far: <span className="font-semibold text-slate-900">{present} present</span> ·{" "}
              <span className={`font-semibold ${absent ? "text-red-700" : "text-slate-900"}`}>{absent} absent</span>
            </p>
          </>
        )}
      </div>
    </AppShell>
  );
}
