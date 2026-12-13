"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AuthCard } from "@/components/AppShell";
import { isValidCellphone, normaliseCellphone } from "@/lib/format";
import { PRIVACY_VERSION } from "@/lib/privacy";
import { createClient } from "@/lib/supabase/client";
import { markActive } from "@/lib/idle";

export default function SignupPage() {
  const router = useRouter();
  const [form, setForm] = useState({
    firstName: "",
    surname: "",
    employeeNumber: "",
    cellphone: "",
    email: "",
    password: "",
    confirm: "",
  });
  const [privacy, setPrivacy] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [key]: e.target.value });

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const cellphone = normaliseCellphone(form.cellphone);
    const employeeNumber = form.employeeNumber.trim();
    if (!form.firstName.trim() || !form.surname.trim()) return setError("Please enter your name and surname.");
    if (!/^[A-Za-z0-9-]{1,30}$/.test(employeeNumber)) return setError("Employee number may only contain letters, numbers and dashes.");
    if (!isValidCellphone(cellphone)) return setError("Please enter a valid cellphone number, for example 082 123 4567.");
    if (form.password.length < 10) return setError("Password must be at least 10 characters.");
    if (!/[A-Za-z]/.test(form.password) || !/\d/.test(form.password)) return setError("Password must contain letters and numbers.");
    if (form.password !== form.confirm) return setError("Passwords do not match.");
    if (!privacy) return setError("Please read and accept the privacy policy.");

    setBusy(true);
    const supabase = createClient();
    const { data, error } = await supabase.auth.signUp({
      email: form.email.trim(),
      password: form.password,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/confirm`,
        data: {
          first_name: form.firstName.trim(),
          surname: form.surname.trim(),
          employee_number: employeeNumber,
          cellphone,
          privacy_version: PRIVACY_VERSION,
        },
      },
    });
    setBusy(false);
    if (error) {
      const msg = error.message.toLowerCase();
      if (msg.includes("database error") || msg.includes("already")) {
        setError("An account with this email or employee number already exists. Try logging in or resetting your password.");
      } else {
        setError(error.message);
      }
      return;
    }
    // With email confirmation off in Supabase, sign-up signs the student in
    // straight away; otherwise they confirm by email first.
    if (data.session) {
      markActive();
      router.replace("/");
      router.refresh();
      return;
    }
    setDone(true);
  }

  if (done) {
    return (
      <AuthCard title="Check your email">
        <div className="space-y-3 text-sm text-slate-700">
          <p>We sent a confirmation link to <strong>{form.email}</strong>. Open it on this phone to finish creating your account.</p>
          <p>After that, an administrator will approve your account and assign your class before you can sign the register.</p>
          <Link href="/login" className="btn-secondary w-full">Back to log in</Link>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Create your account" subtitle="Use your own details. Your employee number must match TCM records.">
      <form onSubmit={onSubmit} className="space-y-4">
        {error && <p className="alert-error" role="alert">{error}</p>}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="firstName">Name</label>
            <input id="firstName" autoComplete="given-name" required className="input" value={form.firstName} onChange={set("firstName")} />
          </div>
          <div>
            <label className="label" htmlFor="surname">Surname</label>
            <input id="surname" autoComplete="family-name" required className="input" value={form.surname} onChange={set("surname")} />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="employeeNumber">Employee number</label>
          <input id="employeeNumber" required className="input" value={form.employeeNumber} onChange={set("employeeNumber")} />
        </div>
        <div>
          <label className="label" htmlFor="cellphone">Cellphone number</label>
          <input id="cellphone" type="tel" autoComplete="tel" required placeholder="082 123 4567" className="input" value={form.cellphone} onChange={set("cellphone")} />
        </div>
        <div>
          <label className="label" htmlFor="email">Email</label>
          <input id="email" type="email" autoComplete="email" required className="input" value={form.email} onChange={set("email")} />
        </div>
        <div>
          <label className="label" htmlFor="password">Password</label>
          <input id="password" type="password" autoComplete="new-password" required className="input" value={form.password} onChange={set("password")} />
          <p className="mt-1 text-xs text-slate-500">At least 10 characters, with letters and numbers.</p>
        </div>
        <div>
          <label className="label" htmlFor="confirm">Confirm password</label>
          <input id="confirm" type="password" autoComplete="new-password" required className="input" value={form.confirm} onChange={set("confirm")} />
        </div>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-1 h-5 w-5" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} />
          <span>
            I have read the{" "}
            <Link href="/privacy" target="_blank" className="text-brand-600 hover:underline">privacy policy</Link>{" "}
            and agree to TCM using my information as described.
          </span>
        </label>
        <button className="btn-primary w-full" disabled={busy}>{busy ? "Creating account..." : "Create account"}</button>
        <p className="text-center text-sm">
          Already have an account? <Link href="/login" className="text-brand-600 hover:underline">Log in</Link>
        </p>
      </form>
    </AuthCard>
  );
}
