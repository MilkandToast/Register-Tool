import Link from "next/link";
import { BackupReminder } from "@/components/admin/BackupReminder";
import { AppShell } from "@/components/AppShell";
import { Toaster } from "@/components/ui/sonner";
import type { Viewer } from "@/lib/session";

export const ADMIN_SECTIONS = [
  { slug: "students", label: "Students" },
  { slug: "interns", label: "Interns" },
  { slug: "reports", label: "Intern reports" },
  { slug: "staff", label: "Staff" },
  { slug: "settings", label: "Settings" },
  { slug: "audit", label: "Audit log" },
] as const;

export type AdminSection = (typeof ADMIN_SECTIONS)[number]["slug"];

// The frame of every admin page: heading and one link per section, so each
// section has its own address and only loads its own code.
export function AdminFrame({
  viewer,
  isSuper,
  section,
  children,
}: {
  viewer: Viewer;
  isSuper: boolean;
  section: AdminSection;
  children: React.ReactNode;
}) {
  return (
    <AppShell viewer={viewer} current="/admin/students" wide>
      <Toaster />
      <div className="space-y-4">
        {isSuper && <BackupReminder />}
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Administration</h1>
          {!isSuper && <p className="text-sm text-slate-600">Manager view: you can see everything, but changes are made by the super administrator.</p>}
        </div>
        <nav aria-label="Admin sections" className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
          <ul className="flex min-w-max gap-1 border-b border-slate-200">
            {ADMIN_SECTIONS.map((s) => {
              const on = s.slug === section;
              return (
                <li key={s.slug}>
                  <Link
                    href={`/admin/${s.slug}`}
                    aria-current={on ? "page" : undefined}
                    className={`-mb-px inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium whitespace-nowrap ${
                      on ? "border-brand-600 text-brand-700" : "border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900"
                    }`}
                  >
                    {s.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        {children}
      </div>
    </AppShell>
  );
}
