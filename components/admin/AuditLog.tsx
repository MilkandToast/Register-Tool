"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import { FilterChips } from "@/components/admin/table-kit";
import { LoadingBlock } from "@/components/Loading";
import { formatDateTime, todayLocal } from "@/lib/format";
import { addDays } from "@/lib/intern";
import { createClient } from "@/lib/supabase/client";

const RowDialog = dynamic(() => import("@/components/RowDialog"), { ssr: false });

type When = "all" | "today" | "week";
const saDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" }).format(new Date(iso));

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

  const [when, setWhen] = useState<When>("all");
  const [search, setSearch] = useState("");

  if (error) return <p className="alert-error">{error}</p>;

  const today = todayLocal();
  const weekStart = addDays(today, -6);
  const who = (r: AuditRow) => (r.actor_id ? names[r.actor_id] ?? "Staff member" : "System");
  const what = (r: AuditRow) => `${LABELS[r.action] ?? r.action}${r.target_id && names[r.target_id] ? ` · ${names[r.target_id]}` : ""}`;
  const term = search.trim().toLowerCase();
  const shown = rows.filter((r) => {
    const d = saDay(r.created_at);
    if (when === "today" && d !== today) return false;
    if (when === "week" && d < weekStart) return false;
    return !term || `${who(r)} ${what(r)} ${r.reason ?? ""}`.toLowerCase().includes(term);
  });
  const detail = rows.find((r) => r.id === open);

  return (
    <div className="space-y-3">
      <h2 className="text-xl font-semibold">Audit log</h2>
      <div className="card space-y-3">
        <input
          className="input"
          type="search"
          aria-label="Search the audit log"
          placeholder="Search actions, people or reasons"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <FilterChips<When>
          label="When"
          value={when}
          onChange={setWhen}
          options={[
            { key: "all", label: "All loaded" },
            { key: "today", label: "Today" },
            { key: "week", label: "Last 7 days" },
          ]}
        />
      </div>

      <div className="card p-0">
        {loading && rows.length === 0 ? (
          <div className="p-4"><LoadingBlock rows={5} /></div>
        ) : shown.length === 0 ? (
          <p className="p-4 text-sm text-slate-600">{rows.length === 0 ? "No actions recorded yet." : "Nothing matches in the loaded actions."}</p>
        ) : (
          <>
            {/* phones: one card per action */}
            <ul className="divide-y divide-slate-100 md:hidden">
              {shown.map((r) => (
                <li key={r.id}>
                  <button type="button" className="w-full px-4 py-3 text-left hover:bg-slate-50" onClick={() => setOpen(r.id)}>
                    <p className="font-medium">{what(r)}</p>
                    <p className="text-sm text-slate-500">{who(r)} · {formatDateTime(r.created_at)}</p>
                    {r.reason && <p className="mt-0.5 text-sm text-slate-600">{r.reason}</p>}
                  </button>
                </li>
              ))}
            </ul>

            {/* computers: a table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="table">
                <thead className="sticky top-0 z-10 bg-white">
                  <tr><th>When</th><th>Who</th><th>What</th><th>Reason</th><th><span className="sr-only">Details</span></th></tr>
                </thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.id}>
                      <td className="whitespace-nowrap tabular-nums">{formatDateTime(r.created_at)}</td>
                      <td>{who(r)}</td>
                      <td>{what(r)}</td>
                      <td className="text-slate-600">{r.reason}</td>
                      <td className="text-right">
                        <button className="text-sm font-medium text-brand-600 hover:underline" onClick={() => setOpen(r.id)}>Details</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 p-3 text-sm text-slate-600">
          <span>
            {hasMore ? `Showing the latest ${rows.length} actions` : `All ${rows.length} ${rows.length === 1 ? "action" : "actions"} loaded`}
            {shown.length !== rows.length ? ` (${shown.length} match)` : ""}
          </span>
          {hasMore && (
            <button className="btn-secondary" disabled={loading} onClick={() => loadPage(rows[rows.length - 1]?.id ?? null, names)}>
              {loading ? "Loading..." : "Load more"}
            </button>
          )}
        </div>
      </div>

      {detail && (
        <RowDialog title={what(detail)} description={`${who(detail)} · ${formatDateTime(detail.created_at)}`} onClose={() => setOpen(null)}>
          <div className="space-y-3">
            {detail.reason && <p className="text-sm"><span className="font-medium">Reason:</span> {detail.reason}</p>}
            <pre className="max-h-80 overflow-auto rounded-lg bg-slate-50 p-3 text-xs">{JSON.stringify({ before: detail.before, after: detail.after }, null, 2)}</pre>
          </div>
        </RowDialog>
      )}
    </div>
  );
}
