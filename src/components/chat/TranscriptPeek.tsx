import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, type RefObject } from "react";
import { X } from "lucide-react";
import { AppLink } from "@/components/layout/AppLink";
import { LoadingStatus } from "@/components/loading/LoadingStatus";
import { TranscriptSkeleton } from "@/components/recordings/PastRecording/TranscriptContent";
import { TRANSCRIPT_TEXT, TranscriptParagraphView } from "@/components/recordings/PastRecording/TranscriptParagraphView";
import { Button } from "@/components/ui/button";
import type { PeekSource } from "@/context/TranscriptPeekContext";
import { placePeek } from "@/lib/chat/peek-position";
import { NO_TRANSCRIPT } from "@/lib/dashboard";
import { recordingHref } from "@/lib/routes";
import { marksByParagraph, paragraphAt, type TranscriptParagraph } from "@/lib/transcript";
import { cn } from "@/lib/utils";

export type PeekTranscript =
  | { status: "loading" }
  | { status: "failed"; error: string }
  | { status: "ready"; title: string; paragraphs: TranscriptParagraph[]; marks: number[] };

interface TranscriptPeekProps {
  ref: RefObject<HTMLDivElement | null>;
  /** The citation it belongs to. */
  source: PeekSource;
  /** Opened to stay, and so a dialog with the focus. Otherwise a preview, which goes with the pointer. */
  pinned: boolean;
  transcript: PeekTranscript;
  /** How long a preview outlives the pointer leaving it. */
  leaveAfterMs: number;
  onPin: () => void;
  onRetry: () => void;
  onClose: () => void;
}

/** Kept above the cited paragraph, for its outline. */
const ABOVE_CITED_PX = 12;

const px = (value: number | null) => (value === null ? "auto" : `${value}px`);

