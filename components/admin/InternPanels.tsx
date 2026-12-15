"use client";

import { useEffect, useState } from "react";
import { DeleteStudent } from "@/components/admin/DeleteStudent";
import { ResetPassword } from "@/components/admin/ResetPassword";
import SidePanel from "@/components/admin/SidePanel";
import { STATUS_LABEL } from "@/components/admin/table-kit";
import { LoadingBlock } from "@/components/Loading";
import { formatDate, formatDateTime, todayLocal } from "@/lib/format";
import { isValidMentorName, recentDays } from "@/lib/intern";
import { createClient } from "@/lib/supabase/client";
import type { Profile, Region } from "@/lib/types";

type Intern = Profile;

// The side panel for one intern: Edit or History. Loaded only when opened.
export default function InternPanel({
  intern,
  panel,
  regions,
  isSuper,
  programmeName,
  onClose,
  onChanged,
  onStatus,
}: {
  intern: Intern;
  panel: "edit" | "history";
  regions: Region[];
  isSuper: boolean;
  programmeName: string;
  onClose: () => void;
  onChanged: (message: string) => Promise<void>;
  onStatus: (status: "active" | "deactivated", reason: string) => Promise<void>;
}) {
  const name = `${intern.first_name} ${intern.surname}`.trim() || intern.email;
  const region = regions.find((r) => r.id === intern.region_id)?.name;
  return (
    <SidePanel title={name} description={`${intern.email} · ${STATUS_LABEL[intern.status]}`} onClose={onClose}>
      {panel === "edit" && isSuper ? (
        <EditIntern intern={intern} regions={regions} onSaved={onChanged} onStatus={onStatus} />
      ) : (
        <div className="space-y-4">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <dt className="text-slate-500">MAN no.</dt><dd>{intern.employee_number}</dd>
            <dt className="text-slate-500">Region</dt><dd>{region}</dd>
            <dt className="text-slate-500">Location</dt><dd>{intern.work_location}</dd>
            <dt className="text-slate-500">Department</dt><dd>{intern.department}</dd>
            <dt className="text-slate-500">Manager or mentor</dt><dd>{intern.mentor_name}</dd>
            <dt className="text-slate-500">Programme</dt><dd>{programmeName || "None"}</dd>
          </dl>
          <InternHistory intern={intern} />
        </div>
      )}
    </SidePanel>
  );
}

