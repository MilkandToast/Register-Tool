// The card at the top of the sign screens that says, in words, where the
// person stands today. Server-rendered: no JavaScript.
const TONES = {
  green: { card: "border-emerald-200 bg-emerald-50", kicker: "text-emerald-700" },
  open: { card: "border-border bg-white", kicker: "text-emerald-700" },
  blue: { card: "border-border bg-white", kicker: "text-brand-600" },
  amber: { card: "border-amber-200 bg-amber-50", kicker: "text-amber-800" },
  red: { card: "border-red-200 bg-red-50", kicker: "text-red-700" },
  grey: { card: "border-border bg-white", kicker: "text-slate-500" },
} as const;

export function StatusCard({
  tone,
  kicker,
  title,
  children,
}: {
  tone: keyof typeof TONES;
  kicker: string;
  title: string;
  children?: React.ReactNode;
}) {
  const t = TONES[tone];
  return (
    <div className={`rounded-xl border p-5 shadow-xs ${t.card}`} role="status">
      <p className={`text-sm font-semibold ${t.kicker}`}>{kicker}</p>
      <p className="mt-0.5 text-xl font-semibold tracking-tight text-slate-900">{title}</p>
      {children && <div className="mt-1 text-sm text-slate-600">{children}</div>}
    </div>
  );
}
