"use client";

import { useState } from "react";
import { AuditLog } from "@/components/admin/AuditLog";
import { BackupReminder } from "@/components/admin/BackupReminder";
import { InternReports } from "@/components/admin/InternReports";
import { InternsAdmin } from "@/components/admin/InternsAdmin";
import { PeopleAdmin } from "@/components/admin/PeopleAdmin";
import { SettingsAdmin } from "@/components/admin/SettingsAdmin";
import { StorageMeter } from "@/components/admin/StorageMeter";
import type { ClassRow } from "@/lib/types";

const TABS = ["Students", "Interns", "Intern reports", "Staff", "Settings", "Audit log"] as const;

export function AdminPanel({ classes, isSuper, selfId }: { classes: ClassRow[]; isSuper: boolean; selfId: string }) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Students");
  const [opened, setOpened] = useState<Set<string>>(() => new Set(["Students"]));
  const select = (t: (typeof TABS)[number]) => {
    setTab(t);
    setOpened((prev) => (prev.has(t) ? prev : new Set(prev).add(t)));
  };
  return (
    <div className="space-y-4">
      {isSuper && <BackupReminder />}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Administration</h1>
          {!isSuper && <p className="text-sm text-slate-600">Manager view: you can see everything but changes are made by the super administrator.</p>}
        </div>
        <div className="flex gap-1 overflow-x-auto rounded-lg bg-slate-200 p-1">
          {TABS.map((t) => (
            <button key={t} onClick={() => select(t)} className={`whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium ${tab === t ? "bg-white shadow-sm" : "text-slate-600"}`}>
              {t}
            </button>
          ))}
        </div>
      </div>
      {/* Tabs stay mounted once opened, so switching back is instant. */}
      {TABS.filter((t) => opened.has(t)).map((t) => (
        <div key={t} hidden={tab !== t}>
          {t === "Students" && <PeopleAdmin mode="students" classes={classes} isSuper={isSuper} selfId={selfId} />}
          {t === "Interns" && <InternsAdmin isSuper={isSuper} />}
          {t === "Intern reports" && <InternReports isSuper={isSuper} />}
          {t === "Staff" && <PeopleAdmin mode="staff" classes={classes} isSuper={isSuper} selfId={selfId} />}
          {t === "Settings" && (
            <div className="space-y-4">
              <StorageMeter />
              <SettingsAdmin isSuper={isSuper} />
            </div>
          )}
          {t === "Audit log" && <AuditLog />}
        </div>
      ))}
    </div>
  );
}
