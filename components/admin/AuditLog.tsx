"use client";

import { Fragment, useEffect, useState } from "react";
import { formatDateTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";

interface AuditRow {
  id: number;
  actor_id: string | null;
  action: string;
  target_table: string | null;
  target_id: string | null;
  before: unknown;
  after: unknown;
  reason: string | null;
  created_at: string;
}

const LABELS: Record<string, string> = {
  open_session: "Opened register",
  close_session: "Closed register",
  correct_entry: "Corrected attendance",
  set_account_status: "Changed account status",
  update_student_details: "Edited student details",
  assign_class: "Changed class",
  grant_role: "Granted role",
  revoke_role: "Removed role",
  grant_class_access: "Gave class access",
  revoke_class_access: "Removed class access",
  update_settings: "Changed settings",
  bootstrap_super_admin: "Created first super admin",
};

export function AuditLog() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<number | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const supabase = createClient();
    (async () => {
      const { data, error } = await supabase.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(300);
      if (error) return setError(error.message);
      setRows(data as AuditRow[]);
      const ids = [...new Set((data ?? []).flatMap((r) => [r.actor_id, r.target_table === "profiles" || r.target_table === "user_roles" ? r.target_id : null]).filter(Boolean))] as string[];
      if (ids.length) {
        const { data: people } = await supabase.from("profiles").select("id, first_name, surname, email").in("id", ids);
        setNames(Object.fromEntries((people ?? []).map((p) => [p.id, `${p.first_name} ${p.surname}`.trim() || p.email])));
      }
    })();
  }, []);

  if (error) return <p className="alert-error">{error}</p>;
  return (
    <div className="card overflow-x-auto p-0">
      <table className="table">
        <thead>
          <tr><th>When</th><th>Who</th><th>What</th><th>Reason</th><th></th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <Fragment key={r.id}>
              <tr>
                <td className="whitespace-nowrap tabular-nums">{formatDateTime(r.created_at)}</td>
                <td>{r.actor_id ? names[r.actor_id] ?? "Staff member" : "System"}</td>
                <td>
                  {LABELS[r.action] ?? r.action}
                  {r.target_id && names[r.target_id] ? <span className="text-slate-500"> · {names[r.target_id]}</span> : null}
                </td>
                <td className="text-slate-600">{r.reason}</td>
                <td><button className="text-xs text-brand-600 hover:underline" onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? "Hide" : "Details"}</button></td>
              </tr>
              {open === r.id && (
                <tr>
                  <td colSpan={5}>
                    <pre className="max-h-64 overflow-auto rounded bg-slate-50 p-2 text-xs">{JSON.stringify({ before: r.before, after: r.after }, null, 2)}</pre>
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
          {rows.length === 0 && (
            <tr><td colSpan={5} className="text-slate-600">No actions recorded yet.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
