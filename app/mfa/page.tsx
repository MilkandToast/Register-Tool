"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AuthCard } from "@/components/AuthCard";
import { createClient } from "@/lib/supabase/client";
import { LoadingBlock } from "@/components/Loading";

// Staff accounts must use an authenticator app (two-step sign-in).
export default function MfaPage() {
  const router = useRouter();
  const [factorId, setFactorId] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const supabase = createClient();
    (async () => {
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal?.currentLevel === "aal2") {
        router.replace("/staff");
        return;
      }
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) {
        setError(error.message);
        setLoading(false);
        return;
      }
      const verified = data.totp.find((f) => f.status === "verified");
      if (verified) {
        setFactorId(verified.id);
      } else {
        // clear half-finished enrolments, then start a fresh one
        for (const f of data.all.filter((f) => f.status === "unverified")) {
          await supabase.auth.mfa.unenroll({ factorId: f.id });
        }
        const { data: enrolled, error: enrollError } = await supabase.auth.mfa.enroll({
          factorType: "totp",
          friendlyName: `TCM ${new Date().toISOString().slice(0, 10)}`,
        });
        if (enrollError) setError(enrollError.message);
        else {
          setFactorId(enrolled.id);
          setQr(enrolled.totp.qr_code);
          setSecret(enrolled.totp.secret);
        }
      }
      setLoading(false);
    })();
  }, [router]);

  async function onVerify(e: React.FormEvent) {
    e.preventDefault();
    if (!factorId) return;
    setBusy(true);
    setError("");
    const supabase = createClient();
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.trim() });
    setBusy(false);
    if (error) {
      setError("That code did not work. Check the time on your phone and try the newest code.");
      return;
    }
    router.replace("/staff");
    router.refresh();
  }

  return (
    <AuthCard
      title="Two-step sign-in"
      subtitle={qr ? "Staff accounts need an authenticator app. Set it up once." : "Enter the 6-digit code from your authenticator app."}
    >
      {loading ? (
        <LoadingBlock rows={3} />
      ) : (
        <form onSubmit={onVerify} className="space-y-4">
          {error && <p className="alert-error">{error}</p>}
          {qr && (
            <div className="space-y-2 text-sm text-slate-700">
              <p>1. Open Google Authenticator, Microsoft Authenticator or a similar app and scan this code:</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qr} alt="QR code for your authenticator app" className="mx-auto h-48 w-48 rounded-lg bg-white p-2" />
              {secret && <p className="break-all text-xs text-slate-500">Or enter this key by hand: <code>{secret}</code></p>}
              <p>2. Type the 6-digit code it shows:</p>
            </div>
          )}
          <div>
            <label className="label" htmlFor="code">Code</label>
            <input id="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required className="input text-center text-2xl tracking-[0.4em]" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
          </div>
          <button className="btn-primary w-full" disabled={busy || code.length !== 6}>{busy ? "Checking..." : "Verify"}</button>
        </form>
      )}
      <form action="/auth/signout" method="post" className="mt-4 text-center">
        <button className="text-sm text-slate-500 hover:underline">Log out</button>
      </form>
    </AuthCard>
  );
}
