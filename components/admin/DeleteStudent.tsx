"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

// Permanently deletes a student's account and attendance records. The admin
// must type DELETE to confirm, because this can't be undone.
export function DeleteStudent({
  userId,
  name,
  onDeleted,
  label = "Delete student",
}: {
  userId: string;
  name: string;
  onDeleted: (msg: string) => void;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function remove() {
    setBusy(true);
    setError("");
    const supabase = createClient();
    const { data, error } = await supabase.rpc("admin_delete_student", {
      p_user_id: userId,
      p_reason: "Deleted by super admin",
    });
    if (error) {
      setBusy(false);
      return setError(error.message);
    }
    const paths = (data as string[] | null) ?? [];
    // signature images; the account is already gone if this fails
    if (paths.length) await supabase.storage.from("signatures").remove(paths);
    onDeleted(`${name} was deleted, with all of their attendance records.`);
  }

  if (!open) {
    return (
      <button type="button" className="btn-danger" onClick={() => setOpen(true)}>{label}</button>
    );
  }
  return (
    <div className="w-full space-y-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm">
      <p>
        This permanently deletes {name}&apos;s account and <strong>all of their attendance records and signatures</strong>.
        Past registers will no longer show them. It can&apos;t be undone. To keep their records, deactivate the account instead.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          className="input max-w-40"
          placeholder="Type DELETE"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          aria-label="Type DELETE to confirm"
        />
        <button type="button" className="btn-danger" disabled={typed !== "DELETE" || busy} onClick={remove}>
          {busy ? "Deleting..." : "Delete permanently"}
        </button>
        <button type="button" className="text-slate-500 hover:underline" onClick={() => { setOpen(false); setTyped(""); }}>Cancel</button>
      </div>
      {error && <p className="alert-error">{error}</p>}
    </div>
  );
}
