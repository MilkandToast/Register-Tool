"use client";

import { useState } from "react";

// A delete button that opens an inline confirm box asking for a reason.
// Used for registers and single attendance records (super admin only).
// The delete is a soft delete the super admin can undo from "Deleted items".
export function ConfirmDelete({
  buttonLabel,
  buttonClassName = "btn-danger",
  warning,
  onConfirm,
  startOpen = false,
  onCancel,
}: {
  buttonLabel: string;
  startOpen?: boolean;
  onCancel?: () => void;
  buttonClassName?: string;
  warning: React.ReactNode;
  onConfirm: (reason: string) => Promise<string | null>;
}) {
  const [open, setOpen] = useState(startOpen);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function confirm() {
    if (reason.trim().length < 5) return setError("Give a reason of at least 5 characters.");
    setBusy(true);
    setError("");
    const err = await onConfirm(reason.trim());
    setBusy(false);
    if (err) return setError(err);
    setOpen(false);
    setReason("");
  }

  if (!open) {
    return (
      <button type="button" className={buttonClassName} onClick={() => setOpen(true)}>{buttonLabel}</button>
    );
  }
  return (
    <div className="w-full space-y-2 rounded-md border border-red-200 bg-red-50 p-3 text-left text-sm">
      <div>{warning}</div>
      <input
        className="input"
        placeholder="Reason (required, for the audit log)"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        aria-label="Reason for deleting"
        autoFocus
      />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-danger" disabled={busy} onClick={confirm}>
          {busy ? "Deleting..." : "Yes, delete"}
        </button>
        <button type="button" className="text-slate-500 hover:underline" onClick={() => { setOpen(false); setReason(""); setError(""); onCancel?.(); }}>Cancel</button>
      </div>
      {error && <p className="alert-error">{error}</p>}
    </div>
  );
}
