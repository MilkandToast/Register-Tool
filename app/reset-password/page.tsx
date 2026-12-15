"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AuthCard } from "@/components/AuthCard";
import { createClient } from "@/lib/supabase/client";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (password.length < 10 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      return setError("Password must be at least 10 characters, with letters and numbers.");
    }
    if (password !== confirm) return setError("Passwords do not match.");
    setBusy(true);
    const supabase = createClient();
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) return setError(error.message);
    await supabase.rpc("password_changed");
    router.replace("/");
    router.refresh();
  }

  return (
    <AuthCard title="Choose a new password" subtitle="If you were given a temporary password, choose your own now. Only you should know it.">
      <form onSubmit={onSubmit} className="space-y-4">
        {error && <p className="alert-error">{error}</p>}
        <div>
          <label className="label" htmlFor="password">New password</label>
          <input id="password" type="password" autoComplete="new-password" required className="input" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="confirm">Confirm new password</label>
          <input id="confirm" type="password" autoComplete="new-password" required className="input" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </div>
        <button className="btn-primary w-full" disabled={busy}>{busy ? "Saving..." : "Save password"}</button>
      </form>
    </AuthCard>
  );
}
