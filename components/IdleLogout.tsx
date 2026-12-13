"use client";

import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";
import { isIdle, lastActive, markActive } from "@/lib/idle";

const EVENTS = ["pointerdown", "keydown", "scroll", "touchstart", "mousemove"] as const;

// Logs the user out after 5 minutes with no clicks, typing or scrolling.
// Activity is kept in a cookie so every open tab shares one timer, and the
// server checks the same cookie when the browser is reopened.
export function IdleLogout() {
  useEffect(() => {
    let lastWrite = 0;
    let done = false;
    markActive();

    const onActivity = () => {
      const now = Date.now();
      if (now - lastWrite < 15000) return; // write at most every 15 s
      lastWrite = now;
      markActive(now);
    };

    const check = async () => {
      if (done || !isIdle(lastActive())) return;
      done = true;
      await createClient().auth.signOut({ scope: "local" }).catch(() => {});
      window.location.replace("/login?timeout=1");
    };

    EVENTS.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    // a sleeping laptop or phone skips timers, so also check on wake
    document.addEventListener("visibilitychange", check);
    const timer = setInterval(check, 10000);
    return () => {
      EVENTS.forEach((e) => window.removeEventListener(e, onActivity));
      document.removeEventListener("visibilitychange", check);
      clearInterval(timer);
    };
  }, []);
  return null;
}
