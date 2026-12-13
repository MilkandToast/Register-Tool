"use client";

import { useState } from "react";
import { AuditLog } from "@/components/admin/AuditLog";
import { PeopleAdmin } from "@/components/admin/PeopleAdmin";
import { SettingsAdmin } from "@/components/admin/SettingsAdmin";
import type { ClassRow } from "@/lib/types";

const TABS = ["Students", "Staff", "Settings", "Audit log"] as const;

export function AdminPanel({ classes, isSuper, selfId }: { classes: ClassRow[]; isSuper: boolean; selfId: string }) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Students");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Administration</h1>
          {!isSuper && <p className="text-sm text-slate-600">Manager view: you can see everything but changes are made by the super administrator.</p>}
        </div>
        <div className="flex gap-1 overflow-x-auto rounded-lg bg-slate-200 p-1">
          {TABS.map((t) => (
            <button key={t} onClick={() => setTab(t)} className={`whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium ${tab === t ? "bg-white shadow-sm" : "text-slate-600"}`}>
              {t}
            </button>
          ))}
        </div>
      </div>
      {tab === "Students" && <PeopleAdmin mode="students" classes={classes} isSuper={isSuper} selfId={selfId} />}
      {tab === "Staff" && <PeopleAdmin mode="staff" classes={classes} isSuper={isSuper} selfId={selfId} />}
      {tab === "Settings" && <SettingsAdmin isSuper={isSuper} />}
      {tab === "Audit log" && <AuditLog />}
    </div>
  );
}
