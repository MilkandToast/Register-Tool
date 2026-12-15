"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { IDLE_MS, isIdle, lastActive, markActive } from "@/lib/idle";

const EVENTS = ["pointerdown", "keydown", "scroll", "touchstart", "mousemove"] as const;
const WARN_MS = 60 * 1000;

// Logs the user out after 5 minutes with no clicks, typing or scrolling, with
// a warning a minute before. Activity is kept in a cookie so every open tab
// shares one timer, and the server checks the same cookie when the browser is
// reopened.
export function IdleLogout() {
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  useEffect(() => {
    let lastWrite = 0;
    let done = false;
    markActive();

    const onActivity = () => {
      const now = Date.now();
      if (now - lastWrite < 15000) return; // write at most every 15 s
      lastWrite = now;
      markActive(now);
      setSecondsLeft(null);
    };

    const check = async () => {
      if (done) return;
      const value = lastActive();
      if (isIdle(value)) {
        done = true;
        await createClient().auth.signOut({ scope: "local" }).catch(() => {});
        window.location.replace("/login?timeout=1");
        return;
      }
      const left = Number(value) + IDLE_MS - Date.now();
      setSecondsLeft(left <= WARN_MS ? Math.max(0, Math.ceil(left / 1000)) : null);
    };

    EVENTS.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    // a sleeping laptop or phone skips timers, so also check on wake
    document.addEventListener("visibilitychange", check);
    const timer = setInterval(check, 1000);
    return () => {
      EVENTS.forEach((e) => window.removeEventListener(e, onActivity));
      document.removeEventListener("visibilitychange", check);
      clearInterval(timer);
    };
  }, []);

  if (secondsLeft === null) return null;
  // Plain markup rather than a dialog library: this runs on every page,
  // including the sign screens, so it must stay tiny.
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-4 sm:items-center">
      <div role="alertdialog" aria-modal="true" aria-labelledby="idle-title" aria-describedby="idle-text" className="w-full max-w-sm rounded-xl bg-white p-5 shadow-xl">
        <p id="idle-title" className="text-lg font-semibold">Still there?</p>
        <p id="idle-text" className="mt-1 text-sm text-slate-600">
          No activity for a while. You&apos;ll be logged out in <span className="font-semibold tabular-nums text-slate-900">{secondsLeft} s</span>.
        </p>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-200">
          <div className="h-full rounded-full bg-brand-600 transition-[width] duration-1000 ease-linear" style={{ width: `${(secondsLeft / 60) * 100}%` }} />
        </div>
        <button
          type="button"
          autoFocus
          className="btn-primary mt-4 w-full"
          onClick={() => {
            markActive();
            setSecondsLeft(null);
          }}
        >
          Stay logged in
        </button>
      </div>
    </div>
  );
}
