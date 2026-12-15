import { formatDate } from "@/lib/format";

export interface HistoryItem {
  key: string;
  day: string;
  detail: string; // time signed, session name or a note
  pill: React.ReactNode;
}

// Totals on top, then one row per day. Server-rendered.
export function HistoryList({ totals, items, note }: { totals: { label: string; value: number; tone?: string }[]; items: HistoryItem[]; note?: string }) {
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {totals.map((t) => (
          <div key={t.label} className="card p-4">
            <dt className="text-sm text-slate-600">{t.label}</dt>
            <dd className={`text-2xl font-semibold tabular-nums ${t.tone ?? "text-slate-900"}`}>{t.value}</dd>
          </div>
        ))}
      </dl>
      {items.length === 0 ? (
        <p className="card text-sm text-slate-600">Nothing recorded yet.</p>
      ) : (
        <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-border bg-white">
          {items.map((i) => (
            <li key={i.key} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="font-medium">{formatDate(i.day)}</p>
                {i.detail && <p className="truncate text-sm text-slate-500">{i.detail}</p>}
              </div>
              {i.pill}
            </li>
          ))}
        </ul>
      )}
      {note && <p className="text-xs text-slate-500">{note}</p>}
    </div>
  );
}
