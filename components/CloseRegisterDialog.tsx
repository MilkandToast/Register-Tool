"use client";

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

// Asks before closing a live register. Loaded only when the facilitator taps Close.
export default function CloseRegisterDialog({
  className,
  notSigned,
  busy,
  onConfirm,
  onCancel,
}: {
  className: string;
  notSigned: number;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <AlertDialog open onOpenChange={(open) => !open && !busy && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader className="place-items-start text-left">
          <AlertDialogTitle>Close the {className} register?</AlertDialogTitle>
          <AlertDialogDescription className="text-left">
            Closing stops all signing.{" "}
            {notSigned > 0
              ? `${notSigned} ${notSigned === 1 ? "student has" : "students have"} not signed and will be marked absent.`
              : "Everyone has signed."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <Button className="bg-red-600 text-white hover:bg-red-600/90" onClick={onConfirm} disabled={busy}>
            {busy ? "Closing..." : "Yes, close"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
