import { LoadingStatus } from "@/components/loading/LoadingStatus";
import { AIAssistant } from "@/components/recordings/PastRecording/AIAssistant";
import { RecordingFrame } from "@/components/recordings/PastRecording/RecordingDetailView";
import { TranscriptSkeleton } from "@/components/recordings/PastRecording/TranscriptContent";
import { Skeleton } from "@/components/ui/skeleton";

const noop = () => {};

/** A recording the dashboard data doesn't have yet, so not even its title is known. */
export function RecordingSkeleton() {
  return (
    <>
      <Skeleton className="mb-4 h-5 w-40" />
      <RecordingFrame
        loading
        assistant={<AIAssistant loading chatHistory={[]} aiLoading={false} aiError={null} chatInput="" setChatInput={noop} handleSend={noop} />}
      >
        <LoadingStatus>Loading recording…</LoadingStatus>
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border p-6">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-5 w-64 max-w-full" />
        </div>
        <div className="flex-1 p-6">
          <TranscriptSkeleton />
        </div>
      </RecordingFrame>
    </>
  );
}
