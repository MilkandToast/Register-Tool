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
export function ClassCode({ sessionId, className }: { sessionId: string; className: string }) {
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
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-brand-900 text-white" onClick={() => setBig(false)}>
        <p className="text-2xl text-brand-100">{className} · classroom code</p>
        <p className="my-6 font-mono text-[28vw] font-bold leading-none tracking-widest tabular-nums sm:text-[20vw]">{state.code}</p>
        <p className="text-xl text-brand-100">New code in {mmss}</p>
        <p className="mt-8 text-sm text-brand-100/70">Tap anywhere or press Esc to close</p>
      </div>
    );
  }

  return (
    <div className="card flex flex-wrap items-center justify-between gap-4">
      <div>
        <p className="text-sm font-semibold uppercase tracking-wide text-slate-500">Classroom code</p>
        {error ? (
          <p className="alert-error mt-1">{error}</p>
        ) : (
          <>
            <p className="font-mono text-5xl font-bold tracking-widest tabular-nums">{state?.code ?? "····"}</p>
            <p className="text-xs text-slate-500">{state ? `New code in ${mmss}. Students type it when they sign.` : "Loading..."}</p>
          </>
        )}
      </div>
      <button className="btn-secondary" onClick={() => setBig(true)} disabled={!state}>Show on projector</button>
    </div>
  );
}
