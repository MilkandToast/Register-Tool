"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { formatDate, formatDateTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import type { ClassRow } from "@/lib/types";

interface DeletedItem {
  kind: "register" | "record";
  id: string;
  session_id: string;
  class_id: string;
  session_date: string;
  label: string | null;
  student_name: string | null;
  employee_number: string | null;
  status: string | null;
  records: number | null;
  deleted_at: string;
  deleted_by_name: string | null;
  delete_reason: string | null;
}

// Super admin only: registers and records that were deleted, with Restore.
export function DeletedItems({ classes, onRestored }: { classes: ClassRow[]; onRestored: () => void }) {
  const supabase = useMemo(() => createClient(), []);
  const [items, setItems] = useState<DeletedItem[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_list_deleted");
    if (error) return setError(error.message);
    setItems((data ?? []) as DeletedItem[]);
  }, [supabase]);

  useEffect(() => {
    load();
  }, [load]);

  async function restore(item: DeletedItem) {
    setError("");
    setNotice("");
    const { error } = item.kind === "register"
      ? await supabase.rpc("admin_restore_session", { p_session_id: item.id })
      : await supabase.rpc("admin_restore_entry", { p_entry_id: item.id });
    if (error) return setError(error.message);
    setNotice(item.kind === "register" ? "Register restored." : `Record for ${item.student_name} restored.`);
    await load();
    onRestored();
  }

  const className = (id: string) => classes.find((c) => c.id === id)?.name ?? "";

  return (
    <div className="card space-y-3">
      <div>
        <h2 className="font-semibold">Deleted items</h2>
        <p className="text-sm text-slate-600">
          Deleted registers and records are hidden from every page and export. Restore one to bring it back exactly as it was.
        </p>
      </div>
      {error && <p className="alert-error">{error}</p>}
      {notice && <p className="alert-success">{notice}</p>}
      {!items ? (
        <p className="text-sm text-slate-600">Loading...</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-slate-600">Nothing has been deleted.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr><th>What</th><th>Register</th><th>Deleted</th><th>Reason</th><th></th></tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={`${i.kind}-${i.id}`}>
                  <td>
                    {i.kind === "register" ? (
                      <span className="font-medium">Whole register ({i.records ?? 0} records)</span>
                    ) : (
                      <span><span className="font-medium">{i.student_name}</span> <span className="text-xs text-slate-500">{i.employee_number} · {i.status}</span></span>
                    )}
                  </td>
                  <td className="text-sm">{className(i.class_id)} · {formatDate(i.session_date)}{i.label ? ` · ${i.label}` : ""}</td>
                  <td className="text-sm">{formatDateTime(i.deleted_at)}<div className="text-xs text-slate-500">{i.deleted_by_name}</div></td>
                  <td className="text-sm">{i.delete_reason}</td>
                  <td className="text-right">
                    <button className="text-sm text-brand-600 hover:underline" onClick={() => restore(i)}>Restore</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
