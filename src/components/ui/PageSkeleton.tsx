/**
 * Placeholder shown the instant a screen is opened, while its live figures
 * load from the office server. Matches the page layout (header, metric row,
 * main card) so nothing jumps when the data arrives.
 */
function Bar({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-full bg-slate-900/[0.06] ${className}`} />;
}

export function PageSkeleton({ metrics = 4, rows = 6 }: { metrics?: number; rows?: number }) {
  return (
    <div aria-busy="true" aria-live="polite" className="space-y-8">
      <span className="sr-only">Loading</span>
      <div className="space-y-2">
        <Bar className="h-9 w-72 max-w-full" />
        <Bar className="h-4 w-96 max-w-full" />
      </div>
      {metrics > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          {Array.from({ length: metrics }, (_, i) => (
            <div key={i} className="rounded-[18px] bg-white p-4 shadow-card sm:rounded-xl2 sm:p-6">
              <Bar className="h-3 w-24" />
              <Bar className="mt-3 h-7 w-32" />
            </div>
          ))}
        </div>
      )}
      <div className="rounded-xl2 bg-white p-5 shadow-card sm:p-7">
        <Bar className="h-5 w-48" />
        <div className="mt-5 space-y-3">
          {Array.from({ length: rows }, (_, i) => (
            <Bar key={i} className="h-4 w-full" />
          ))}
        </div>
      </div>
    </div>
  );
}
