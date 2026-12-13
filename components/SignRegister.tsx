"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import SignaturePad from "signature_pad";
import { formatDate, formatTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import type { Session, SignResult } from "@/lib/types";

type Step = "ready" | "locating" | "uploading" | "signing" | "done";

interface Position {
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  error?: string;
}

function getPosition(): Promise<Position> {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) {
      resolve({ latitude: null, longitude: null, accuracy: null, error: "This browser cannot share its location." });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        }),
      (err) =>
        resolve({
          latitude: null,
          longitude: null,
          accuracy: null,
          error:
            err.code === err.PERMISSION_DENIED
              ? "Location permission was denied. Allow location for this site in your browser settings, then try again."
              : err.code === err.TIMEOUT
                ? "Finding your location took too long. Move near a window and try again."
                : "Your location is not available. Turn on location (GPS) and try again.",
        }),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
    );
  });
}

// Copies the drawn signature onto a fixed 600x200 white PNG (well under 200 KB).
function exportSignature(source: HTMLCanvasElement): Promise<Blob> {
  const out = document.createElement("canvas");
  out.width = 600;
  out.height = 200;
  const ctx = out.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(source, 0, 0, out.width, out.height);
  return new Promise((resolve, reject) =>
    out.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not save the signature."))), "image/png"),
  );
}

export function SignRegister({ session, className, userId }: { session: Session; className: string; userId: string }) {
  const router = useRouter();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const padRef = useRef<SignaturePad | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [code, setCode] = useState("");
  const [hasInk, setHasInk] = useState(false);
  const [step, setStep] = useState<Step>("ready");
  const [error, setError] = useState("");
  const [result, setResult] = useState<SignResult | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const pad = new SignaturePad(canvas, { penColor: "#0d2442", minWidth: 1, maxWidth: 2.8 });
    padRef.current = pad;
    const onEnd = () => setHasInk(!pad.isEmpty());
    pad.addEventListener("endStroke", onEnd);

    const resize = () => {
      const ratio = Math.max(window.devicePixelRatio || 1, 1);
      const data = pad.toData();
      canvas.width = canvas.offsetWidth * ratio;
      canvas.height = canvas.offsetHeight * ratio;
      canvas.getContext("2d")!.scale(ratio, ratio);
      pad.clear();
      pad.fromData(data);
    };
    resize();
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("resize", resize);
      pad.removeEventListener("endStroke", onEnd);
      pad.off();
    };
  }, []);

  function clear() {
    padRef.current?.clear();
    setHasInk(false);
  }

  async function submit() {
    setError("");
    const pad = padRef.current;
    if (!pad || pad.isEmpty()) return setError("Please sign in the box first.");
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
      blob = await exportSignature(canvasRef.current!);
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
      return setError(rpcError.message);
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
      <div className="card text-center">
        <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-2xl text-emerald-700">✓</div>
        <p className="text-lg font-semibold">Attendance recorded</p>
        <p className="mt-1 text-sm text-slate-600">{result.class} · {formatDate(result.session_date)}</p>
        <p className="mt-3 text-3xl font-semibold tabular-nums">{formatTime(result.signed_at)}</p>
        <p className="text-xs text-slate-500">Recorded by the server, South African time{result.is_late ? " · marked late" : ""}</p>
      </div>
    );
  }

  const busy = step !== "ready";
  return (
    <div className="card space-y-4">
      <div>
        <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">Register open</p>
        <p className="text-lg font-semibold">{className} · {formatDate(session.session_date)}{session.label ? ` · ${session.label}` : ""}</p>
      </div>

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
        <input type="checkbox" className="mt-1 h-5 w-5" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} disabled={busy} />
        <span>I confirm that I am present at the TCM office for this class and that I am signing for myself.</span>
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

      <p className="text-xs text-slate-500">
        When you submit, your device may ask to share its location once. It is only used to check that you are at the office.
      </p>

      {error && <p className="alert-error" role="alert">{error}</p>}

      <button className="btn-primary w-full text-base" onClick={submit} disabled={busy || !hasInk || !agreed || code.length !== 4}>
        {step === "locating" ? "Checking your location..." : step === "uploading" ? "Saving signature..." : step === "signing" ? "Signing..." : "Sign register"}
      </button>
    </div>
  );
}
