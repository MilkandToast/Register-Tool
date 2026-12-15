"use client";

import { useEffect, useState } from "react";
import { FREE_PLAN, formatBytes, type StorageUsage, usageLevel } from "@/lib/storage";
import { createClient } from "@/lib/supabase/client";
import { LoadingBlock } from "@/components/Loading";

function Meter({ label, used, limit, detail }: { label: string; used: number; limit: number; detail?: string }) {
  const { percent, warn } = usageLevel(used, limit);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-medium">{label}</span>
        <span className={`tabular-nums ${warn ? "font-semibold text-red-700" : "text-slate-600"}`}>
          {formatBytes(used)} of {formatBytes(limit)} ({used > 0 && percent === 0 ? "under 0.1" : percent}%)
        </span>
      </div>
      <div
        className="mt-1 h-2.5 overflow-hidden rounded-full bg-slate-200"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div className={`h-full rounded-full ${warn ? "bg-red-600" : "bg-brand-600"}`} style={{ width: `${Math.max(percent, 1)}%` }} />
      </div>
      {detail && <p className="mt-1 text-xs text-slate-500">{detail}</p>}
    </div>
  );
}

// How much of the Supabase Free plan is used. Red from 80%.
export function StorageMeter() {
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    createClient()
      .rpc("storage_usage")
      .single()
      .then(({ data, error }) => {
        if (error) return setError(error.message);
        setUsage(data as StorageUsage);
      });
  }, []);

  if (error) return <p className="alert-error max-w-2xl">Storage use could not be loaded: {error}</p>;
  if (!usage) return <LoadingBlock rows={1} label="Loading storage use..." />;

  const files = Number(usage.signature_files);
  const sigBytes = Number(usage.signature_bytes);
  const dbBytes = Number(usage.database_bytes);
  const warn = usageLevel(sigBytes, FREE_PLAN.fileBytes).warn || usageLevel(dbBytes, FREE_PLAN.databaseBytes).warn;
  return (
    <section className="card max-w-2xl space-y-4">
      <h2 className="text-base font-semibold">Storage on the free plan</h2>
      <Meter
        label="Signature images"
        used={sigBytes}
        limit={FREE_PLAN.fileBytes}
        detail={files ? `${files.toLocaleString("en-ZA")} signatures, about ${formatBytes(Math.round(sigBytes / files))} each` : "No signatures yet"}
      />
      <Meter label="Database" used={dbBytes} limit={FREE_PLAN.databaseBytes} />
      {warn && (
        <p className="alert-error">
          Storage is almost full. Download the registers you need to keep, then delete the accounts of students who have
          finished (Students tab) to free space.
        </p>
      )}
    </section>
  );
}
