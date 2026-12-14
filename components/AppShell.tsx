import Link from "next/link";
import type { Viewer } from "@/lib/session";
import { IdleLogout } from "./IdleLogout";

interface NavItem {
  href: string;
  label: string;
}

export function navFor(viewer: Viewer): NavItem[] {
  const items: NavItem[] = [];
  const r = viewer.roles;
  if (viewer.profile?.participant_type === "intern") items.push({ href: "/intern", label: "Attendance" });
  else if (r.includes("student")) items.push({ href: "/student", label: "Register" });
  if (r.includes("facilitator") || r.includes("super_admin") || r.includes("manager")) {
    items.push({ href: "/staff", label: "Live register" });
    items.push({ href: "/staff/history", label: "History" });
  }
  if (r.includes("super_admin") || r.includes("manager")) {
    items.push({ href: "/admin", label: "Admin" });
  }
  return items;
}

export function AppShell({
  viewer,
  children,
  wide = false,
}: {
  viewer: Viewer;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const name = viewer.profile
    ? `${viewer.profile.first_name} ${viewer.profile.surname}`.trim() || viewer.email
    : viewer.email;
  return (
    <div className="flex min-h-full flex-col">
      <IdleLogout />
      <header className="bg-brand-900 text-white">
        <div className={`mx-auto flex items-center justify-between gap-4 px-4 py-3 ${wide ? "max-w-6xl" : "max-w-3xl"}`}>
          <Link href="/" className="font-semibold tracking-tight">
            TCM <span className="font-normal text-brand-100">Attendance</span>
          </Link>
          <div className="flex items-center gap-3 text-sm">
            <span className="hidden text-brand-100 sm:inline">{name}</span>
            <form action="/auth/signout" method="post">
              <button className="rounded-md border border-white/30 px-3 py-1.5 hover:bg-white/10">Log out</button>
            </form>
          </div>
        </div>
        {navFor(viewer).length > 0 && (
          <nav className={`mx-auto flex gap-1 overflow-x-auto px-4 pb-2 text-sm ${wide ? "max-w-6xl" : "max-w-3xl"}`}>
            {navFor(viewer).map((item) => (
              <Link key={item.href} href={item.href} className="whitespace-nowrap rounded-md px-3 py-1.5 text-brand-100 hover:bg-white/10 hover:text-white">
                {item.label}
              </Link>
            ))}
            <Link href="/profile" className="whitespace-nowrap rounded-md px-3 py-1.5 text-brand-100 hover:bg-white/10 hover:text-white">
              Profile
            </Link>
          </nav>
        )}
      </header>
      <main className={`mx-auto w-full flex-1 px-4 py-6 ${wide ? "max-w-6xl" : "max-w-3xl"}`}>{children}</main>
    </div>
  );
}

export function AuthCard({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-brand-600 text-lg font-bold text-white">TCM</div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
        </div>
        <div className="card">{children}</div>
      </div>
    </main>
  );
}
