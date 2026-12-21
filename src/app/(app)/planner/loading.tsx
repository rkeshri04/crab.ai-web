import { PageFrame } from "@/components/layout/PageFrame";
import { LoadingStatus } from "@/components/loading/LoadingStatus";
import { SkeletonRows } from "@/components/loading/SkeletonRows";
import { PlannerHeader } from "@/components/planner/PlannerHeader";
import { Skeleton } from "@/components/ui/skeleton";

export default function PlannerLoading() {
  return (
    <PageFrame
      className="max-w-5xl"
      header={
        <PlannerHeader
          // On a phone these are a row of their own, so their place is kept.
          actions={
            <>
              <Skeleton className="h-10 min-w-0 flex-1 sm:w-52 sm:flex-none" />
              <Skeleton className="h-10 w-24 sm:w-48" />
              <Skeleton className="h-10 w-20" />
            </>
          }
        />
      }
    >
      <LoadingStatus>Loading your Planner…</LoadingStatus>
      <SkeletonRows />
    </PageFrame>
  );
}
