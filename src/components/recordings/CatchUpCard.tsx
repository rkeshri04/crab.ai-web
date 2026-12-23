import { useEffect, useId, useRef, type Ref } from "react";
import { Sparkles, X } from "lucide-react";
import { AiMarkdown } from "@/components/chat/AiMarkdown";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { catchUpTitle, coversEverything } from "@/lib/recording/catchUp";
import type { CatchUp } from "@/lib/recording/useCatchUp";
import { cn, formatTime } from "@/lib/utils";
import { CATCH_UP_MINUTES, type CatchUpMinutes } from "@/lib/validation";

interface CatchUpPillProps {
  /** Takes the focus as it appears, for when it replaces the card that held it. */
  autoFocus: boolean;
  onClick: () => void;
}

/**
 * The button on a phone, whose row of controls is full. Sits on the bottom edge
 * of the transcript's box, within its padding, so that it covers no text.
 */
export function CatchUpPill({ autoFocus, onClick }: CatchUpPillProps) {
  return (
    <Button
      variant="outline"
      size="sm"
      autoFocus={autoFocus}
      onClick={onClick}
      // The ::after makes it 44 px tall to a finger.
      className="group absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2 rounded-full bg-card px-4 shadow-md after:absolute after:-inset-1 md:hidden"
    >
      <Sparkles className="text-primary group-hover:text-accent-foreground" aria-hidden />
      Catch me up
    </Button>
  );
}

interface CatchUpButtonProps {
  ref: Ref<HTMLButtonElement>;
  /** The card is on screen; pressing the button again closes it. */
  open: boolean;
  onClick: () => void;
}

/** The button on wider screens, in the row of controls. It stays while the card is open. */
export function CatchUpButton({ ref, open, onClick }: CatchUpButtonProps) {
  return (
    <Button
      ref={ref}
      variant="outline"
      aria-expanded={open}
      onClick={onClick}
      className={cn("group h-14 rounded-full border-border bg-card px-6 shadow-lg max-md:hidden [&_svg]:size-5", open && "border-primary text-primary")}
    >
      <Sparkles className="text-primary group-hover:text-accent-foreground" aria-hidden />
      Catch me up
    </Button>
  );
}

interface CatchUpCardProps {
  catchUp: CatchUp;
  onAsk: (minutes: CatchUpMinutes) => void;
  onClose: () => void;
}

/** What was just said, below the transcript, which carries on. Not a dialog: the recording's buttons stay in reach. */
export function CatchUpCard({ catchUp, onAsk, onClose }: CatchUpCardProps) {
  const { minutes, atSeconds, text, status, error } = catchUp;
  const card = useRef<HTMLElement>(null);
  const titleId = useId();
  const longer = CATCH_UP_MINUTES.find((option) => option > minutes);
  const canGoBack = status === "done" && longer !== undefined && !coversEverything(minutes, atSeconds);

  // On a phone the button that opened it is gone, and so is the focus with it.
  useEffect(() => card.current?.focus(), []);

  function ask(next: CatchUpMinutes) {
    card.current?.focus(); // the button pressed is about to go
    onAsk(next);
  }

  return (
    <div className="shrink-0 px-4 pb-4 md:px-8 md:pb-8">
      <section
        ref={card}
        tabIndex={-1}
        aria-labelledby={titleId}
        onKeyDown={(event) => event.key === "Escape" && onClose()}
        className="mx-auto flex max-h-[40dvh] max-w-4xl flex-col rounded-xl border border-border bg-card shadow-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2"
      >
        <div className="flex items-center gap-1 py-1.5 pl-5 pr-1.5">
          <Sparkles className="mr-1 h-4 w-4 shrink-0 text-primary" aria-hidden />
          <h2 id={titleId} className="min-w-0 flex-1 truncate text-sm font-medium">
            {catchUpTitle(minutes, atSeconds)}
            <span className="font-normal text-muted-foreground"> · at {formatTime(atSeconds)}</span>
          </h2>
          {/* Up here, as the answer can fill the card and scroll. */}
          {canGoBack && (
            <Button variant="ghost" size="sm" className="shrink-0 px-2 text-xs text-primary" onClick={() => ask(longer)}>
              Further back
            </Button>
          )}
          <Button variant="ghost" size="icon" className="shrink-0" aria-label="Close catch-up" title="Close" onClick={onClose}>
            <X aria-hidden />
          </Button>
        </div>

        {/* Focusable, so that the keyboard can scroll it. */}
        <div
          tabIndex={0}
          role="group"
          aria-labelledby={titleId}
          aria-busy={status === "writing"}
          className="min-h-0 space-y-3 overflow-y-auto overscroll-contain rounded-b-xl px-5 pb-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {text ? (
            <div className="space-y-2 text-base leading-relaxed [overflow-wrap:anywhere] [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">
              <AiMarkdown>{text}</AiMarkdown>
            </div>
          ) : (
            status === "writing" && (
              <div className="space-y-3 py-1">
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="h-4 w-3/5" />
                <Skeleton className="h-4 w-2/3" />
              </div>
            )
          )}
          {error && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <p className="min-w-0 flex-1 basis-48 text-destructive">{error}</p>
              <Button variant="outline" size="sm" onClick={() => ask(minutes)}>
                Try again
              </Button>
            </div>
          )}
        </div>
        {/* Announced once it is whole, not word by word over the lecture. */}
        <p role="status" className="sr-only">
          {status === "writing" ? "Catching you up…" : status === "done" ? "Your catch-up is ready." : ""}
        </p>
      </section>
    </div>
  );
}
