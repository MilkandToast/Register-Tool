"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { EntryStatus } from "@/lib/types";

const LABELS: Record<string, string> = { excused: "Excused", absent: "Absent", signed: "Signed" };

export function CorrectionForm({
  sessionId,
  studentId,
  hasSignature,
  onDone,
  onCancel,
}: {
  sessionId: string;
  studentId: string;
  hasSignature: boolean;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [status, setStatus] = useState<EntryStatus>("excused");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const options: EntryStatus[] = ["excused", "absent", ...(hasSignature ? (["signed"] as const) : [])];

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (reason.trim().length < 5) return setError("Give a reason of at least 5 characters.");
    setBusy(true);
    setError("");
    const { error } = await createClient().rpc("correct_entry", {
      p_session_id: sessionId,
      p_student_id: studentId,
      p_new_status: status,
      p_reason: reason.trim(),
    });
    setBusy(false);
    if (error) return setError(error.message);
    onDone();
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <fieldset>
        <legend className="label">Mark as</legend>
        <div className="grid grid-cols-3 gap-2">
          {options.map((s) => (
            <label
              key={s}
              className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg border text-sm font-medium has-focus-visible:ring-2 has-focus-visible:ring-brand-600 ${
                status === s ? "border-brand-600 bg-brand-50 text-brand-700" : "border-slate-300 bg-white text-slate-700"
              }`}
            >
              <input type="radio" name="status" className="sr-only" checked={status === s} onChange={() => setStatus(s)} />
              {LABELS[s]}
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <label className="label" htmlFor="correct-reason">Reason</label>
        <input id="correct-reason" className="input" placeholder="For example: sick note received" value={reason} onChange={(e) => setReason(e.target.value)} />
        <p className="mt-1 text-xs text-slate-500">Saved in the audit log.</p>
      </div>
      {error && <p className="alert-error" role="alert">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={onCancel}>Cancel</button>
        <button className="btn-primary" disabled={busy}>{busy ? "Saving..." : "Save correction"}</button>
      </div>
    </form>
  );
}
