import { LoadingStatus } from "@/components/loading/LoadingStatus";
import { assistantPlaceholder, RecordingFrame } from "@/components/recordings/PastRecording/RecordingDetailView";
import { TranscriptSkeleton } from "@/components/recordings/PastRecording/TranscriptContent";
import { Skeleton } from "@/components/ui/skeleton";

/** A recording the dashboard data doesn't have yet, so not even its title is known. */
export function RecordingSkeleton() {
  return (
    <>
      <Skeleton className="mb-4 h-5 w-40" />
      <RecordingFrame
        tab="transcript"
        assistant={assistantPlaceholder}
        meta={
          <div className="flex flex-col gap-1 pb-3 wide-page:flex-row wide-page:flex-wrap wide-page:items-center wide-page:justify-between wide-page:gap-4 wide-page:border-b wide-page:border-border wide-page:p-6">
            <Skeleton className="h-7 w-48 wide-page:h-8" />
            <Skeleton className="h-4 w-64 max-w-full wide-page:h-5" />
          </div>
        }
        transcript={
          <div data-transcript-loading className="flex-1 p-3 wide-page:p-6">
            <LoadingStatus>Loading recording…</LoadingStatus>
            <TranscriptSkeleton />
          </div>
        }
      />
    </>
  );
}
