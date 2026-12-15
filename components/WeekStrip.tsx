import { formatDate } from "@/lib/format";
import type { WeekDay, WeekTone } from "@/lib/week";

const TONE: Record<WeekTone, string> = {
  ok: "text-emerald-700",
  late: "text-amber-700",
  absent: "text-red-700",
  excused: "text-sky-700",
  none: "text-slate-400",
};
const DOT: Record<WeekTone, string> = {
  ok: "bg-emerald-600",
  late: "bg-amber-500",
  absent: "bg-red-600",
  excused: "bg-sky-600",
  none: "bg-slate-300",
};

// Monday to Friday at a glance. Every status is also written out, not only coloured.
export function WeekStrip({ days, today }: { days: WeekDay[]; today: string }) {
  return (
    <section aria-labelledby="week-title">
      <h2 id="week-title" className="mb-2 text-sm font-semibold text-slate-600">This week</h2>
      <ol className="grid grid-cols-5 gap-1.5">
        {days.map((d) => (
          <li
            key={d.day}
            title={formatDate(d.day)}
            className={`rounded-lg border bg-white px-1 py-2 text-center ${d.day === today ? "border-brand-600 ring-1 ring-brand-600" : "border-border"}`}
          >
            <span className="block text-xs font-semibold text-slate-700">{d.short}</span>
            <span aria-hidden className={`mx-auto my-1 block size-2 rounded-full ${DOT[d.tone]}`} />
            <span className={`block text-[11px] font-semibold leading-tight ${TONE[d.tone]}`}>
              <span className="sr-only">{formatDate(d.day)}: </span>
              {d.label}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
