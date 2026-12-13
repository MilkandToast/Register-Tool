"use client";

import Link from "next/link";
import { useState } from "react";
import { AuthCard } from "@/components/AppShell";
import { createClient } from "@/lib/supabase/client";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const supabase = createClient();
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/auth/confirm?next=/reset-password`,
    });
    setBusy(false);
    // Same message whether or not the email exists, so accounts can't be probed.
    if (error && error.status === 429) {
      setError("Too many attempts. Please wait a few minutes and try again.");
      return;
    }
    setSent(true);
  }

  return (
    <AuthCard title="Reset your password">
      {sent ? (
        <div className="space-y-3 text-sm">
          <p className="alert-success">If an account exists for {email}, we sent a link to reset the password.</p>
          <Link href="/login" className="btn-secondary w-full">Back to log in</Link>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4">
          {error && <p className="alert-error">{error}</p>}
          <div>
            <label className="label" htmlFor="email">Email</label>
            <input id="email" type="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <button className="btn-primary w-full" disabled={busy}>{busy ? "Sending..." : "Send reset link"}</button>
          <p className="text-center text-xs text-slate-500">No email after a few minutes? Ask your facilitator or the administrator to reset your password.</p>
          <p className="text-center text-sm"><Link href="/login" className="text-brand-600 hover:underline">Back to log in</Link></p>
        </form>
      )}
    </AuthCard>
  );
}
