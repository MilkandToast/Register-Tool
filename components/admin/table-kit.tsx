"use client";

import { useMemo, useState } from "react";

// Small shared pieces for the admin lists: filter chips with counts,
// sortable column headers and paging. Plain React, so they add little weight.

export function FilterChips<K extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { key: K; label: string; count?: number }[];
  value: K;
  onChange: (key: K) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          aria-pressed={value === o.key}
          onClick={() => onChange(o.key)}
          className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium ${
            value === o.key ? "border-brand-600 bg-brand-50 text-brand-700" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          }`}
        >
          {o.label}
          {o.count != null && <span className="tabular-nums text-slate-500">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

export type SortDir = "asc" | "desc";

export function SortHeader<K extends string>({
  label,
  sortKey,
  sort,
  onSort,
  className = "",
}: {
  label: string;
  sortKey: K;
  sort: { key: K; dir: SortDir };
  onSort: (key: K) => void;
  className?: string;
}) {
  const on = sort.key === sortKey;
  return (
    <th className={className} aria-sort={on ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" className="inline-flex items-center gap-1 uppercase hover:text-slate-900" onClick={() => onSort(sortKey)}>
        {label}
        <span aria-hidden="true" className={on ? "text-brand-600" : "text-slate-300"}>
          {on && sort.dir === "desc" ? "↓" : "↑"}
        </span>
      </button>
    </th>
  );
}

const PAGE_SIZE = 50;

// Sorts and pages a list. Changing the sort goes back to page 1.
export function useSortedPage<T, K extends string>(
  list: T[],
  valueOf: (item: T, key: K) => string | number,
  initial: K,
) {
  const [sort, setSort] = useState<{ key: K; dir: SortDir }>({ key: initial, dir: "asc" });
  const [page, setPage] = useState(0);
  const sorted = useMemo(() => {
    const out = [...list];
    out.sort((a, b) => {
      const x = valueOf(a, sort.key);
      const y = valueOf(b, sort.key);
      const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "en", { sensitivity: "base", numeric: true });
      return sort.dir === "asc" ? c : -c;
    });
    return out;
    // valueOf is a plain function from the caller; the list and sort decide the result
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, sort]);
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  return {
    sort,
    onSort: (key: K) => {
      setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" }));
      setPage(0);
    },
    rows: sorted.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE),
    total: sorted.length,
    page: current,
    pages,
    setPage,
    resetPage: () => setPage(0),
  };
}

export function Pager({ page, pages, total, onPage }: { page: number; pages: number; total: number; onPage: (p: number) => void }) {
  const from = total === 0 ? 0 : page * PAGE_SIZE + 1;
  const to = Math.min(total, (page + 1) * PAGE_SIZE);
  return (
    <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-2 text-sm text-slate-600">
      <span>{pages > 1 ? `${from}–${to} of ${total}` : `Showing all ${total}`}</span>
      {pages > 1 && (
        <span className="flex gap-2">
          <button type="button" className="btn-secondary min-h-9 px-3" disabled={page === 0} onClick={() => onPage(page - 1)}>Previous</button>
          <button type="button" className="btn-secondary min-h-9 px-3" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>Next</button>
        </span>
      )}
    </div>
  );
}

export const STATUS_LABEL = { pending: "Waiting", active: "Active", deactivated: "Deactivated" } as const;
export const STATUS_PILL = {
  pending: "bg-amber-100 text-amber-800",
  active: "bg-emerald-100 text-emerald-800",
  deactivated: "bg-slate-200 text-slate-700",
} as const;
