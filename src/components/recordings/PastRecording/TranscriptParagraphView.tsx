import { useId, type Ref } from "react";
import { Flag } from "lucide-react";
import { formatDuration } from "@/lib/dashboard";
import type { TranscriptParagraph } from "@/lib/transcript";
import { cn } from "@/lib/utils";

/** How a transcript's text is set, for what holds its paragraphs. */
export const TRANSCRIPT_TEXT = "space-y-6 text-foreground leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]";

interface TranscriptParagraphViewProps {
  ref?: Ref<HTMLDivElement>;
  paragraph: TranscriptParagraph;
  /** The marked moments in it, in seconds into the recording. */
  marks?: number[];
  /** Whether it can be gone to, and so take the focus. */
  focusable?: boolean;
  /** Outlined, as the one just gone to. */
  chosen?: boolean;
  onBlur?: () => void;
}

/** One paragraph of a transcript, under the time it was spoken. */
export function TranscriptParagraphView({ ref, paragraph: { startTime, text }, marks = [], focusable, chosen, onBlur }: TranscriptParagraphViewProps) {
  const id = useId();
  const marked = marks.length > 0;

  return (
    <div
      ref={ref}
      tabIndex={focusable ? -1 : undefined}
      {...((focusable || chosen) && { role: "group", "aria-labelledby": marked ? `${id}-time ${id}-marks` : `${id}-time` })}
      aria-current={chosen || undefined}
      onBlur={onBlur}
      className={cn(
        focusable && "scroll-mt-3",
        (focusable || chosen) && "rounded-md",
        marked && "flex flex-wrap items-center gap-x-3",
        chosen && "outline outline-2 outline-offset-4 outline-ring",
      )}
    >
      {/* Left out of copied text, but still read by screen readers. */}
      <time id={`${id}-time`} dateTime={`PT${startTime}S`} className="block select-none text-sm tabular-nums text-muted-foreground">
        {formatDuration(startTime)}
      </time>
      {marked && (
        <span id={`${id}-marks`} className="flex select-none flex-wrap gap-x-3 text-sm font-medium tabular-nums text-primary">
          {marks.map((atSeconds) => (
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
}
