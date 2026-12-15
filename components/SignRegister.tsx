"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatDate, formatTime } from "@/lib/format";
import { signErrorMessage } from "@/lib/intern";
import { getPosition } from "@/lib/location";
import { createClient } from "@/lib/supabase/client";
import type { Session, SignResult } from "@/lib/types";
import { SignatureField } from "./SignatureField";
import { StatusCard } from "./StatusCard";
import { useSignaturePad } from "./useSignaturePad";

type Step = "ready" | "locating" | "uploading" | "signing" | "done";

// The sign form under the "Register open" card: code, declaration, signature.
export function SignRegister({ session, userId }: { session: Session; userId: string }) {
  const router = useRouter();
  const { canvasRef, hasInk, clear, undo, isEmpty, toBlob } = useSignaturePad();
  const [agreed, setAgreed] = useState(false);
  const [code, setCode] = useState("");
  const [step, setStep] = useState<Step>("ready");
  const [error, setError] = useState("");
  const [result, setResult] = useState<SignResult | null>(null);

  async function submit() {
    setError("");
    if (isEmpty()) return setError("Please sign in the box first.");
    if (!/^\d{4}$/.test(code)) return setError("Type the 4-digit code shown in class.");
    if (!agreed) return setError("Please confirm the declaration.");

    setStep("locating");
    // Location is sent when the device can share it (a PC often cannot).
    // The server decides whether it is required.
    const pos = await getPosition();

    const supabase = createClient();
    setStep("uploading");
    let blob: Blob;
    try {
      blob = await toBlob();
    } catch (e) {
      setStep("ready");
      return setError((e as Error).message);
    }
    const path = `${session.id}/${userId}.png`;
    const { error: uploadError } = await supabase.storage
      .from("signatures")
      .upload(path, blob, { contentType: "image/png", upsert: true });
    if (uploadError) {
      setStep("ready");
      return setError("Your signature could not be saved. The register may have just closed. Refresh and try again.");
    }

    setStep("signing");
    const { data, error: rpcError } = await supabase.rpc("sign_attendance", {
      p_session_id: session.id,
      p_code: code,
      p_latitude: pos.latitude,
      p_longitude: pos.longitude,
      p_accuracy_m: pos.accuracy,
    });
    if (rpcError) {
      setStep("ready");
      return setError(signErrorMessage(rpcError.message));
    }
    const res = data as SignResult;
    if (!res.ok) {
      setStep("ready");
      const hint = pos.error && ["unavailable", "low_accuracy"].includes(res.code ?? "") ? ` ${pos.error}` : "";
      if (res.code === "wrong_code") setCode("");
      return setError((res.message ?? "Signing was not accepted.") + hint);
    }
    setResult(res);
    setStep("done");
    router.refresh();
  }

  if (step === "done" && result) {
    return (
      <StatusCard tone="green" kicker="Signed" title="You're in for today">
        {result.class} · {formatDate(result.session_date)} · signed at <span className="font-semibold tabular-nums text-slate-900">{formatTime(result.signed_at)}</span>
        {result.is_late ? " · marked late" : ""}
      </StatusCard>
    );
  }

  const busy = step !== "ready";
  return (
    <div className="card space-y-5">
      <div>
        <label className="label" htmlFor="class-code">Classroom code</label>
        <input
          id="class-code"
          inputMode="numeric"
          autoComplete="off"
          maxLength={4}
          placeholder="0000"
          className="input max-w-40 text-center text-2xl tracking-[0.4em]"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 4))}
          disabled={busy}
        />
        <p className="mt-1 text-xs text-slate-500">The 4-digit code your facilitator shows in class. It changes every 10 minutes.</p>
      </div>

      <label className="flex items-start gap-3 rounded-lg bg-slate-50 p-3 text-sm">
        <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-brand-600" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} disabled={busy} />
        <span>I confirm that I am present at the TCM office for this class and that I am signing for myself.</span>
      </label>

      <SignatureField canvasRef={canvasRef} hasInk={hasInk} undo={undo} clear={clear} disabled={busy} />

      {error && <p className="alert-error" role="alert">{error}</p>}

      <div>
        <button className="btn-primary min-h-12 w-full text-base" onClick={submit} disabled={busy || !hasInk || !agreed || code.length !== 4}>
          {step === "locating" ? "Checking your location..." : step === "uploading" ? "Saving signature..." : step === "signing" ? "Signing..." : "Sign register"}
        </button>
        <p className="mt-2 text-center text-xs text-slate-500">
          Your device may ask to share its location once. It is only used to check that you are at the office.
        </p>
      </div>
    </div>
  );
}
