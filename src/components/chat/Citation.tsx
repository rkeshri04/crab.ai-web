import { useTranscriptPeek, type PeekSource } from "@/context/TranscriptPeekContext";
import { cn } from "@/lib/utils";

/** Cut short by CSS only, so that screen readers get the whole name. */
const nameClass =
  "mx-0.5 inline-block max-w-[min(14rem,100%)] truncate rounded bg-primary/10 px-1.5 align-bottom font-medium text-primary";

/** The name of a lecture an answer cites, which opens its transcript over the chat. */
export function Citation(source: PeekSource) {
  const peek = useTranscriptPeek();
  if (!peek) return <span className={nameClass}>{source.title}</span>;

  return (
    <button
      type="button"
      id={source.id}
      aria-haspopup="dialog"
      aria-expanded={peek.openId === source.id}
      // A tap also enters, but opens the box at once.
      onPointerEnter={(event) => event.pointerType !== "touch" && peek.preview(source)}
      onPointerLeave={peek.cancelPreview}
      onClick={() => peek.toggle(source)}
      className={cn(nameClass, "hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}
    >
      {source.title}
    </button>
  );
}
