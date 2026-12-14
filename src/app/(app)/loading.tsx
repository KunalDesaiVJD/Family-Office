import { PageSkeleton } from "@/components/ui";

// Shown at once on every tab click (and prefetched with each sidebar link),
// so the screen changes immediately while live data loads from the office PC.
export default function Loading() {
  return <PageSkeleton />;
}
