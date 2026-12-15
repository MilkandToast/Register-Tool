import Link from "next/link";
import { NavIcon as Icon, type IconName } from "./NavIcons";

// Server-rendered on purpose: the menu adds no JavaScript to any page,
// including the sign screens. Each page tells the shell which link is current.

export interface NavItem {
  href: string;
  label: string;
  short: string; // label under the icon in the phone tab bar
  icon: Exclude<IconName, "logout">;
}

// Desktop: links down the sidebar.
export function SideNav({ items, current }: { items: NavItem[]; current?: string }) {
  return (
    <nav aria-label="Main" className="flex flex-col gap-1">
      {items.map((item) => {
        const on = item.href === current;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={on ? "page" : undefined}
            className={`flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium outline-none hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-white/60 ${on ? "bg-white/15 text-white" : "text-brand-100"}`}
          >
            <Icon name={item.icon} className="size-4 shrink-0" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

// Phones: a tab bar fixed to the bottom of the screen, within thumb reach.
export function TabBar({ items, current }: { items: NavItem[]; current?: string }) {
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
      <ul className="mx-auto flex max-w-md">
        {items.map((item) => {
            const on = item.href === current;
          return (
            <li key={item.href} className="flex-1">
              <Link
                href={item.href}
                aria-current={on ? "page" : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold outline-none focus-visible:bg-accent ${on ? "text-brand-600" : "text-slate-500"}`}
              >
                <Icon name={item.icon} strokeWidth={on ? 2.4 : 2} />
                {item.short}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
