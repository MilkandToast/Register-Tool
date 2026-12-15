"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatDate, todayLocal } from "@/lib/format";
import { internSignaturePath, newDayMessage, signErrorMessage } from "@/lib/intern";
import { createClient } from "@/lib/supabase/client";
import { useSignaturePad } from "./useSignaturePad";

type Step = "ready" | "saving" | "done";

interface InternSignResult {
  ok: boolean;
  code?: string;
  message?: string;
  day?: string;
}

// An intern marks themselves present for today: declaration, signature,
// done. No code, no time-in and no location rule.
export function InternSignIn({ userId, day }: { userId: string; day: string }) {
  const router = useRouter();
  const { canvasRef, hasInk, clear, isEmpty, toBlob } = useSignaturePad();
  const [agreed, setAgreed] = useState(false);
  const [step, setStep] = useState<Step>("ready");
  const [error, setError] = useState("");
  // the day we already refreshed for, so a device with a wrong clock isn't stuck
  const [refreshedFor, setRefreshedFor] = useState<string | null>(null);

  async function submit() {
    setError("");
    if (isEmpty()) return setError("Please sign in the box first.");
    if (!agreed) return setError("Please confirm the declaration.");
    const changed = newDayMessage(day, todayLocal());
    if (changed && refreshedFor !== day) {
      setRefreshedFor(day);
      // reload the page for the new day; the signature stays in the box
      router.refresh();
      return setError(changed);
    }
    setStep("saving");

    let blob: Blob;
    try {
      blob = await toBlob();
    } catch (e) {
      setStep("ready");
      return setError((e as Error).message);
    }

    const supabase = createClient();
    const { error: uploadError } = await supabase.storage
      .from("signatures")
      .upload(internSignaturePath(day, userId), blob, { contentType: "image/png", upsert: true });
    if (uploadError) {
      setStep("ready");
      return setError("Your signature could not be saved. Refresh the page and try again.");
    }

    // no location is asked for: interns work at many sites
    const { data, error: rpcError } = await supabase.rpc("sign_intern_day");
    if (rpcError) {
      setStep("ready");
      return setError(signErrorMessage(rpcError.message));
    }
    const res = data as InternSignResult;
    if (!res.ok && res.code !== "already_signed") {
      setStep("ready");
      return setError(res.message ?? "Signing was not accepted.");
    }
    setStep("done");
    router.refresh();
  }

  if (step === "done") {
    return (
      <div className="card text-center">
        <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-2xl text-emerald-700">✓</div>
        <p className="text-lg font-semibold">You are marked present today</p>
        <p className="mt-1 text-sm text-slate-600">{formatDate(day)}</p>
      </div>
    );
  }

  const busy = step !== "ready";
  return (
    <div className="card space-y-4">
      <div>
        <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">Today</p>
        <p className="text-lg font-semibold">{formatDate(day)}</p>
      </div>

      <label className="flex items-start gap-3 rounded-lg bg-slate-50 p-3 text-sm">
        <input type="checkbox" className="mt-1 h-5 w-5" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} disabled={busy} />
        <span>I confirm that I am at work today and that I am signing for myself.</span>
      </label>

      <div>
        <div className="mb-1 flex items-center justify-between">
          <span className="label mb-0">Your signature</span>
          <button type="button" onClick={clear} className="text-sm text-brand-600 hover:underline" disabled={busy}>Clear</button>
        </div>
        <canvas
          ref={canvasRef}
          className="h-48 w-full touch-none rounded-lg border-2 border-dashed border-slate-300 bg-white"
          aria-label="Signature pad. Sign with your finger, a stylus or the mouse."
        />
      </div>

      {error && <p className="alert-error" role="alert">{error}</p>}

      <button className="btn-primary w-full text-base" onClick={submit} disabled={busy || !hasInk || !agreed}>
        {busy ? "Saving..." : "Mark me present"}
      </button>
    </div>
  );
}
