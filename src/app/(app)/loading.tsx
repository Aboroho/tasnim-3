export default function AppLoading() {
  return (
    <div className="space-y-3" aria-busy="true" aria-live="polite">
      <div className="space-y-1.5">
        <div className="h-5 w-40 animate-pulse rounded bg-slate-200" />
        <div className="h-3 w-64 animate-pulse rounded bg-slate-100" />
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="h-20 animate-pulse rounded-xl border border-slate-200 bg-white" />
        ))}
      </div>
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 p-3">
          <div className="h-8 w-full animate-pulse rounded-lg bg-slate-100" />
        </div>
        <div className="space-y-2 p-3">
          {Array.from({ length: 8 }).map((_, index) => (
            <div key={index} className="h-10 animate-pulse rounded bg-slate-50" />
          ))}
        </div>
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}
