"use client";

import { useState } from "react";
import { appliesTo, bulkSummary, runBulk, type BulkAction, type BulkTarget } from "@/lib/bulk";
import { createClient } from "@/lib/supabase/client";
import type { ClassRow } from "@/lib/types";

export interface BulkStudent extends BulkTarget {
  name: string;
}

const VERB: Record<BulkAction, string> = {
  approve: "approved",
  assign: "moved",
  deactivate: "deactivated",
  reactivate: "reactivated",
  delete: "deleted",
};

// Actions for the people ticked in Admin > Students or Admin > Interns
// (super admin only). Interns have no class, so the class options are hidden.
export function StudentBulkBar({
  selected,
  classes,
  interns = false,
  onDone,
  onClear,
}: {
  selected: BulkStudent[];
  classes: ClassRow[];
  interns?: boolean;
  onDone: (notice: string, failures: string[]) => Promise<void>;
  onClear: () => void;
}) {
  const [classId, setClassId] = useState("");
  const [confirm, setConfirm] = useState<"deactivate" | "delete" | null>(null);
  const [typed, setTyped] = useState("");
  const [progress, setProgress] = useState<{ action: BulkAction; done: number; total: number } | null>(null);

  const noun = interns ? "intern" : "student";
  const count = (a: BulkAction) => selected.filter((p) => appliesTo(a, p, classId || null)).length;
  const className = classes.find((c) => c.id === classId)?.name ?? "";

  async function run(action: BulkAction) {
    const supabase = createClient();
    const targets = selected.filter((p) => appliesTo(action, p, classId || null));
    const skipped = selected.length - targets.length;
    setConfirm(null);
    setTyped("");
    setProgress({ action, done: 0, total: targets.length });
    const onProgress = (done: number) => setProgress({ action, done, total: targets.length });

    let result;
    if (action === "approve") {
      result = await runBulk(targets, async (p) => {
        if (classId && p.classId !== classId) {
          const r = await supabase.rpc("assign_class", { p_student_id: p.id, p_class_id: classId, p_reason: "Bulk approve" });
          if (r.error) return r;
        }
        return supabase.rpc("set_account_status", { p_user_id: p.id, p_status: "active", p_reason: "Approved (bulk)" });
      }, onProgress);
    } else if (action === "assign") {
      result = await runBulk(targets, (p) => supabase.rpc("assign_class", { p_student_id: p.id, p_class_id: classId, p_reason: "Bulk move" }), onProgress);
    } else if (action === "deactivate" || action === "reactivate") {
      const status = action === "deactivate" ? "deactivated" : "active";
      result = await runBulk(targets, (p) => supabase.rpc("set_account_status", { p_user_id: p.id, p_status: status, p_reason: `${VERB[action]} (bulk)` }), onProgress);
    } else {
      result = await runBulk(targets, async (p) => {
        const r = await supabase.rpc("admin_delete_student", { p_user_id: p.id, p_reason: "Deleted by super admin (bulk)" });
        const paths = (r.data as string[] | null) ?? [];
        // signature images; the account is already gone if this fails
        if (!r.error && paths.length) await supabase.storage.from("signatures").remove(paths);
        return r;
      }, onProgress);
    }

    setProgress(null);
    const verb = action === "assign" ? `moved to ${className}` : action === "approve" && classId ? `put in ${className} and approved` : VERB[action];
    await onDone(
      bulkSummary(verb, result.done.length, result.failed.length, skipped, noun),
      result.failed.map((f) => `${f.item.name}: ${f.message}`),
    );
  }

  if (progress) {
    return (
      <div className="alert-info">
        Working... {progress.done} of {progress.total} done. Keep this page open.
      </div>
    );
  }

  return (
    <div className="sticky top-16 z-20 space-y-3 rounded-xl bg-brand-900 p-3 text-white shadow-lg md:top-4" role="region" aria-label="Actions for ticked people">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{selected.length} selected</span>
        <button className="text-sm text-brand-100 underline-offset-2 hover:underline" onClick={onClear}>Clear</button>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        {!interns && (
          <div>
            <label className="mb-1 block text-xs font-medium text-brand-100" htmlFor="bulk-class">Class</label>
            <select id="bulk-class" className="input text-slate-900" value={classId} onChange={(e) => setClassId(e.target.value)}>
              <option value="">Keep their class</option>
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
        )}
        <button className="btn-primary" disabled={!count("approve")} onClick={() => run("approve")}
          title={interns ? "Approves interns who are waiting." : "Approves students who are waiting. Students without a class need a class chosen first."}>
          Approve ({count("approve")})
        </button>
        {!interns && (
          <button className="btn-secondary" disabled={!count("assign")} onClick={() => run("assign")}
            title={classId ? "" : "Choose a class first"}>
            Move to class ({count("assign")})
          </button>
        )}
        <button className="btn-secondary" disabled={!count("reactivate")} onClick={() => run("reactivate")}>
          Reactivate ({count("reactivate")})
        </button>
        <button className="btn-secondary" disabled={!count("deactivate")} onClick={() => setConfirm("deactivate")}>
          Deactivate or reject ({count("deactivate")})
        </button>
        <button className="btn-danger" onClick={() => setConfirm("delete")}>
          Delete ({selected.length})
        </button>
      </div>

      {confirm === "deactivate" && (
        <div className="space-y-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-slate-900">
          <p>
            Deactivate {count("deactivate")} {count("deactivate") === 1 ? noun : `${noun}s`}? They can&apos;t sign any more, but their past
            attendance stays on record. Use this to reject sign-ups too. You can reactivate them later.
          </p>
          <div className="flex gap-2">
            <button className="btn-danger" onClick={() => run("deactivate")}>Yes, deactivate</button>
            <button className="text-slate-500 hover:underline" onClick={() => setConfirm(null)}>Cancel</button>
          </div>
        </div>
      )}
      {confirm === "delete" && (
        <div className="space-y-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-slate-900">
          <p>
            This permanently deletes {selected.length} {selected.length === 1 ? "account" : "accounts"} and <strong>all of their attendance records and signatures</strong>.
            It can&apos;t be undone. To keep their records, deactivate instead.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input className="input max-w-40" placeholder="Type DELETE" value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Type DELETE to confirm" />
            <button className="btn-danger" disabled={typed !== "DELETE"} onClick={() => run("delete")}>Delete permanently</button>
            <button className="text-slate-500 hover:underline" onClick={() => { setConfirm(null); setTyped(""); }}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
