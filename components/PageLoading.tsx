// Shown straight away while a page loads, so a tap always gives feedback.
export function PageLoading({ wide = false }: { wide?: boolean }) {
  return (
    <div className="flex min-h-full flex-col" aria-busy="true" aria-live="polite">
      <div className="h-[52px] bg-brand-900" />
      <main className={`mx-auto w-full flex-1 space-y-4 px-4 py-6 ${wide ? "max-w-6xl" : "max-w-3xl"}`}>
        <div className="h-7 w-48 animate-pulse rounded bg-slate-200" />
        <div className="h-32 animate-pulse rounded-xl bg-slate-200" />
        <div className="h-48 animate-pulse rounded-xl bg-slate-200" />
        <span className="sr-only">Loading...</span>
      </main>
    </div>
  );
}
