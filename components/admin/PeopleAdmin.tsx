"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { ResetPassword } from "@/components/admin/ResetPassword";
import { DeleteStudent } from "@/components/admin/DeleteStudent";
import { StudentBulkBar } from "@/components/admin/StudentBulkBar";
import { StatusPill } from "@/components/StatusPill";
import { buildStudentListXlsx, downloadBytes } from "@/lib/exports";
import { formatDate, formatDateTime, formatTime, isValidCellphone, normaliseCellphone, todayLocal } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import type { AppRole, ClassRow, Profile } from "@/lib/types";

interface Person extends Profile {
  roles: AppRole[];
  classId: string | null;
  facilitatorClasses: string[];
}

const ROLE_LABEL: Record<AppRole, string> = {
  super_admin: "Super admin",
  manager: "Manager",
  facilitator: "Facilitator",
  student: "Student",
};

export function PeopleAdmin({
  mode,
  classes,
  isSuper,
  selfId,
}: {
  mode: "students" | "staff";
  classes: ClassRow[];
  isSuper: boolean;
  selfId: string;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [people, setPeople] = useState<Person[]>([]);
  const [filter, setFilter] = useState<"pending" | "active" | "deactivated" | "all">("all");
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<{ id: string; panel: "edit" | "history" } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [addEmail, setAddEmail] = useState("");
  const [addRole, setAddRole] = useState<AppRole>("facilitator");
  const [confirmDeactivate, setConfirmDeactivate] = useState<string | null>(null);
  const [classFilter, setClassFilter] = useState<string>("all");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [failures, setFailures] = useState<string[]>([]);

  const load = useCallback(async () => {
    const [profiles, roles, memberships, access] = await Promise.all([
      supabase.from("profiles").select("*").order("surname"),
      supabase.from("user_roles").select("user_id, role"),
      supabase.from("class_memberships").select("student_id, class_id").is("valid_to", null),
      supabase.from("facilitator_class_access").select("facilitator_id, class_id"),
    ]);
    const err = profiles.error || roles.error || memberships.error || access.error;
    if (err) return setError(err.message);
    const list: Person[] = (profiles.data as Profile[]).map((p) => ({
      ...p,
      roles: (roles.data ?? []).filter((r) => r.user_id === p.id).map((r) => r.role as AppRole),
      classId: (memberships.data ?? []).find((m) => m.student_id === p.id)?.class_id ?? null,
      facilitatorClasses: (access.data ?? []).filter((a) => a.facilitator_id === p.id).map((a) => a.class_id),
    }));
    setPeople(list);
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

  const isStaffPerson = (p: Person) => p.roles.some((r) => r !== "student");
  // interns have their own tab
  const isStudent = (p: Person) => p.roles.includes("student") && !isStaffPerson(p) && p.participant_type !== "intern";
  const term = search.trim().toLowerCase();
  const list = people
    .filter((p) => (mode === "students" ? isStudent(p) : isStaffPerson(p)))
    .filter((p) => mode === "staff" || filter === "all" || p.status === filter)
    .filter((p) => mode === "staff" || classFilter === "all" || (classFilter === "none" ? !p.classId : p.classId === classFilter))
    .filter((p) => !term || `${p.first_name} ${p.surname} ${p.employee_number ?? ""} ${p.email}`.toLowerCase().includes(term));
  const students = people.filter(isStudent);
  const pendingCount = students.filter((p) => p.status === "pending").length;
  const classCount = (id: string | null) => students.filter((p) => p.classId === id).length;
  const selectedVisible = list.filter((p) => selected.has(p.id));
  const allVisibleSelected = list.length > 0 && selectedVisible.length === list.length;
  const className = (id: string | null) => classes.find((c) => c.id === id)?.name ?? "";

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function exportList() {
    const bytes = await buildStudentListXlsx(
      list.map((p) => ({
        firstName: p.first_name,
        surname: p.surname,
        employeeNumber: p.employee_number,
        email: p.email,
        cellphone: p.cellphone,
        className: className(p.classId),
        status: p.status === "pending" ? "Waiting" : p.status === "active" ? "Active" : "Deactivated",
        joined: p.created_at.slice(0, 10),
      })),
    );
    const cls = classFilter === "all" ? "all" : classFilter === "none" ? "no-class" : classes.find((c) => c.id === classFilter)?.code ?? "class";
    downloadBytes(bytes, `students-${cls}-${todayLocal()}.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  }

  async function addStaff(e: React.FormEvent) {
    e.preventDefault();
    const p = people.find((x) => x.email.toLowerCase() === addEmail.trim().toLowerCase());
    if (!p) return setError("No account with that email. Ask them to create an account first, then add them here.");
    await run(
      () => supabase.rpc("set_role", { p_user_id: p.id, p_role: addRole, p_granted: true, p_reason: `Added as ${ROLE_LABEL[addRole]}` }),
      addRole === "facilitator"
        ? `${p.email} is now a facilitator. Give them a class below.`
        : `${p.email} is now a ${ROLE_LABEL[addRole].toLowerCase()}. They set up two-step sign-in the next time they log in.`,
    );
    setAddEmail("");
  }

  return (
    <div className="space-y-3">
      <div className="card flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1">
          <label className="label" htmlFor="q">Search</label>
          <input id="q" className="input" placeholder="Name, surname, employee number or email" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        {mode === "students" && (
          <div>
            <label className="label" htmlFor="f">Status</label>
            <select id="f" className="input" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
              <option value="all">All</option>
              <option value="pending">Waiting for approval ({pendingCount})</option>
              <option value="active">Active</option>
              <option value="deactivated">Deactivated</option>
            </select>
          </div>
        )}
        {mode === "students" && (
          <div>
            <label className="label" htmlFor="cf">Class</label>
            <select id="cf" className="input" value={classFilter} onChange={(e) => setClassFilter(e.target.value)}>
              <option value="all">All classes ({students.length})</option>
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name} ({classCount(c.id)})</option>)}
              <option value="none">No class yet ({classCount(null)})</option>
            </select>
          </div>
        )}
        {mode === "students" && (
          <button className="btn-secondary" disabled={list.length === 0} onClick={exportList} title="Download the students listed below as an Excel file">
            Excel ({list.length})
          </button>
        )}
        {mode === "staff" && isSuper && (
          <form onSubmit={addStaff} className="flex min-w-72 flex-1 items-end gap-2">
            <div className="flex-1">
              <label className="label" htmlFor="add">Add staff or admin by account email</label>
              <input id="add" type="email" className="input" value={addEmail} onChange={(e) => setAddEmail(e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="add-role">As</label>
              <select id="add-role" className="input" value={addRole} onChange={(e) => setAddRole(e.target.value as AppRole)}>
                <option value="facilitator">Facilitator</option>
                <option value="manager">Manager (read only)</option>
                <option value="super_admin">Super admin</option>
              </select>
            </div>
            <button className="btn-primary">Add</button>
          </form>
        )}
      </div>

      {mode === "students" && pendingCount > 0 && filter !== "pending" && (
        <button className="alert-info w-full text-left" onClick={() => setFilter("pending")}>
          {pendingCount} new {pendingCount === 1 ? "student is" : "students are"} waiting for approval. Show them.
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
      {mode === "students" && isSuper && selectedVisible.length > 0 && (
        <StudentBulkBar
          selected={selectedVisible.map((p) => ({ id: p.id, status: p.status, classId: p.classId, name: `${p.first_name} ${p.surname}`.trim() || p.email }))}
          classes={classes}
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
            {mode === "students" ? (
              <tr>
                {isSuper && (
                  <th className="w-8">
                    <input
                      type="checkbox"
                      aria-label="Select all listed students"
                      checked={allVisibleSelected}
                      onChange={() => setSelected(allVisibleSelected ? new Set() : new Set(list.map((p) => p.id)))}
                    />
                  </th>
                )}
                <th>Name</th><th>Employee no.</th><th>Cellphone</th><th>Status</th><th>Class</th><th></th>
              </tr>
            ) : (
              <tr><th>Name</th><th>Email</th><th>Roles</th><th>Runs classes</th><th>Account</th></tr>
            )}
          </thead>
          <tbody>
            {list.map((p) =>
              mode === "students" ? (
                <Fragment key={p.id}>
                  <tr className={selected.has(p.id) ? "bg-brand-50" : ""}>
                    {isSuper && (
                      <td>
                        <input type="checkbox" aria-label={`Select ${p.first_name} ${p.surname}`} checked={selected.has(p.id)} onChange={() => toggle(p.id)} />
                      </td>
                    )}
                    <td>
                      <div className="font-medium">{p.first_name} {p.surname}</div>
                      <div className="text-xs text-slate-500">{p.email}</div>
                    </td>
                    <td className="tabular-nums">{p.employee_number}</td>
                    <td className="tabular-nums">{p.cellphone}</td>
                    <td>
                      <span className={`pill ${p.status === "active" ? "bg-emerald-100 text-emerald-800" : p.status === "pending" ? "bg-amber-100 text-amber-800" : "bg-slate-200 text-slate-700"}`}>
                        {p.status === "pending" ? "Waiting" : p.status === "active" ? "Active" : "Deactivated"}
                      </span>
                    </td>
                    <td>
                      {isSuper ? (
                        <select
                          className="input py-1.5 text-sm"
                          value={p.classId ?? ""}
                          onChange={(e) =>
                            e.target.value &&
                            run(() => supabase.rpc("assign_class", { p_student_id: p.id, p_class_id: e.target.value }), `${p.first_name} moved to ${classes.find((c) => c.id === e.target.value)?.name}.`)
                          }
                        >
                          <option value="" disabled>Choose class</option>
                          {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                      ) : (
                        classes.find((c) => c.id === p.classId)?.name ?? "—"
                      )}
                    </td>
                    <td className="whitespace-nowrap text-right text-sm">
                      {isSuper && p.status === "pending" && (
                        <button
                          className="btn-primary min-h-0 px-3 py-1.5"
                          disabled={!p.classId}
                          title={p.classId ? "" : "Choose a class first"}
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
                      <td colSpan={7} className="bg-slate-50">
                        {expanded.panel === "history" ? (
                          <StudentHistory studentId={p.id} classes={classes} />
                        ) : (
                          <EditStudent
                            person={p}
                            onSaved={async (text) => {
                              setExpanded(null);
                              setNotice(text);
                              await load();
                            }}
                            onStatus={(status, reason) =>
                              run(() => supabase.rpc("set_account_status", { p_user_id: p.id, p_status: status, p_reason: reason }), `${p.first_name} is now ${status}.`)
                            }
                          />
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ) : (
                <tr key={p.id}>
                  <td className="font-medium">{p.first_name} {p.surname}</td>
                  <td>{p.email}</td>
                  <td>
                    <div className="flex flex-wrap gap-3">
                      {(Object.keys(ROLE_LABEL) as AppRole[]).map((r) => (
                        <label key={r} className="flex items-center gap-1 text-sm">
                          <input
                            type="checkbox"
                            checked={p.roles.includes(r)}
                            disabled={!isSuper || (p.id === selfId && r === "super_admin")}
                            onChange={(e) =>
                              run(() => supabase.rpc("set_role", { p_user_id: p.id, p_role: r, p_granted: e.target.checked }), `${ROLE_LABEL[r]} ${e.target.checked ? "given to" : "removed from"} ${p.first_name || p.email}.`)
                            }
                          />
                          {ROLE_LABEL[r]}
                        </label>
                      ))}
                    </div>
                  </td>
                  <td>
                    {p.roles.includes("facilitator") ? (
                      <div className="flex flex-wrap gap-3">
                        {classes.map((c) => (
                          <label key={c.id} className="flex items-center gap-1 text-sm">
                            <input
                              type="checkbox"
                              checked={p.facilitatorClasses.includes(c.id)}
                              disabled={!isSuper}
                              onChange={(e) =>
                                run(() => supabase.rpc("set_facilitator_class", { p_facilitator_id: p.id, p_class_id: c.id, p_granted: e.target.checked }), `Class access updated for ${p.first_name || p.email}.`)
                              }
                            />
                            {c.name}
                          </label>
                        ))}
                      </div>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap text-sm">
                    <span className={`pill ${p.status === "active" ? "bg-emerald-100 text-emerald-800" : p.status === "pending" ? "bg-amber-100 text-amber-800" : "bg-slate-200 text-slate-700"}`}>
                      {p.status === "pending" ? "Waiting" : p.status === "active" ? "Active" : "Deactivated"}
                    </span>
                    {isSuper && p.id !== selfId && (
                      p.status === "active" ? (
                        confirmDeactivate === p.id ? (
                          <span className="ml-3">
                            <button
                              className="text-red-700 hover:underline"
                              onClick={async () => {
                                setConfirmDeactivate(null);
                                await run(() => supabase.rpc("set_account_status", { p_user_id: p.id, p_status: "deactivated", p_reason: "Staff access removed" }), `${p.first_name || p.email} is deactivated and can no longer use staff pages.`);
                              }}
                            >
                              Yes, deactivate
                            </button>
                            <button className="ml-2 text-slate-500 hover:underline" onClick={() => setConfirmDeactivate(null)}>Cancel</button>
                          </span>
                        ) : (
                          <button className="ml-3 text-brand-600 hover:underline" onClick={() => setConfirmDeactivate(p.id)}>Deactivate</button>
                        )
                      ) : (
                        <button
                          className="ml-3 text-brand-600 hover:underline"
                          onClick={() => run(() => supabase.rpc("set_account_status", { p_user_id: p.id, p_status: "active", p_reason: "Staff access restored" }), `${p.first_name || p.email} is active again.`)}
                        >
                          Activate
                        </button>
                      )
                    )}
                    {isSuper && p.id !== selfId && !p.roles.includes("super_admin") && (
                      <div className="mt-2">
                        <ResetPassword userId={p.id} name={p.first_name || p.email} />
                      </div>
                    )}
                  </td>
                </tr>
              ),
            )}
            {list.length === 0 && (
              <tr><td colSpan={7} className="text-slate-600">Nobody matches.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function EditStudent({
  person,
  onSaved,
  onStatus,
}: {
  person: Person;
  onSaved: (msg: string) => void;
  onStatus: (status: "active" | "deactivated", reason: string) => void;
}) {
  const [f, setF] = useState({
    first: person.first_name,
    surname: person.surname,
    emp: person.employee_number ?? "",
    cell: person.cellphone ?? "",
    reason: "",
  });
  const [error, setError] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const cell = normaliseCellphone(f.cell);
    if (f.cell && !isValidCellphone(cell)) return setError("Cellphone number is not valid.");
    if (f.reason.trim().length < 5) return setError("Give a reason (at least 5 characters).");
    const { error } = await createClient().rpc("update_student_details", {
      p_user_id: person.id,
      p_first_name: f.first,
      p_surname: f.surname,
      p_employee_number: f.emp,
      p_cellphone: cell,
      p_reason: f.reason,
    });
    if (error) return setError(error.message.includes("duplicate") ? "That employee number belongs to someone else." : error.message);
    onSaved(`Details saved for ${f.first}. Past registers keep the details they were signed with.`);
  }

  return (
    <form onSubmit={save} className="space-y-3 p-2">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
        <input className="input" value={f.first} onChange={(e) => setF({ ...f, first: e.target.value })} aria-label="Name" />
        <input className="input" value={f.surname} onChange={(e) => setF({ ...f, surname: e.target.value })} aria-label="Surname" />
        <input className="input" value={f.emp} onChange={(e) => setF({ ...f, emp: e.target.value })} aria-label="Employee number" />
        <input className="input" value={f.cell} onChange={(e) => setF({ ...f, cell: e.target.value })} aria-label="Cellphone" />
      </div>
      <input className="input" placeholder="Reason for the change (required)" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
      {error && <p className="alert-error">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary">Save details</button>
        {person.status !== "deactivated" ? (
          <button type="button" className="btn-danger" onClick={() => onStatus("deactivated", f.reason.trim() || "Deactivated by admin")}>Deactivate account</button>
        ) : (
          <button type="button" className="btn-secondary" onClick={() => onStatus("active", f.reason.trim() || "Reactivated by admin")}>Reactivate account</button>
        )}
        <ResetPassword userId={person.id} name={person.first_name || person.email} />
        <DeleteStudent userId={person.id} name={`${person.first_name} ${person.surname}`.trim() || person.email} onDeleted={onSaved} />
      </div>
      <p className="text-xs text-slate-500">Deactivated students cannot sign, but all their past attendance stays on record. Joined {formatDateTime(person.created_at)}.</p>
    </form>
  );
}

function StudentHistory({ studentId, classes }: { studentId: string; classes: ClassRow[] }) {
  const [rows, setRows] = useState<{ id: string; status: string; signed_at: string | null; is_late: boolean | null; class_id: string; attendance_sessions: { session_date: string; label: string | null } }[] | null>(null);
  useEffect(() => {
    createClient()
      .from("attendance_entries")
      .select("id, status, signed_at, is_late, class_id, attendance_sessions(session_date, label)")
      .eq("student_id", studentId)
      .order("created_at", { ascending: false })
      .limit(100)
      .then(({ data }) => setRows((data ?? []) as unknown as NonNullable<typeof rows>));
  }, [studentId]);
  if (!rows) return <p className="p-2 text-sm text-slate-600">Loading...</p>;
  if (rows.length === 0) return <p className="p-2 text-sm text-slate-600">No attendance recorded yet.</p>;
  const signed = rows.filter((r) => r.status === "signed").length;
  return (
    <div className="p-2">
      <p className="mb-2 text-sm text-slate-600">Signed {signed} of {rows.length} registers.</p>
      <table className="table">
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{formatDate(r.attendance_sessions?.session_date)}{r.attendance_sessions?.label ? ` · ${r.attendance_sessions.label}` : ""}</td>
              <td>{classes.find((c) => c.id === r.class_id)?.name}</td>
              <td><StatusPill status={r.status} late={r.is_late} /></td>
              <td className="tabular-nums">{formatTime(r.signed_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
