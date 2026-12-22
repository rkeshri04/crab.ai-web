import { LoadingStatus } from "@/components/loading/LoadingStatus";
import { Skeleton } from "@/components/ui/skeleton";

interface TranscriptContentProps {
  transcript: string;
  loading: boolean;
}

/** Lines of different lengths, standing in for a transcript. */
export function TranscriptSkeleton() {
  return (
    <div className="space-y-4">
      {["w-full", "w-11/12", "w-full", "w-4/5", "w-2/3"].map((width, line) => (
        <Skeleton key={line} className={`h-5 ${width}`} />
      ))}
    </div>
  );
}

export function TranscriptContent({ transcript, loading }: TranscriptContentProps) {
  return (
    <div
      // The card around it is as tall as a full one while this is here.
      data-transcript-loading={loading || undefined}
      className="min-h-0 flex-1 overflow-y-auto p-3 wide-page:max-h-[calc(80vh-2px)] wide-page:p-6"
    >
      {loading ? (
        <>
          <LoadingStatus>Loading transcript...</LoadingStatus>
          <TranscriptSkeleton />
        </>
      ) : (
        <p className="text-foreground leading-relaxed text-lg whitespace-pre-line">{transcript}</p>
      )}
    </div>
  );
}