function EditIntern({
  intern,
  regions,
  onSaved,
  onStatus,
}: {
  intern: Intern;
  regions: Region[];
  onSaved: (msg: string) => Promise<void> | void;
  onStatus: (status: "active" | "deactivated", reason: string) => Promise<void> | void;
}) {
  const [f, setF] = useState({
    first: intern.first_name,
    surname: intern.surname,
    emp: intern.employee_number ?? "",
    region: intern.region_id ?? "",
    location: intern.work_location ?? "",
    department: intern.department ?? "",
    mentor: intern.mentor_name ?? "",
    reason: "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const field = (key: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [key]: e.target.value });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (f.reason.trim().length < 5) return setError("Give a reason (at least 5 characters).");
    if (!f.region || !f.location.trim() || !f.department.trim()) return setError("Region, location and department are needed.");
    if (!isValidMentorName(f.mentor)) return setError("Type the manager or mentor's name, not their MAN number.");
    setBusy(true);
    const supabase = createClient();
    const details = await supabase.rpc("update_student_details", {
      p_user_id: intern.id,
      p_first_name: f.first,
      p_surname: f.surname,
      p_employee_number: f.emp,
      p_cellphone: null,
      p_reason: f.reason,
    });
    const work = details.error
      ? details
      : await supabase.rpc("update_intern_details", {
          p_user_id: intern.id,
          p_region_id: f.region,
          p_work_location: f.location,
          p_department: f.department,
          p_mentor_name: f.mentor,
          p_reason: f.reason,
        });
    setBusy(false);
    const err = details.error ?? work.error;
    if (err) return setError(err.message.includes("duplicate") ? "That MAN number belongs to someone else." : err.message);
    onSaved(`Details saved for ${f.first}. Past days keep the details they were signed with.`);
  }

  return (
    <div className="space-y-6">
      <form onSubmit={save} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="ei-first">Name</label>
            <input id="ei-first" className="input" value={f.first} onChange={field("first")} />
          </div>
          <div>
            <label className="label" htmlFor="ei-surname">Surname</label>
            <input id="ei-surname" className="input" value={f.surname} onChange={field("surname")} />
          </div>
          <div>
            <label className="label" htmlFor="ei-emp">MAN no.</label>
            <input id="ei-emp" className="input font-mono uppercase" value={f.emp} onChange={field("emp")} />
          </div>
          <div>
            <label className="label" htmlFor="ei-region">Region</label>
            <select id="ei-region" className="input" value={f.region} onChange={field("region")}>
              {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="ei-location">Location</label>
            <input id="ei-location" className="input" value={f.location} onChange={field("location")} />
          </div>
          <div>
            <label className="label" htmlFor="ei-dept">Department</label>
            <input id="ei-dept" className="input" value={f.department} onChange={field("department")} />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="ei-mentor">Manager or mentor&apos;s name</label>
          <input id="ei-mentor" className="input" value={f.mentor} onChange={field("mentor")} />
        </div>
        <div>
          <label className="label" htmlFor="ei-reason">Reason for the change</label>
          <input id="ei-reason" className="input" placeholder="Required, saved in the audit log" value={f.reason} onChange={field("reason")} />
        </div>
        {error && <p className="alert-error" role="alert">{error}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? "Saving..." : "Save changes"}</button>
      </form>

      <section className="space-y-3 border-t border-slate-100 pt-4">
        <h3 className="font-semibold">Account</h3>
        <div className="flex flex-wrap gap-2">
          {intern.status !== "deactivated" ? (
            <button type="button" className="btn-secondary" onClick={() => onStatus("deactivated", f.reason.trim() || "Deactivated by admin")}>Deactivate account</button>
          ) : (
            <button type="button" className="btn-secondary" onClick={() => onStatus("active", f.reason.trim() || "Reactivated by admin")}>Reactivate account</button>
          )}
          <ResetPassword userId={intern.id} name={intern.first_name || intern.email} />
        </div>
        <p className="text-xs text-slate-500">Deactivated interns cannot sign in, but their past days stay on record. Joined {formatDateTime(intern.created_at)}.</p>
      </section>

      <section className="space-y-3 border-t border-slate-100 pt-4">
        <h3 className="font-semibold text-red-700">Delete</h3>
        <DeleteStudent userId={intern.id} name={`${intern.first_name} ${intern.surname}`.trim() || intern.email} onDeleted={(m) => onSaved(m)} label="Delete intern" />
      </section>
    </div>
  );
}

function InternHistory({ intern }: { intern: Intern }) {
  const [signed, setSigned] = useState<string[] | null>(null);
  const today = todayLocal();
  useEffect(() => {
    createClient()
      .from("intern_days")
      .select("day")
      .eq("intern_id", intern.id)
      .order("day", { ascending: false })
      .limit(100)
      .then(({ data }) => setSigned((data ?? []).map((d) => d.day as string)));
  }, [intern.id]);
  if (!signed) return <LoadingBlock rows={2} />;
  const joined = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" }).format(new Date(intern.created_at));
  const days = recentDays(today, joined, signed, 30);
  if (days.length === 0) return <p className="text-sm text-slate-600">No days recorded yet.</p>;
  const present = days.filter((d) => d.status === "present").length;
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">Present {present} of the last {days.length} working days.</p>
      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
        {days.map((d) => (
          <li key={d.day} className="flex items-center justify-between px-3 py-2.5">
            <span>{formatDate(d.day)}</span>
            {d.status === "present"
              ? <span className="pill bg-emerald-100 text-emerald-800">Present</span>
              : <span className="pill bg-red-100 text-red-800">Absent</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
