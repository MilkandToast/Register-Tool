"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { DeleteStudent } from "@/components/admin/DeleteStudent";
import { ProgrammesPanel } from "@/components/admin/ProgrammesPanel";
import { ResetPassword } from "@/components/admin/ResetPassword";
import { RosterImport } from "@/components/admin/RosterImport";
import { StudentBulkBar } from "@/components/admin/StudentBulkBar";
import { formatDate, formatDateTime, todayLocal } from "@/lib/format";
import { isValidMentorName, recentDays } from "@/lib/intern";
import { createClient } from "@/lib/supabase/client";
import type { AccountStatus, Profile, Programme, Region } from "@/lib/types";

type Intern = Profile;

const STATUS_LABEL: Record<AccountStatus, string> = { pending: "Waiting", active: "Active", deactivated: "Deactivated" };
const STATUS_CLASS: Record<AccountStatus, string> = {
  pending: "bg-amber-100 text-amber-800",
  active: "bg-emerald-100 text-emerald-800",
  deactivated: "bg-slate-200 text-slate-700",
};

// Admin > Interns: approve, edit and find interns by region. The manager
// sees the same list read-only.
export function InternsAdmin({ isSuper }: { isSuper: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const [interns, setInterns] = useState<Intern[] | null>(null);
  const [regions, setRegions] = useState<Region[]>([]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"all" | AccountStatus>("all");
  const [region, setRegion] = useState("all");
  const [programmes, setProgrammes] = useState<Programme[]>([]);
  const [programme, setProgramme] = useState("all");
  const [showProgrammes, setShowProgrammes] = useState(false);
  const [bulkProgramme, setBulkProgramme] = useState("");
  const [expanded, setExpanded] = useState<{ id: string; panel: "edit" | "history" } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [failures, setFailures] = useState<string[]>([]);
  const [showImport, setShowImport] = useState(false);
  // emails on the roster (active), and how many people it lists
  const [roster, setRoster] = useState<{ emails: Set<string>; count: number }>({ emails: new Set(), count: 0 });

  const load = useCallback(async () => {
    const [p, r, ro, pg] = await Promise.all([
      supabase.from("profiles").select("*").eq("participant_type", "intern").order("surname"),
      supabase.from("regions").select("*").order("sort_order"),
      supabase.from("intern_roster").select("email, other_email, status"),
      supabase.from("programmes").select("*").order("created_at", { ascending: false }),
    ]);
    setProgrammes((pg.data ?? []) as Programme[]);
    if (p.error || r.error) return setError((p.error ?? r.error)!.message);
    setInterns(p.data as Intern[]);
    setRegions(r.data as Region[]);
    const active = ((ro.data ?? []) as { email: string | null; other_email: string | null; status: string }[]).filter((x) => x.status === "active");
    setRoster({ emails: new Set(active.flatMap((x) => [x.email, x.other_email]).filter((x): x is string => !!x)), count: active.length });
  }, [supabase]);

  useEffect(() => {
    load();
  }, [load]);

  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>, ok: string) {
    setError("");
    setNotice("");
    const { error } = await fn();
    if (error) setError(error.message);
    else setNotice(ok);
    await load();
  }

  const all = interns ?? [];
  const regionName = (id: string | null) => regions.find((r) => r.id === id)?.name ?? "";
  const term = search.trim().toLowerCase();
  const list = all
    .filter((p) => status === "all" || p.status === status)
    .filter((p) => region === "all" || p.region_id === region)
    .filter((p) => programme === "all" || (programme === "none" ? !p.programme_id : p.programme_id === programme))
    .filter((p) =>
      !term ||
      `${p.first_name} ${p.surname} ${p.employee_number ?? ""} ${p.email} ${p.work_location ?? ""} ${p.department ?? ""} ${p.mentor_name ?? ""}`
        .toLowerCase()
        .includes(term),
    );
  const pendingCount = all.filter((p) => p.status === "pending").length;
  const regionCount = (id: string) => all.filter((p) => p.region_id === id).length;
  const activeProgrammes = programmes.filter((p) => p.status === "active");
  const programmeName = (id: string | null | undefined) => programmes.find((p) => p.id === id)?.name ?? "";
  const noProgramme = all.filter((p) => !p.programme_id).length;

  async function setProgrammeFor(ids: string[]) {
    const target = bulkProgramme === "none" ? null : bulkProgramme;
    setError("");
    setNotice("");
    const { data, error } = await supabase.rpc("set_intern_programme", { p_user_ids: ids, p_programme_id: target, p_reason: "Set programme (bulk)" });
    if (error) return setError(error.message);
    setNotice(target ? `${data ?? ids.length} interns put in ${programmeName(target)}.` : `${data ?? ids.length} interns taken out of their programme.`);
    setSelected(new Set());
    setBulkProgramme("");
    await load();
  }
  const selectedVisible = list.filter((p) => selected.has(p.id));
  const allVisibleSelected = list.length > 0 && selectedVisible.length === list.length;
  const name = (p: Intern) => `${p.first_name} ${p.surname}`.trim() || p.email;

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="space-y-3">
      <div className="card flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1">
          <label className="label" htmlFor="iq">Search</label>
          <input id="iq" className="input" placeholder="Name, MAN number, email, location, department or mentor" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="is">Status</label>
          <select id="is" className="input" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
            <option value="all">All</option>
            <option value="pending">Waiting for approval ({pendingCount})</option>
            <option value="active">Active</option>
            <option value="deactivated">Deactivated</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ir">Region</label>
          <select id="ir" className="input" value={region} onChange={(e) => setRegion(e.target.value)}>
            <option value="all">All regions ({all.length})</option>
            {regions.map((r) => <option key={r.id} value={r.id}>{r.name} ({regionCount(r.id)})</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ip">Programme</label>
          <select id="ip" className="input" value={programme} onChange={(e) => setProgramme(e.target.value)}>
            <option value="all">All programmes</option>
            <option value="none">No programme ({noProgramme})</option>
            {activeProgrammes.map((p) => <option key={p.id} value={p.id}>{p.name} ({all.filter((i) => i.programme_id === p.id).length})</option>)}
          </select>
        </div>
        <button className="btn-secondary" onClick={() => setShowProgrammes((v) => !v)}>{showProgrammes ? "Close programmes" : "Programmes"}</button>
        {isSuper && (
          <button className="btn-secondary" onClick={() => setShowImport((v) => !v)} title={`${roster.count} interns on the roster`}>
            {showImport ? "Close import" : "Import roster"}
          </button>
        )}
      </div>

      {isSuper && showImport && (
        <RosterImport
          regions={regions}
          onDone={async (text) => {
            setShowImport(false);
            setError("");
            setNotice(text);
            await load();
          }}
        />
      )}

      {showProgrammes && (
        <ProgrammesPanel
          programmes={programmes}
          interns={all}
          regionName={regionName}
          isSuper={isSuper}
          onChanged={async (text) => {
            setError("");
            setNotice(text);
            await load();
          }}
        />
      )}

      {pendingCount > 0 && status !== "pending" && (
        <button className="alert-info w-full text-left" onClick={() => setStatus("pending")}>
          {pendingCount} new {pendingCount === 1 ? "intern is" : "interns are"} waiting for approval. Show them.
        </button>
      )}
      {error && <p className="alert-error">{error}</p>}
      {notice && <p className="alert-success">{notice}</p>}
      {failures.length > 0 && (
        <div className="alert-error">
          <ul className="list-disc pl-5">{failures.map((f) => <li key={f}>{f}</li>)}</ul>
          <button className="mt-1 text-xs hover:underline" onClick={() => setFailures([])}>Dismiss</button>
        </div>
      )}
      {isSuper && selectedVisible.length > 0 && (
        <div className="card flex flex-wrap items-center gap-2 py-2 text-sm">
          <span>Set programme for {selectedVisible.length} ticked {selectedVisible.length === 1 ? "intern" : "interns"}:</span>
          <select className="input w-auto" aria-label="Programme for ticked interns" value={bulkProgramme} onChange={(e) => setBulkProgramme(e.target.value)}>
            <option value="">Choose a programme</option>
            {activeProgrammes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            <option value="none">No programme</option>
          </select>
          <button className="btn-secondary" disabled={!bulkProgramme} onClick={() => setProgrammeFor(selectedVisible.map((p) => p.id))}>Set programme</button>
          {activeProgrammes.length === 0 && <span className="text-slate-500">Create a programme first (Programmes button).</span>}
        </div>
      )}
      {isSuper && selectedVisible.length > 0 && (
        <StudentBulkBar
          interns
          classes={[]}
          selected={selectedVisible.map((p) => ({ id: p.id, status: p.status, classId: null, noClassNeeded: true, name: name(p) }))}
          onClear={() => setSelected(new Set())}
          onDone={async (text, failed) => {
            setError("");
            setNotice(text);
            setFailures(failed);
            setSelected(new Set());
            await load();
          }}
        />
      )}

      <div className="card overflow-x-auto p-0">
        <table className="table">
          <thead>
            <tr>
              {isSuper && (
                <th className="w-8">
                  <input
                    type="checkbox"
                    aria-label="Select all listed interns"
                    checked={allVisibleSelected}
                    onChange={() => setSelected(allVisibleSelected ? new Set() : new Set(list.map((p) => p.id)))}
                  />
                </th>
              )}
              <th>Name</th><th>MAN no.</th><th>Region</th><th>Programme</th><th>Location</th><th>Department</th><th>Manager or mentor</th><th>Status</th><th></th>
            </tr>
          </thead>
          <tbody>
            {list.map((p) => (
              <Fragment key={p.id}>
                <tr className={selected.has(p.id) ? "bg-brand-50" : ""}>
                  {isSuper && (
                    <td>
                      <input type="checkbox" aria-label={`Select ${name(p)}`} checked={selected.has(p.id)} onChange={() => toggle(p.id)} />
                    </td>
                  )}
                  <td>
                    <div className="font-medium">{p.first_name} {p.surname}</div>
                    <div className="text-xs text-slate-500">{p.email}</div>
                  </td>
                  <td className="tabular-nums">{p.employee_number}</td>
                  <td>{regionName(p.region_id)}</td>
                  <td>{programmeName(p.programme_id) || <span className="text-slate-400">None</span>}</td>
                  <td>{p.work_location}</td>
                  <td>{p.department}</td>
                  <td>{p.mentor_name}</td>
                  <td>
                    <span className={`pill ${STATUS_CLASS[p.status]}`}>{STATUS_LABEL[p.status]}</span>
                    {p.status === "pending" && roster.count > 0 && !roster.emails.has(p.email) && (
                      <div className="mt-1 text-xs text-amber-700" title="Their email is not on the imported roster">Not on roster</div>
                    )}
                  </td>
                  <td className="whitespace-nowrap text-right text-sm">
                    {isSuper && p.status === "pending" && (
                      <button
                        className="btn-primary min-h-0 px-3 py-1.5"
                        onClick={() => run(() => supabase.rpc("set_account_status", { p_user_id: p.id, p_status: "active", p_reason: "Approved" }), `${p.first_name} approved.`)}
                      >
                        Approve
                      </button>
                    )}
                    <button className="ml-3 text-brand-600 hover:underline" onClick={() => setExpanded(expanded?.id === p.id && expanded.panel === "history" ? null : { id: p.id, panel: "history" })}>History</button>
                    {isSuper && (
                      <button className="ml-3 text-brand-600 hover:underline" onClick={() => setExpanded(expanded?.id === p.id && expanded.panel === "edit" ? null : { id: p.id, panel: "edit" })}>Edit</button>
                    )}
                  </td>
                </tr>
                {expanded?.id === p.id && (
                  <tr>
                    <td colSpan={10} className="bg-slate-50">
                      {expanded.panel === "history" ? (
                        <InternHistory intern={p} />
                      ) : (
                        <EditIntern
                          intern={p}
                          regions={regions}
                          onSaved={async (text) => {
                            setExpanded(null);
                            setNotice(text);
                            await load();
                          }}
                          onStatus={(s, reason) =>
                            run(() => supabase.rpc("set_account_status", { p_user_id: p.id, p_status: s, p_reason: reason }), `${p.first_name} is now ${s}.`)
                          }
                        />
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
            {interns && list.length === 0 && (
              <tr><td colSpan={10} className="text-slate-600">{all.length === 0 ? "No interns have signed up yet." : "Nobody matches."}</td></tr>
            )}
            {!interns && !error && (
              <tr><td colSpan={10} className="text-slate-600">Loading...</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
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
  onSaved: (msg: string) => void;
  onStatus: (status: "active" | "deactivated", reason: string) => void;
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
    <form onSubmit={save} className="space-y-3 p-2">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <input className="input" value={f.first} onChange={field("first")} aria-label="Name" />
        <input className="input" value={f.surname} onChange={field("surname")} aria-label="Surname" />
        <input className="input" value={f.emp} onChange={field("emp")} aria-label="MAN number" />
        <select className="input" value={f.region} onChange={field("region")} aria-label="Region">
          {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
        <input className="input" value={f.location} onChange={field("location")} aria-label="Location" placeholder="Location" />
        <input className="input" value={f.department} onChange={field("department")} aria-label="Department" placeholder="Department" />
        <input className="input sm:col-span-3" value={f.mentor} onChange={field("mentor")} aria-label="Manager or mentor's name" placeholder="Manager or mentor's name" />
      </div>
      <input className="input" placeholder="Reason for the change (required)" value={f.reason} onChange={field("reason")} />
      {error && <p className="alert-error">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" disabled={busy}>{busy ? "Saving..." : "Save details"}</button>
        {intern.status !== "deactivated" ? (
          <button type="button" className="btn-danger" onClick={() => onStatus("deactivated", f.reason.trim() || "Deactivated by admin")}>Deactivate account</button>
        ) : (
          <button type="button" className="btn-secondary" onClick={() => onStatus("active", f.reason.trim() || "Reactivated by admin")}>Reactivate account</button>
        )}
        <ResetPassword userId={intern.id} name={intern.first_name || intern.email} />
        <DeleteStudent userId={intern.id} name={`${intern.first_name} ${intern.surname}`.trim() || intern.email} onDeleted={onSaved} label="Delete intern" />
      </div>
      <p className="text-xs text-slate-500">Deactivated interns cannot sign in, but their past days stay on record. Joined {formatDateTime(intern.created_at)}.</p>
    </form>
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
  if (!signed) return <p className="p-2 text-sm text-slate-600">Loading...</p>;
  const joined = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" }).format(new Date(intern.created_at));
  const days = recentDays(today, joined, signed, 30);
  if (days.length === 0) return <p className="p-2 text-sm text-slate-600">No days recorded yet.</p>;
  const present = days.filter((d) => d.status === "present").length;
  return (
    <div className="p-2">
      <p className="mb-2 text-sm text-slate-600">Present {present} of the last {days.length} days.</p>
      <table className="table">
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
  );
}
