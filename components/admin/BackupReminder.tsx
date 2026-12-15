"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { todayLocal } from "@/lib/format";
import { addDays, isWeekend } from "@/lib/intern";
import { createClient } from "@/lib/supabase/client";

// the last working day before this one
export function previousWeekday(day: string): string {
  let d = addDays(day, -1);
  while (isWeekend(d)) d = addDays(d, -1);
  return d;
}

// After this hour (South African time) a missing backup for today is shown.
export const REMIND_FROM_HOUR = 15;

export function backupWarnings(today: string, hourNow: number, downloaded: Set<string>): string[] {
  const out: string[] = [];
  const prev = previousWeekday(today);
  if (!downloaded.has(prev)) out.push(prev);
  if (!isWeekend(today) && hourNow >= REMIND_FROM_HOUR && !downloaded.has(today)) out.push(today);
  return out;
}

const saHour = () => Number(new Intl.DateTimeFormat("en-ZA", { hour: "numeric", hourCycle: "h23", timeZone: "Africa/Johannesburg" }).format(new Date()));

// Super admin only. The daily download is the only backup on the free plan,
// so a missed day is easy to spot. History > Daily backup logs each download.
export function BackupReminder({ refreshKey = 0 }: { refreshKey?: number }) {
  const supabase = useMemo(() => createClient(), []);
  const [missing, setMissing] = useState<string[]>([]);
  useEffect(() => {
    const today = todayLocal();
    const days = [previousWeekday(today), today];
    supabase
      .from("audit_logs")
      .select("target_id")
      .eq("action", "download_backup")
      .in("target_id", days)
      .then(({ data }) => setMissing(backupWarnings(today, saHour(), new Set((data ?? []).map((r) => r.target_id as string)))));
  }, [supabase, refreshKey]);

  if (!missing.length) return null;
  const today = todayLocal();
  const label = (d: string) => (d === today ? "today" : new Intl.DateTimeFormat("en-ZA", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`)));
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="status">
      <span className="min-w-0 flex-1">
        <strong>Backup reminder:</strong> the daily register for {missing.map(label).join(" and ")} {missing.length > 1 ? "haven't" : "hasn't"} been downloaded yet.
      </span>
      <Link href="/staff/history" className="inline-flex min-h-10 items-center rounded-lg bg-amber-700 px-4 font-semibold text-white hover:bg-amber-800 dark:bg-amber-400 dark:text-slate-950 dark:hover:bg-amber-400/90">Open Daily backup</Link>
    </div>
  );
}
