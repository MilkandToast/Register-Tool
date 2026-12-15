"use client";

import dynamic from "next/dynamic";
import { useState } from "react";

const ConfirmDeleteDialog = dynamic(() => import("./ConfirmDeleteDialog"), { ssr: false });

// A delete button that opens a confirm pop-up asking for a reason.
// Used for registers and single attendance records (super admin only).
// The delete is a soft delete the super admin can undo from "Deleted items".
// With startOpen there is no button: the pop-up shows at once and onCancel runs when it closes.
export function ConfirmDelete({
  buttonLabel,
  buttonClassName = "btn-danger",
  title = "Delete?",
  warning,
  onConfirm,
  startOpen = false,
  onCancel,
}: {
  buttonLabel: string;
  startOpen?: boolean;
  onCancel?: () => void;
  buttonClassName?: string;
  title?: string;
  warning: React.ReactNode;
  onConfirm: (reason: string) => Promise<string | null>;
}) {
  const [open, setOpen] = useState(startOpen);
  return (
    <>
      {!startOpen && (
        <button type="button" className={buttonClassName} onClick={() => setOpen(true)}>{buttonLabel}</button>
      )}
      {open && (
        <ConfirmDeleteDialog
          title={title}
          warning={warning}
          onConfirm={onConfirm}
          onClose={() => {
            setOpen(false);
            onCancel?.();
          }}
        />
      )}
    </>
  );
}
