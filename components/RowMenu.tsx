"use client";

import { ROW_MENU_BUTTON } from "@/components/row-menu-style";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export interface RowAction {
  label: string;
  onSelect: () => void;
  danger?: boolean;
}

// The "···" menu on a register row. Loaded lazily, so the page shows a plain
// button until this file arrives.
export default function RowMenu({ label, actions }: { label: string; actions: RowAction[] }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={ROW_MENU_BUTTON} aria-label={label}>
        <span aria-hidden="true">···</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48 bg-white shadow-lg">
        {actions.map((a) => (
          <DropdownMenuItem key={a.label} variant={a.danger ? "destructive" : "default"} className="min-h-11 px-3 text-base sm:min-h-9 sm:text-sm" onClick={a.onSelect}>
            {a.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
