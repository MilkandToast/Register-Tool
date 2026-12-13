"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

// Easy to read aloud: no 0/O, 1/l/I.
const LETTERS = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ";
const DIGITS = "23456789";

export function temporaryPassword(): string {
  const pick = (set: string, n: number) => {
    const bytes = crypto.getRandomValues(new Uint32Array(n));
    return Array.from(bytes, (b) => set[b % set.length]).join("");
  };
  return `${pick(LETTERS, 5)}-${pick(DIGITS, 3)}-${pick(LETTERS, 4)}`;
}

// Gives someone a temporary password. They must choose their own at their
// next sign-in. The password is shown here once and never stored in plain text.
export function ResetPassword({ userId, name }: { userId: string; name: string }) {
  const [step, setStep] = useState<"idle" | "confirm" | "busy" | "done">("idle");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  async function reset() {
    const pw = temporaryPassword();
    setStep("busy");
    setError("");
    const { error } = await createClient().rpc("admin_set_temporary_password", {
      p_user_id: userId,
      p_password: pw,
      p_reason: "Password reset by super admin",
    });
    if (error) {
      setStep("idle");
      return setError(error.message);
    }
    setPassword(pw);
    setStep("done");
  }

  if (step === "done") {
    return (
      <div className="alert-success space-y-1">
        <p>
          Temporary password for {name}: <code className="select-all rounded bg-white px-1.5 py-0.5 font-mono text-base">{password}</code>
          <button
            type="button"
            className="ml-2 text-sm text-brand-600 hover:underline"
            onClick={() => navigator.clipboard.writeText(password).then(() => setCopied(true))}
          >
            {copied ? "Copied" : "Copy"}
          </button>
        </p>
        <p className="text-xs">Give it to them in person or by phone. They must choose their own password when they log in. It is not shown again.</p>
      </div>
    );
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {step === "confirm" || step === "busy" ? (
        <>
          <span className="text-sm">Reset {name}&apos;s password and sign them out?</span>
          <button type="button" className="btn-danger min-h-0 px-3 py-1.5" onClick={reset} disabled={step === "busy"}>
            {step === "busy" ? "Resetting..." : "Yes, reset"}
          </button>
          <button type="button" className="text-sm text-slate-500 hover:underline" onClick={() => setStep("idle")}>Cancel</button>
        </>
      ) : (
        <button type="button" className="btn-secondary" onClick={() => setStep("confirm")}>Reset password</button>
      )}
      {error && <span className="alert-error">{error}</span>}
    </span>
  );
}
