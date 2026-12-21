import { Skeleton } from "@/components/ui/skeleton";

/** A list of rows still to be read, such as those of Trash or the Planner. */
export function SkeletonRows() {
  return (
    <div className="space-y-3">
      {[0, 1, 2].map((row) => (
        <div key={row} className="flex items-center gap-3 rounded-lg border border-border bg-card p-4 shadow-sm">
          <Skeleton className="h-10 w-10 shrink-0" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-4 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );
}
