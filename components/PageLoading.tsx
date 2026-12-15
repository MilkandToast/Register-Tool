// Shown straight away while a page loads, so a tap always gives feedback.
// Mirrors the app frame: sidebar on computers, top bar and tab bar on phones.
export function PageLoading({ wide = false }: { wide?: boolean }) {
  return (
    <div className="flex min-h-full flex-col md:flex-row" aria-busy="true" aria-live="polite">
      <div className="hidden h-dvh w-60 shrink-0 bg-brand-900 md:block" />
      <div className="h-[60px] bg-brand-900 md:hidden" />
      <main className={`mx-auto w-full flex-1 space-y-4 px-4 pt-6 md:px-8 ${wide ? "max-w-6xl" : "max-w-3xl"}`}>
        <div className="h-7 w-48 animate-pulse rounded bg-slate-200" />
        <div className="h-32 animate-pulse rounded-xl bg-slate-200" />
        <div className="h-48 animate-pulse rounded-xl bg-slate-200" />
        <span className="sr-only">Loading...</span>
      </main>
      <div className="fixed inset-x-0 bottom-0 h-14 border-t border-border bg-white md:hidden" />
    </div>
  );
}
