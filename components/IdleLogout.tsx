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
  return (
    <div role="alert" className="fixed inset-x-0 bottom-4 z-50 mx-auto w-fit max-w-[90vw] rounded-lg bg-slate-900 px-4 py-3 text-sm text-white shadow-lg">
      No activity for a while. You&apos;ll be logged out in {secondsLeft} s.{" "}
      <button
        type="button"
        className="ml-2 rounded bg-white px-2 py-1 font-medium text-slate-900"
        onClick={() => {
          markActive();
          setSecondsLeft(null);
        }}
      >
        Stay logged in
      </button>
    </div>
  );
}
