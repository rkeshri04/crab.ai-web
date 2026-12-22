import { LoadingStatus } from "@/components/loading/LoadingStatus";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

interface TranscriptContentProps {
  transcript: string;
  loading: boolean;
}

/** About 75 characters a line, centred: longer lines are hard to read. The size is here because `ch` depends on it. */
const TRANSCRIPT_MEASURE = "mx-auto max-w-[75ch] text-lg";

/** Lines of different lengths, standing in for a transcript. */
export function TranscriptSkeleton() {
  return (
    <div className={cn(TRANSCRIPT_MEASURE, "space-y-4")}>
      {["w-full", "w-11/12", "w-full", "w-4/5", "w-2/3"].map((width, line) => (
        <Skeleton key={line} className={`h-5 ${width}`} />
      ))}
    </div>
  );
}

export function TranscriptContent({ transcript, loading }: TranscriptContentProps) {
  return (
    <div
      data-transcript-loading={loading || undefined}
      className="min-h-0 flex-1 overflow-y-auto p-3 wide-page:p-6"
    >
      {loading ? (
        <>
          <LoadingStatus>Loading transcript...</LoadingStatus>
          <TranscriptSkeleton />
        </>
      ) : (
        <p className={cn(TRANSCRIPT_MEASURE, "text-foreground leading-relaxed whitespace-pre-line")}>{transcript}</p>
      )}
    </div>
  );
}
