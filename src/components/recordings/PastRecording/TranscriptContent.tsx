import { useId, useImperativeHandle, useRef, useState, type Ref } from "react";
import { Flag, X } from "lucide-react";
import { LoadingStatus } from "@/components/loading/LoadingStatus";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDuration, NO_TRANSCRIPT } from "@/lib/dashboard";
import { marksByParagraph, paragraphAt, type TranscriptParagraph } from "@/lib/transcript";
import { cn } from "@/lib/utils";
import { TRANSCRIPT_TEXT, TranscriptParagraphView } from "./TranscriptParagraphView";

export interface TranscriptHandle {
  /** Scrolls to the paragraph being spoken at a time, focuses it and outlines it. */
  goTo: (atSeconds: number) => void;
}

interface TranscriptContentProps {
  ref?: Ref<TranscriptHandle>;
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

export function TranscriptContent({ ref, paragraphs, loading, marks = [], onRemoveMark, markError }: TranscriptContentProps) {
  const id = useId();
  const text = useRef<HTMLDivElement>(null);
  const paragraphRefs = useRef<(HTMLDivElement | null)[]>([]);
  /** Each mark's first button, where focus goes when the one before it is removed. */
  const markRefs = useRef(new Map<number, HTMLButtonElement>());
  const grouped = marksByParagraph(paragraphs, marks);
  // Outlined by hand: after a click or tap, browsers show no focus ring of their own.
  const [chosen, setChosen] = useState<number | null>(null);

  function goTo(atSeconds: number) {
    const index = paragraphAt(paragraphs, atSeconds);
    const paragraph = paragraphRefs.current[index];
    paragraph?.focus({ preventScroll: true });
    paragraph?.scrollIntoView({ block: "start" });
    // After the focus: leaving the paragraph chosen before clears the outline.
    setChosen(paragraphs[index]?.startTime ?? null);
  }

  useImperativeHandle(ref, () => ({ goTo }));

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
          className={cn(TRANSCRIPT_MEASURE, TRANSCRIPT_TEXT)}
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
            paragraphs.map((paragraph, index) => (
              <TranscriptParagraphView
                key={paragraph.startTime}
                ref={(element) => void (paragraphRefs.current[index] = element)}
                paragraph={paragraph}
                marks={grouped[index]}
                focusable
                chosen={chosen === paragraph.startTime}
                onBlur={() => setChosen(null)}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
}
