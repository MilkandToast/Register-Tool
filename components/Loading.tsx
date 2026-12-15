// Grey placeholder bars shown while data loads, so the page never looks stuck.
export function LoadingBlock({ rows = 3, label = "Loading..." }: { rows?: number; label?: string }) {
  return (
    <div className="space-y-2" aria-busy="true" aria-live="polite">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={`h-10 animate-pulse rounded-lg bg-slate-200/80 ${i === rows - 1 && rows > 1 ? "w-2/3" : ""}`} />
      ))}
      <span className="sr-only">{label}</span>
    </div>
  );
}
