"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { markActive } from "@/lib/idle";

interface CodeState {
  code: string;
  expiresAt: number;
}

// The 4-digit classroom code for an open register. It changes every 10
// minutes; this fetches the new one when the old one expires.
const CODE_SECONDS = 600; // a code lasts 10 minutes

// Countdown ring: full when a new code arrives, empty when it is about to change.
function Ring({ left, size, stroke }: { left: number; size: number; stroke: string }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  const part = Math.min(1, left / CODE_SECONDS);
  return (
    <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
      <circle cx="18" cy="18" r={r} fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="4" />
      <circle
        cx="18"
        cy="18"
        r={r}
        fill="none"
        stroke={stroke}
        strokeWidth="4"
        strokeLinecap="round"
        strokeDasharray={`${c * part} ${c}`}
        transform="rotate(-90 18 18)"
      />
    </svg>
  );
}

export function ClassCode({ sessionId, className, progress }: { sessionId: string; className: string; progress?: string }) {
  const [state, setState] = useState<CodeState | null>(null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [big, setBig] = useState(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    async function load() {
      const { data, error } = await createClient().rpc("get_session_code", { p_session_id: sessionId });
      if (stopped) return;
      if (error) {
        setError(error.message);
        timer = setTimeout(load, 15000);
        return;
      }
      setError("");
      const d = data as { code: string; expires_at: string };
      const expiresAt = new Date(d.expires_at).getTime();
      setState({ code: d.code, expiresAt });
      // fetch the next code just after this one expires
      timer = setTimeout(load, Math.max(1000, expiresAt - Date.now() + 1000));
    }
    load();
    const tick = setInterval(() => setNow(Date.now()), 1000);
    // While the code is on screen (often projected with nobody touching the
    // computer), count it as activity so the facilitator isn't logged out.
    markActive();
    const keepAlive = setInterval(() => markActive(), 60000);
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearInterval(tick);
      clearInterval(keepAlive);
    };
  }, [sessionId]);

  useEffect(() => {
    if (!big) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setBig(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [big]);

  const left = state ? Math.max(0, Math.round((state.expiresAt - now) / 1000)) : 0;
  const mmss = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;

  if (big && state) {
    return (
      <div className="fixed inset-0 z-50 m-0 flex flex-col items-center justify-center overflow-hidden bg-brand-900 text-white" onClick={() => setBig(false)}>
        <p className="text-2xl text-brand-100">{className} · classroom code</p>
        <p className="my-6 font-mono text-[28vw] font-bold leading-none tracking-widest tabular-nums sm:text-[20vw]">{state.code}</p>
        <div className="flex items-center gap-4 text-xl text-brand-100">
          <Ring left={left} size={56} stroke="#ffb020" />
          <span>
            New code in {mmss}
            {progress ? ` · ${progress}` : ""}
          </span>
        </div>
        <p className="mt-8 text-sm text-brand-100/70">Tap anywhere or press Esc to close</p>
      </div>
    );
  }

  return (
    <div className="card flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-slate-500">Classroom code</p>
        {error ? (
          <p className="alert-error mt-1">{error}</p>
        ) : (
          <div className="mt-1 flex items-center gap-3">
            <p className="font-mono text-5xl font-bold tracking-widest tabular-nums">{state?.code ?? "····"}</p>
            {state && (
              <span className="flex items-center gap-1.5 text-sm text-slate-600">
                <span className="text-brand-600">
                  <Ring left={left} size={28} stroke="currentColor" />
                </span>
                <span className="tabular-nums">{mmss}</span>
              </span>
            )}
          </div>
        )}
        <p className="mt-1 text-xs text-slate-500">{state ? "Students type this code when they sign. It changes every 10 minutes." : "Loading..."}</p>
      </div>
      <button className="btn-primary w-full sm:w-auto" onClick={() => setBig(true)} disabled={!state}>Show on projector</button>
    </div>
  );
}
