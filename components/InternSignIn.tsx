"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatDate, todayLocal } from "@/lib/format";
import { internSignaturePath, newDayMessage, signErrorMessage } from "@/lib/intern";
import { createClient } from "@/lib/supabase/client";
import { SignatureField } from "./SignatureField";
import { StatusCard } from "./StatusCard";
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
  const { canvasRef, hasInk, clear, undo, isEmpty, toBlob } = useSignaturePad();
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
      <StatusCard tone="green" kicker="Present" title="You're marked present today">
        {formatDate(day)}
      </StatusCard>
    );
  }

  const busy = step !== "ready";
  return (
    <div className="card space-y-5">
      <label className="flex items-start gap-3 rounded-lg bg-slate-50 p-3 text-sm">
        <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-brand-600" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} disabled={busy} />
        <span>I confirm that I am at work today and that I am signing for myself.</span>
      </label>

      <SignatureField canvasRef={canvasRef} hasInk={hasInk} undo={undo} clear={clear} disabled={busy} />

      {error && <p className="alert-error" role="alert">{error}</p>}

      <button className="btn-primary min-h-12 w-full text-base" onClick={submit} disabled={busy || !hasInk || !agreed}>
        {busy ? "Saving..." : "I'm present today"}
      </button>
    </div>
  );
}
