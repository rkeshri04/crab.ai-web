import { PageFrame } from "@/components/layout/PageFrame";
import { LoadingStatus } from "@/components/loading/LoadingStatus";
import { SkeletonRows } from "@/components/loading/SkeletonRows";
import { TrashHeader } from "@/components/trash/TrashHeader";
import { Skeleton } from "@/components/ui/skeleton";

export default function TrashLoading() {
  return (
    // The place of "Empty Trash" is kept: on a phone it is a row of its own.
    <PageFrame className="max-w-4xl" header={<TrashHeader action={<Skeleton className="h-10 w-28" />} />}>
      <LoadingStatus>Loading Trash…</LoadingStatus>
      <SkeletonRows />
    </PageFrame>
  );
}
