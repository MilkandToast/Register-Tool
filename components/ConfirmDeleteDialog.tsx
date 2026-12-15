"use client";

import { useState } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

// The confirm pop-up for ConfirmDelete. Loaded only when it opens, so pages
// don't download the dialog code until someone actually deletes something.
export default function ConfirmDeleteDialog({
  title,
  warning,
  onConfirm,
  onClose,
}: {
  title: string;
  warning: React.ReactNode;
  onConfirm: (reason: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    if (reason.trim().length < 5) return setError("Give a reason of at least 5 characters.");
    setBusy(true);
    setError("");
    const err = await onConfirm(reason.trim());
    setBusy(false);
    if (err) return setError(err);
    onClose();
  }

  return (
    <AlertDialog open onOpenChange={(next) => !next && !busy && onClose()}>
        <AlertDialogContent>
          <form onSubmit={confirm} className="grid gap-4">
            <AlertDialogHeader className="place-items-start text-left">
              <AlertDialogTitle>{title}</AlertDialogTitle>
              <AlertDialogDescription render={<div />} className="text-left text-slate-700">{warning}</AlertDialogDescription>
            </AlertDialogHeader>
            <div>
              <label className="label" htmlFor="delete-reason">Reason (required, for the audit log)</label>
              <Input id="delete-reason" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
            </div>
            {error && <p className="alert-error">{error}</p>}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
              <Button type="submit" className="bg-red-600 text-white hover:bg-red-600/90" disabled={busy}>
                {busy ? "Deleting..." : "Yes, delete"}
              </Button>
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
    </AlertDialog>
  );
}
