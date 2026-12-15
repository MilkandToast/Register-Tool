import Link from "next/link";
import type { Viewer } from "@/lib/session";
import { SideNav, TabBar, type NavItem } from "./AppNav";
import { NavIcon } from "./NavIcons";
import { IdleLogout } from "./IdleLogout";

export function navFor(viewer: Viewer): NavItem[] {
  const items: NavItem[] = [];
  const r = viewer.roles;
  const staff = r.includes("facilitator") || r.includes("super_admin") || r.includes("manager");
  // a learner's own history; named "My history" when the staff History is also in the menu
  const mine = { label: "My history", short: staff ? "Mine" : "History", icon: "history" } as const;
  if (viewer.profile?.participant_type === "intern") {
    items.push({ href: "/intern", label: "Attendance", short: "Today", icon: "attendance" });
    items.push({ href: "/intern/history", ...mine });
  } else if (r.includes("student")) {
    items.push({ href: "/student", label: "Register", short: "Register", icon: "register" });
    items.push({ href: "/student/history", ...mine });
  }
  if (staff) {
    items.push({ href: "/staff", label: "Live register", short: "Live", icon: "live" });
    items.push({ href: "/staff/history", label: "History", short: "History", icon: "history" });
  }
  if (r.includes("super_admin") || r.includes("manager")) {
    items.push({ href: "/admin/students", label: "Admin", short: "Admin", icon: "admin" });
  }
  items.push({ href: "/profile", label: "Profile", short: "Profile", icon: "profile" });
  return items;
}

function displayName(viewer: Viewer) {
  return viewer.profile ? `${viewer.profile.first_name} ${viewer.profile.surname}`.trim() || viewer.email : viewer.email;
}

function Brand() {
  return (
    <Link href="/" className="font-semibold tracking-tight text-white">
      TCM <span className="font-normal text-brand-100">Attendance</span>
    </Link>
  );
}

function LogoutButton({ className, label = true }: { className: string; label?: boolean }) {
  return (
    <form action="/auth/signout" method="post">
      <button className={className} aria-label="Log out">
        <NavIcon name="logout" className="size-4" />
        {label && "Log out"}
      </button>
    </form>
  );
}

// Page frame: a sidebar on computers, a slim top bar plus a bottom tab bar on phones.
export function AppShell({
  viewer,
  current,
  children,
  wide = false,
}: {
  viewer: Viewer;
  current?: string; // href of the menu item to highlight
  children: React.ReactNode;
  wide?: boolean;
}) {
  const items = navFor(viewer);
  const name = displayName(viewer);
  return (
    <div className="flex min-h-full flex-col md:flex-row">
      <IdleLogout />
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-6 bg-brand-900 px-3 py-4 md:flex">
        <div className="px-3 pt-1">
          <Brand />
        </div>
        <SideNav items={items} current={current} />
        <div className="mt-auto border-t border-white/15 px-2 pt-3 text-sm">
          <p className="truncate font-medium text-white" title={name}>{name}</p>
          <LogoutButton className="mt-2 flex min-h-10 w-full items-center gap-2 rounded-lg px-1 text-brand-100 outline-none hover:text-white focus-visible:ring-2 focus-visible:ring-white/60" />
        </div>
      </aside>
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 bg-brand-900 px-4 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] text-white md:hidden">
        <Brand />
        <div className="flex min-w-0 items-center gap-1 text-sm">
          <span className="truncate text-brand-100">{viewer.profile?.first_name || ""}</span>
          <LogoutButton label={false} className="flex size-11 items-center justify-center rounded-lg text-brand-100 outline-none hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-white/60" />
        </div>
      </header>
      <main className={`mx-auto w-full min-w-0 flex-1 px-4 pt-6 pb-24 md:px-8 md:pb-10 ${wide ? "max-w-6xl" : "max-w-3xl"}`}>{children}</main>
      <TabBar items={items} current={current} />
    </div>
  );
}
