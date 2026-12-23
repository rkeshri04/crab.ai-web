import { LoadingStatus } from "@/components/loading/LoadingStatus";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDuration, NO_TRANSCRIPT } from "@/lib/dashboard";
import type { TranscriptParagraph } from "@/lib/transcript";
import { cn } from "@/lib/utils";

interface TranscriptContentProps {
  paragraphs: TranscriptParagraph[];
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

export function TranscriptContent({ paragraphs, loading }: TranscriptContentProps) {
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
        <div className={cn(TRANSCRIPT_MEASURE, "space-y-6 text-foreground leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]")}>
          {paragraphs.length === 0 ? (
            <p>{NO_TRANSCRIPT}</p>
          ) : (
            paragraphs.map(({ startTime, text }) => (
              <div key={startTime}>
                {/* Left out of copied text, but still read by screen readers. */}
                <time dateTime={`PT${startTime}S`} className="block select-none text-sm tabular-nums text-muted-foreground">
                  {formatDuration(startTime)}
                </time>
                <p>{text}</p>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