/** A cited lecture's transcript in a small box beside its citation, open at the moment it cites. The chat behind it stays usable. */
export function TranscriptPeek({ ref, source, pinned, transcript, leaveAfterMs, onPin, onRetry, onClose }: TranscriptPeekProps) {
  const titleId = useId();
  const text = useRef<HTMLDivElement>(null);
  const cited = useRef<HTMLDivElement>(null);
  const ready = transcript.status === "ready";
  const title = ready ? transcript.title : source.title;
  const citedIndex = ready && source.atSeconds !== undefined ? paragraphAt(transcript.paragraphs, source.atSeconds) : -1;
  const marks = ready ? marksByParagraph(transcript.paragraphs, transcript.marks) : [];

  useKeptBeside(ref, source.id);
  // After the box is shown, as nothing in it has a place before. Only the text is scrolled: scrollIntoView() could move the chat.
  useLayoutEffect(() => {
    if (!ready || !text.current || !cited.current) return;
    text.current.scrollTop += cited.current.getBoundingClientRect().top - text.current.getBoundingClientRect().top - ABOVE_CITED_PX;
  }, [ready]);
  useDismissal(ref, source.id, pinned, leaveAfterMs, onClose);

  useLayoutEffect(() => {
    if (pinned && !ref.current?.contains(document.activeElement)) ref.current?.focus({ preventScroll: true });
  }, [ref, pinned]);

  return (
    <div
      ref={ref}
      // Above everything without a portal. Closing is ours: "auto" would close it under a click on its own citation.
      popover="manual"
      tabIndex={-1}
      role={pinned ? "dialog" : "group"}
      aria-labelledby={titleId}
      onFocus={onPin}
      className="inset-auto m-0 flex flex-col overflow-hidden rounded-xl border border-border bg-popover p-0 text-popover-foreground shadow-lg focus:outline-none dark:border-input"
    >
      <header className="flex shrink-0 items-center gap-2 border-b border-border py-1.5 pl-3 pr-1.5">
        <h2 id={titleId} title={title} className="min-w-0 flex-1 truncate text-sm font-semibold">
          {title}
        </h2>
        <Button asChild variant="link" size="sm" className="shrink-0 px-2">
          <AppLink href={recordingHref(source.recordingId, source.atSeconds)}>Open lecture</AppLink>
        </Button>
        <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose} className="size-9 shrink-0">
          <X aria-hidden />
        </Button>
      </header>
      <div
        ref={text}
        // Focusable, so that the keyboard can scroll it.
        tabIndex={0}
        role="region"
        aria-label="Transcript"
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        {transcript.status === "loading" && (
          <>
            <LoadingStatus>Loading transcript...</LoadingStatus>
            <TranscriptSkeleton />
          </>
        )}
        {transcript.status === "failed" && (
          <div className="space-y-2 text-sm">
            <p role="alert" className="text-destructive">
              {transcript.error}
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                // The button goes away while the transcript is read.
                ref.current?.focus({ preventScroll: true });
                onRetry();
              }}
            >
              Retry
            </Button>
          </div>
        )}
        {transcript.status === "ready" && (
          <div className={cn(TRANSCRIPT_TEXT, "text-lg")}>
            {transcript.paragraphs.length === 0 ? (
              <p>{NO_TRANSCRIPT}</p>
            ) : (
              transcript.paragraphs.map((paragraph, index) => (
                <TranscriptParagraphView
                  key={paragraph.startTime}
                  ref={index === citedIndex ? cited : undefined}
                  paragraph={paragraph}
                  marks={marks[index]}
                  chosen={index === citedIndex}
                />
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Shows the box beside its citation, and moves it along as the chat scrolls, grows or is resized. */
function useKeptBeside(ref: RefObject<HTMLDivElement | null>, citationId: string) {
  useLayoutEffect(() => {
    const box = ref.current!;
    const place = () => {
      // Looked up each time: an answer is rendered anew once it is whole.
      const citation = document.getElementById(citationId);
      if (!citation) return;
      const viewport = { width: document.documentElement.clientWidth, height: window.innerHeight };
      const { left, width, maxHeight, top, bottom } = placePeek(citation.getBoundingClientRect(), viewport);
      Object.assign(box.style, { left: px(left), width: px(width), maxHeight: px(maxHeight), top: px(top), bottom: px(bottom) });
    };
    const onScroll = (event: Event) => {
      if (!box.contains(event.target as Node)) place();
    };

    place();
    box.showPopover();

    const resized = new ResizeObserver(place);
    const scroller = document.getElementById(citationId)?.closest("[data-chat-scroll]");
    for (const element of [scroller, scroller?.firstElementChild]) if (element) resized.observe(element);
    window.addEventListener("resize", place);
    // Capturing, as scrolling an element doesn't bubble.
    document.addEventListener("scroll", onScroll, true);
    return () => {
      resized.disconnect();
      window.removeEventListener("resize", place);
      document.removeEventListener("scroll", onScroll, true);
    };
  }, [ref, citationId]);
}

/** Closes the box on Escape, on a press outside and, for a preview, once the pointer has left it and its citation. */
function useDismissal(ref: RefObject<HTMLDivElement | null>, citationId: string, pinned: boolean, leaveAfterMs: number, onClose: () => void) {
  const close = useEffectEvent(onClose);

  useEffect(() => {
    const inBox = (target: EventTarget | null) => target instanceof Node && !!ref.current?.contains(target);
    const belongs = (target: EventTarget | null) =>
      inBox(target) || (target instanceof Node && !!document.getElementById(citationId)?.contains(target));

    const listening = new AbortController();
    const { signal } = listening;

    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape" && !event.defaultPrevented && !event.isComposing) close();
      },
      { signal },
    );

    // On release, so that a touch that scrolls the chat doesn't count, nor does selecting text out of the box.
    let pressedOutside = false;
    document.addEventListener("pointerdown", (event) => void (pressedOutside = !belongs(event.target)), { signal });
    document.addEventListener(
      "pointerup",
      (event) => {
        if (pressedOutside && !belongs(event.target)) close();
        pressedOutside = false;
      },
      { signal },
    );

    // The box is above everything, so it would cover a menu or dialog opened from the keyboard.
    document.addEventListener(
      "focusin",
      (event) => {
        if (!inBox(event.target) && (event.target as Element).closest('[role="dialog"], [role="menu"]')) close();
      },
      { signal },
    );

    let leaving: ReturnType<typeof setTimeout> | undefined;
    if (!pinned) {
      const leave = () => (leaving ??= setTimeout(close, leaveAfterMs));
      const onPointerOver = (event: PointerEvent) => {
        if (!belongs(event.target)) return leave();
        clearTimeout(leaving);
        leaving = undefined;
      };
      document.addEventListener("pointerover", onPointerOver, { signal });
      document.documentElement.addEventListener("pointerleave", leave, { signal });
    }

    return () => {
      listening.abort();
      clearTimeout(leaving);
    };
  }, [ref, citationId, pinned, leaveAfterMs]);
}
