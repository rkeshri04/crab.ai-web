import { useLayoutEffect, useRef, type ReactNode } from "react";

/** This close to the end counts as being at the bottom. */
const BOTTOM_SLACK = 40;

interface TranscriptAreaProps {
  /** Text that won't change anymore, its paragraphs separated by blank lines. */
  final: string;
  /** Words the recognizer may still change. */
  interim: string;
  muted: boolean;
  /** A button placed on the bottom edge of the box. */
  action?: ReactNode;
}

/**
 * The live transcript. The view follows new text only while it is already at the
 * bottom, so reading further up isn't disturbed.
 */
export function TranscriptArea({ final, interim, muted, action }: TranscriptAreaProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const following = useRef(true);

  // After every render, as notices above can resize the box without any new text.
  useLayoutEffect(() => {
    const box = scroller.current;
    if (box && following.current) box.scrollTop = box.scrollHeight;
  });

  const paragraphs = final ? final.split("\n\n") : [];
  // Interim words carry on the last paragraph.
  if (interim && paragraphs.length === 0) paragraphs.push("");

  return (
    <div className="flex-1 min-h-0 p-4 pb-7 md:p-8">
      <div className="max-w-4xl mx-auto h-full">
        <div className="relative bg-card/50 backdrop-blur rounded-xl border border-border h-full p-5 md:p-8">
          {/* Not a live region: a screen reader would talk over the lecture. */}
          <div
            ref={scroller}
            // Focusable, so that the keyboard can scroll it.
            tabIndex={0}
            role="region"
            aria-label="Transcript"
            className="h-full overflow-y-auto rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onScroll={(event) => {
              const box = event.currentTarget;
              following.current = box.scrollHeight - box.scrollTop - box.clientHeight < BOTTOM_SLACK;
            }}
          >
            {paragraphs.length > 0 ? (
              <div className="space-y-4 text-lg text-foreground leading-relaxed [overflow-wrap:anywhere]">
                {paragraphs.map((paragraph, i) => (
                  // By position: paragraphs are only ever added.
                  <p key={i}>
                    {paragraph}
                    {interim && i === paragraphs.length - 1 && (
                      <span className="text-muted-foreground">
                        {paragraph && " "}
                        {interim}
                      </span>
                    )}
                  </p>
                ))}
              </div>
            ) : (
              <p className="text-muted-foreground text-center mt-32">{muted ? "Microphone muted" : "Listening..."}</p>
            )}
          </div>
          {action}
        </div>
      </div>
    </div>
  );
}
