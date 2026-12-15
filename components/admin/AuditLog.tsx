"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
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
  accept_privacy_policy: "Accepted privacy policy",
  admin_mark_intern_present: "Marked intern present",
  admin_unmark_intern_present: "Undid intern present",
  delete_entry: "Deleted attendance record",
  delete_session: "Deleted register",
  delete_student: "Deleted account",
  delete_programme_records: "Deleted programme",
  download_backup: "Downloaded daily backup",
  import_intern_roster: "Imported intern roster",
  reset_code_attempts: "Unlocked classroom code",
  restore_entry: "Restored attendance record",
  restore_session: "Restored register",
  save_programme: "Saved programme",
  set_intern_programme: "Changed interns' programme",
  set_temporary_password: "Reset password",
  update_intern_details: "Edited intern details",
};

// newest first, a page at a time; paging by id so actions saved in the same
// moment (bulk changes) are never skipped
export const AUDIT_PAGE_SIZE = 100;

export function AuditLog() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [hasMore, setHasMore] = useState(false);

  const loadPage = useCallback(async (before: number | null, known: Record<string, string>) => {
    const supabase = createClient();
    setLoading(true);
    let q = supabase.from("audit_logs").select("*").order("id", { ascending: false }).limit(AUDIT_PAGE_SIZE);
    if (before !== null) q = q.lt("id", before);
    const { data, error } = await q;
    if (error) {
      setLoading(false);
      return setError(error.message);
    }
    const page = (data ?? []) as AuditRow[];
    setRows((prev) => (before === null ? page : [...prev, ...page]));
    setHasMore(page.length === AUDIT_PAGE_SIZE);
    // only look up people we haven't named yet
    const ids = [
      ...new Set(page.flatMap((r) => [r.actor_id, r.target_table === "profiles" || r.target_table === "user_roles" ? r.target_id : null])),
    ].filter((id): id is string => !!id && !(id in known));
    if (ids.length) {
      const { data: people } = await supabase.from("profiles").select("id, first_name, surname, email").in("id", ids);
      setNames((prev) => ({ ...prev, ...Object.fromEntries((people ?? []).map((p) => [p.id, `${p.first_name} ${p.surname}`.trim() || p.email])) }));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadPage(null, {});
  }, [loadPage]);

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
          {rows.length === 0 && !loading && (
            <tr><td colSpan={5} className="text-slate-600">No actions recorded yet.</td></tr>
          )}
        </tbody>
      </table>
      <div className="flex items-center justify-between gap-2 border-t border-slate-100 p-3 text-sm text-slate-600">
        <span>{loading && rows.length === 0 ? "Loading..." : hasMore
            ? `Showing the latest ${rows.length} actions`
            : `All ${rows.length} ${rows.length === 1 ? "action" : "actions"} shown`}</span>
        {hasMore && (
          <button className="btn-secondary" disabled={loading} onClick={() => loadPage(rows[rows.length - 1]?.id ?? null, names)}>
            {loading ? "Loading..." : "Load more"}
          </button>
        )}
      </div>
    </div>
  );
}
