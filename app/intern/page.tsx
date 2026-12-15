import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { InternSignIn } from "@/components/InternSignIn";
import { formatDate, todayLocal } from "@/lib/format";
import { addDays, recentDays } from "@/lib/intern";
import { getViewer } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

const HISTORY_DAYS = 30;

export default async function InternPage() {
  const viewer = await getViewer();
  const profile = viewer.profile;
  if (profile?.participant_type !== "intern") redirect("/");

  const today = todayLocal();
  const supabase = await createClient();
  // one small query: the days signed in the last ~6 weeks
  const { data } = await supabase
    .from("intern_days")
    .select("day")
    .eq("intern_id", viewer.userId)
    .gte("day", addDays(today, -HISTORY_DAYS * 2))
    .order("day", { ascending: false });
  const signed = (data ?? []).map((d) => d.day as string);
  const signedToday = signed.includes(today);
  const joined = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" }).format(new Date(profile.created_at));
  const days = recentDays(today, joined, signed, HISTORY_DAYS);

  let body: React.ReactNode;
  if (profile.status === "pending") {
    body = (
      <div className="alert-info">
        <p className="font-semibold">Waiting for approval</p>
        <p>An administrator needs to approve your account before you can sign in each day.</p>
      </div>
    );
  } else if (profile.status === "deactivated") {
    body = <p className="alert-error">This account has been deactivated. Please speak to your manager or mentor.</p>;
  } else if (signedToday) {
    body = (
      <div className="card text-center">
        <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-2xl text-emerald-700">✓</div>
        <p className="text-lg font-semibold">You are marked present today</p>
        <p className="mt-1 text-sm text-slate-600">{formatDate(today)}</p>
      </div>
    );
  } else {
    body = <InternSignIn userId={viewer.userId} day={today} />;
  }

  return (
    <AppShell viewer={viewer} current="/intern">
      <div className="mb-4">
        <h1 className="text-2xl font-semibold tracking-tight">Hello{profile.first_name ? `, ${profile.first_name}` : ""}</h1>
        <p className="text-sm text-slate-600">
          {[profile.work_location, profile.department].filter(Boolean).join(" · ")}
        </p>
      </div>
      {body}

      {days.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">My attendance</h2>
          <div className="card overflow-x-auto p-0">
            <table className="table">
              <thead>
                <tr><th>Date</th><th>Status</th></tr>
              </thead>
              <tbody>
                {days.map((d) => (
                  <tr key={d.day}>
                    <td>{formatDate(d.day)}</td>
                    <td>
                      {d.status === "present"
                        ? <span className="pill bg-emerald-100 text-emerald-800">Present</span>
                        : <span className="pill bg-red-100 text-red-800">Absent</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-slate-500">A weekday without a signature counts as absent.</p>
        </section>
      )}
    </AppShell>
  );
}
