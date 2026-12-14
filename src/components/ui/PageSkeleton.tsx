/**
 * Placeholder shown the instant a screen is opened, while its live figures
 * load from the office server. Matches the page layout (header, metric row,
 * main card) so nothing jumps when the data arrives.
 */
function Bar({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-md bg-line/70 ${className}`} />;
}

export function PageSkeleton({ metrics = 4, rows = 6 }: { metrics?: number; rows?: number }) {
  return (
    <div aria-busy="true" aria-live="polite" className="space-y-6">
      <span className="sr-only">Loading</span>
      <div className="space-y-2">
        <Bar className="h-7 w-64" />
        <Bar className="h-4 w-96 max-w-full" />
      </div>
      {metrics > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: metrics }, (_, i) => (
            <div key={i} className="rounded-xl2 border border-line bg-white p-5 shadow-card">
              <Bar className="h-3 w-24" />
              <Bar className="mt-3 h-7 w-32" />
            </div>
          ))}
        </div>
      )}
      <div className="rounded-xl2 border border-line bg-white p-5 shadow-card">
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
