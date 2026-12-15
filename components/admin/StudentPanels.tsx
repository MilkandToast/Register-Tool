"use client";

import { useEffect, useState } from "react";
import { DeleteStudent } from "@/components/admin/DeleteStudent";
import { ResetPassword } from "@/components/admin/ResetPassword";
import SidePanel from "@/components/admin/SidePanel";
import { STATUS_LABEL } from "@/components/admin/table-kit";
import { LoadingBlock } from "@/components/Loading";
import { StatusPill } from "@/components/StatusPill";
import { formatDate, formatDateTime, formatTime, isValidCellphone, normaliseCellphone } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import type { ClassRow, Profile } from "@/lib/types";

export interface StudentRow extends Profile {
  classId: string | null;
}

// The side panel for one student: Edit or History. This file loads only when
// a panel is opened, so the Students list itself stays light.
export default function StudentPanel({
  person,
  panel,
  classes,
  isSuper,
  onClose,
  onChanged,
}: {
  person: StudentRow;
  panel: "edit" | "history";
  classes: ClassRow[];
  isSuper: boolean;
  onClose: () => void;
  onChanged: (message: string) => Promise<void>;
}) {
  const name = `${person.first_name} ${person.surname}`.trim() || person.email;
  return (
    <SidePanel title={name} description={`${person.email} · ${STATUS_LABEL[person.status]}`} onClose={onClose}>
      {panel === "edit" && isSuper ? (
        <EditStudent person={person} classes={classes} onChanged={onChanged} />
      ) : (
        <StudentHistory studentId={person.id} classes={classes} />
      )}
    </SidePanel>
  );
}

function EditStudent({
  person,
  classes,
  onChanged,
}: {
  person: StudentRow;
  classes: ClassRow[];
  onChanged: (message: string) => Promise<void>;
}) {
  const [f, setF] = useState({
    first: person.first_name,
    surname: person.surname,
    emp: person.employee_number ?? "",
    cell: person.cellphone ?? "",
    classId: person.classId ?? "",
    reason: "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const field = (key: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [key]: e.target.value });
  const detailsChanged =
    f.first !== person.first_name || f.surname !== person.surname || f.emp !== (person.employee_number ?? "") || f.cell !== (person.cellphone ?? "");
  const classChanged = !!f.classId && f.classId !== (person.classId ?? "");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!detailsChanged && !classChanged) return setError("Nothing has changed.");
    const cell = normaliseCellphone(f.cell);
    if (detailsChanged && f.cell && !isValidCellphone(cell)) return setError("Cellphone number is not valid.");
    if (f.reason.trim().length < 5) return setError("Give a reason (at least 5 characters).");
    setBusy(true);
    setError("");
    const supabase = createClient();
    if (detailsChanged) {
      const { error } = await supabase.rpc("update_student_details", {
        p_user_id: person.id,
        p_first_name: f.first,
        p_surname: f.surname,
        p_employee_number: f.emp,
        p_cellphone: cell,
        p_reason: f.reason,
      });
      if (error) {
        setBusy(false);
        return setError(error.message.includes("duplicate") ? "That employee number belongs to someone else." : error.message);
      }
    }
    if (classChanged) {
      const { error } = await supabase.rpc("assign_class", { p_student_id: person.id, p_class_id: f.classId, p_reason: f.reason });
      if (error) {
        setBusy(false);
        return setError(error.message);
      }
    }
    setBusy(false);
    const cls = classes.find((c) => c.id === f.classId)?.name;
    await onChanged(
      classChanged && !detailsChanged
        ? `${f.first} moved to ${cls}.`
        : `Details saved for ${f.first}. Past registers keep the details they were signed with.`,
    );
  }

  async function setStatus(status: "active" | "deactivated") {
    setError("");
    const reason = f.reason.trim() || (status === "active" ? "Reactivated by admin" : "Deactivated by admin");
    const { error } = await createClient().rpc("set_account_status", { p_user_id: person.id, p_status: status, p_reason: reason });
    if (error) return setError(error.message);
    await onChanged(`${person.first_name} is now ${status}.`);
  }

  return (
    <div className="space-y-6">
      <form onSubmit={save} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="ed-first">Name</label>
            <input id="ed-first" className="input" value={f.first} onChange={field("first")} />
          </div>
          <div>
            <label className="label" htmlFor="ed-surname">Surname</label>
            <input id="ed-surname" className="input" value={f.surname} onChange={field("surname")} />
          </div>
          <div>
            <label className="label" htmlFor="ed-emp">Employee no.</label>
            <input id="ed-emp" className="input" value={f.emp} onChange={field("emp")} />
          </div>
          <div>
            <label className="label" htmlFor="ed-cell">Cellphone</label>
            <input id="ed-cell" type="tel" className="input" value={f.cell} onChange={field("cell")} />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="ed-class">Class</label>
          <select id="ed-class" className="input" value={f.classId} onChange={field("classId")}>
            <option value="" disabled>Choose class</option>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ed-reason">Reason for the change</label>
          <input id="ed-reason" className="input" placeholder="Required, saved in the audit log" value={f.reason} onChange={field("reason")} />
        </div>
        {error && <p className="alert-error" role="alert">{error}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? "Saving..." : "Save changes"}</button>
      </form>

      <section className="space-y-3 border-t border-slate-100 pt-4">
        <h3 className="font-semibold">Account</h3>
        <div className="flex flex-wrap gap-2">
          {person.status !== "deactivated" ? (
            <button type="button" className="btn-secondary" onClick={() => setStatus("deactivated")}>Deactivate account</button>
          ) : (
            <button type="button" className="btn-secondary" onClick={() => setStatus("active")}>Reactivate account</button>
          )}
          <ResetPassword userId={person.id} name={person.first_name || person.email} />
        </div>
        <p className="text-xs text-slate-500">
          Deactivated students cannot sign, but their past attendance stays on record. Joined {formatDateTime(person.created_at)}.
        </p>
      </section>

      <section className="space-y-3 border-t border-slate-100 pt-4">
        <h3 className="font-semibold text-red-700">Delete</h3>
        <DeleteStudent userId={person.id} name={`${person.first_name} ${person.surname}`.trim() || person.email} onDeleted={(m) => onChanged(m)} />
      </section>
    </div>
  );
}

