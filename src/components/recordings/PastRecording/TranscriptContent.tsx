import { useId, useRef, useState } from "react";
import { Flag, X } from "lucide-react";
import { LoadingStatus } from "@/components/loading/LoadingStatus";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDuration, NO_TRANSCRIPT } from "@/lib/dashboard";
import { marksByParagraph, type TranscriptParagraph } from "@/lib/transcript";
import { cn } from "@/lib/utils";

interface TranscriptContentProps {
  paragraphs: TranscriptParagraph[];
  loading: boolean;
  /** Marked moments, in seconds into the recording, earliest first. */
  marks?: number[];
  onRemoveMark?: (atSeconds: number) => void;
  /** Why the last removal failed. */
  markError?: string | null;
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

export function TranscriptContent({ paragraphs, loading, marks = [], onRemoveMark, markError }: TranscriptContentProps) {
  const id = useId();
  const text = useRef<HTMLDivElement>(null);
  const paragraphRefs = useRef<(HTMLDivElement | null)[]>([]);
  /** Each mark's first button, where focus goes when the one before it is removed. */
  const markRefs = useRef(new Map<number, HTMLButtonElement>());
  const grouped = marksByParagraph(paragraphs, marks);
  // Outlined by hand: after a click or tap, browsers show no focus ring of their own.
  const [chosen, setChosen] = useState<number | null>(null);

  function goTo(atSeconds: number) {
    const index = grouped.findIndex((group) => group.includes(atSeconds));
    const paragraph = paragraphRefs.current[index];
    paragraph?.focus({ preventScroll: true });
    paragraph?.scrollIntoView({ block: "start" });
    // After the focus: leaving the paragraph chosen before clears the outline.
    setChosen(paragraphs[index]?.startTime ?? null);
  }

  function remove(index: number) {
    // Moved first: the button that has focus is about to go.
    const next = markRefs.current.get(marks[index + 1]);
    if (next) next.focus();
    else text.current?.focus({ preventScroll: true });
    onRemoveMark?.(marks[index]);
  }

  const markRef = (atSeconds: number) => (button: HTMLButtonElement | null) => {
    if (!button) return;
    markRefs.current.set(atSeconds, button);
    return () => void markRefs.current.delete(atSeconds);
  };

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
        <div
          ref={text}
          tabIndex={-1}
          role="group"
          aria-label="Transcript text"
          className={cn(TRANSCRIPT_MEASURE, "space-y-6 text-foreground leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]")}
        >
          {marks.length > 0 && (
            <div className="select-none space-y-2 whitespace-normal text-sm">
              <h2 id={`${id}-marks`} className="font-medium">
                Marked moments
              </h2>
              <ul aria-labelledby={`${id}-marks`} className="flex flex-wrap gap-2">
                {marks.map((atSeconds, index) => {
                  const time = formatDuration(atSeconds);
                  return (
                    <li key={atSeconds} className="flex items-center rounded-full border border-border bg-card tabular-nums">
                      {paragraphs.length > 0 ? (
                        <Button
                          ref={markRef(atSeconds)}
                          variant="ghost"
                          size="sm"
                          aria-label={`Go to mark at ${time}`}
                          onClick={() => goTo(atSeconds)}
                          className="rounded-full pr-2"
                        >
                          <Flag aria-hidden />
                          {time}
                        </Button>
                      ) : (
                        <span className="flex items-center gap-2 pl-3 pr-2">
                          <Flag aria-hidden className="size-4" />
                          {time}
                        </span>
                      )}
                      <Button
                        ref={paragraphs.length > 0 ? undefined : markRef(atSeconds)}
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove mark at ${time}`}
                        title="Remove mark"
                        onClick={() => remove(index)}
                        className="size-9 rounded-full text-muted-foreground"
                      >
                        <X aria-hidden />
                      </Button>
                    </li>
                  );
                })}
              </ul>
              {markError && (
                <p role="alert" className="text-destructive">
                  {markError}
                </p>
              )}
            </div>
          )}
          {paragraphs.length === 0 ? (
            <p>{NO_TRANSCRIPT}</p>
          ) : (
            paragraphs.map(({ startTime, text }, index) => {
              const marked = grouped[index];
              const timeId = `${id}-time-${startTime}`;
              const marksId = `${id}-marked-${startTime}`;
              return (
                <div
                  key={startTime}
                  ref={(paragraph) => void (paragraphRefs.current[index] = paragraph)}
                  // Focusable only to be jumped to from the marks above.
                  {...(marked.length > 0 && { tabIndex: -1, role: "group", "aria-labelledby": `${timeId} ${marksId}` })}
                  onBlur={() => setChosen(null)}
                  className={cn(
                    marked.length > 0 && "flex scroll-mt-3 flex-wrap items-center gap-x-3 rounded-md",
                    chosen === startTime && "outline outline-2 outline-offset-4 outline-ring",
                  )}
                >
                  {/* Left out of copied text, but still read by screen readers. */}
                  <time id={timeId} dateTime={`PT${startTime}S`} className="block select-none text-sm tabular-nums text-muted-foreground">
                    {formatDuration(startTime)}
                  </time>
                  {marked.length > 0 && (
                    <span id={marksId} className="flex select-none flex-wrap gap-x-3 text-sm font-medium tabular-nums text-primary">
                      {marked.map((atSeconds) => (
                        <span key={atSeconds} className="flex items-center gap-1">
                          <Flag aria-hidden className="size-3.5" />
                          <span className="sr-only">Marked at </span>
                          {formatDuration(atSeconds)}
                        </span>
                      ))}
                    </span>
                  )}
                  <p className="w-full">{text}</p>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
