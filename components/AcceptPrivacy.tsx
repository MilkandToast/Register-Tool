"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { PRIVACY_VERSION } from "@/lib/privacy";
import { createClient } from "@/lib/supabase/client";

export function AcceptPrivacy() {
  const router = useRouter();
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function accept() {
    setBusy(true);
    setError("");
    const { error } = await createClient().rpc("accept_privacy_policy", { p_version: PRIVACY_VERSION });
    setBusy(false);
    if (error) return setError(error.message);
    router.replace("/");
    router.refresh();
  }

  return (
    <div className="mt-4 space-y-3">
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" className="mt-1 h-5 w-5" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        <span>I have read the privacy policy and agree to TCM using my information as described.</span>
      </label>
      {error && <p className="alert-error">{error}</p>}
      <button className="btn-primary w-full" disabled={!agreed || busy} onClick={accept}>
        {busy ? "Saving..." : "Accept and continue"}
      </button>
      <form action="/auth/signout" method="post">
        <button className="w-full text-center text-sm text-slate-500 hover:underline">I do not agree, log me out</button>
      </form>
    </div>
  );
}
