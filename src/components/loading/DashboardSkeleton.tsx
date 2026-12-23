import { PageFrame } from "@/components/layout/PageFrame";
import { LoadingStatus } from "@/components/loading/LoadingStatus";
import { Skeleton } from "@/components/ui/skeleton";

/** A folder the dashboard data doesn't have yet, in the shape of Dashboard. */
export function DashboardSkeleton() {
  return (
    <PageFrame
      className="max-w-6xl"
      header={
        <>
          <Skeleton className="mb-4 h-5 w-40" />
          <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <Skeleton className="h-9 w-56" />
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Skeleton className="h-10 w-10" />
              <Skeleton className="h-10 w-32" />
              <Skeleton className="h-11 w-40" />
            </div>
          </div>
        </>
      }
    >
      <LoadingStatus>Loading folder…</LoadingStatus>
      <Skeleton className="mb-3 h-7 w-24" />
      <div className="mb-8 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
        {[0, 1].map((card) => (
          <Skeleton key={card} className="h-[70px] rounded-lg" />
        ))}
      </div>
      <Skeleton className="mb-3 h-7 w-32" />
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((card) => (
          <Skeleton key={card} className="h-48 rounded-lg" />
        ))}
      </div>
    </PageFrame>
  );
}
