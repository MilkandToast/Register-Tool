"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { EntryStatus } from "@/lib/types";

export function CorrectionForm({
  sessionId,
  studentId,
  studentName,
  hasSignature,
  onDone,
  onCancel,
}: {
  sessionId: string;
  studentId: string;
  studentName: string;
  hasSignature: boolean;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [status, setStatus] = useState<EntryStatus>("excused");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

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
    <form onSubmit={save} className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <p className="text-sm font-semibold">Correct entry for {studentName}</p>
      <div className="flex flex-wrap gap-2">
        {(["excused", "absent", ...(hasSignature ? (["signed"] as const) : [])] as EntryStatus[]).map((s) => (
          <label key={s} className="flex items-center gap-1.5 text-sm capitalize">
            <input type="radio" name="status" checked={status === s} onChange={() => setStatus(s)} /> {s}
          </label>
        ))}
      </div>
      <input className="input" placeholder="Reason (required, for the audit log)" value={reason} onChange={(e) => setReason(e.target.value)} />
      {error && <p className="alert-error">{error}</p>}
      <div className="flex gap-2">
        <button className="btn-primary" disabled={busy}>Save correction</button>
        <button type="button" className="btn-secondary" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