interface HistoryRow {
  id: string;
  status: string;
  signed_at: string | null;
  is_late: boolean | null;
  class_id: string;
  attendance_sessions: { session_date: string; label: string | null } | null;
}

function StudentHistory({ studentId, classes }: { studentId: string; classes: ClassRow[] }) {
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  useEffect(() => {
    createClient()
      .from("attendance_entries")
      .select("id, status, signed_at, is_late, class_id, attendance_sessions(session_date, label)")
      .eq("student_id", studentId)
      .order("created_at", { ascending: false })
      .limit(100)
      .then(({ data }) => setRows((data ?? []) as unknown as HistoryRow[]));
  }, [studentId]);
  if (!rows) return <LoadingBlock rows={3} />;
  if (rows.length === 0) return <p className="text-sm text-slate-600">No attendance recorded yet.</p>;
  const signed = rows.filter((r) => r.status === "signed").length;
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">Signed {signed} of the last {rows.length} registers.</p>
      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
        {rows.map((r) => (
          <li key={r.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
            <div className="min-w-0">
              <p className="font-medium">
                {formatDate(r.attendance_sessions?.session_date)}
                {r.attendance_sessions?.label ? ` · ${r.attendance_sessions.label}` : ""}
              </p>
              <p className="text-sm text-slate-500">
                {[classes.find((c) => c.id === r.class_id)?.name, r.signed_at ? formatTime(r.signed_at).slice(0, 5) : ""].filter(Boolean).join(" · ")}
              </p>
            </div>
            <StatusPill status={r.status} late={r.is_late} />
          </li>
        ))}
      </ul>
    </div>
  );
}

