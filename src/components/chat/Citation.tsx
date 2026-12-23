import { useTranscriptPeek, type PeekSource } from "@/context/TranscriptPeekContext";
import { formatDuration } from "@/lib/dashboard";
import { cn } from "@/lib/utils";

const citationClass = "mx-0.5 inline-block rounded bg-primary/10 px-1.5 align-bottom font-medium text-primary";
// Names are cut short by CSS only, so that screen readers get all of them. Not with flex: copied text would break around each part.
const untimedClass = "max-w-[min(14rem,100%)] truncate";
const timedNameClass = "inline-block max-w-[min(11rem,40vw)] truncate align-bottom";

interface CitationProps extends PeekSource {
  /** Directly after another citation of the same lecture, so only its time shows. */
  continued?: boolean;
}

/** The name of a lecture an answer cites, and the time if it has one, which opens its transcript there over the chat. */
export function Citation({ continued = false, ...source }: CitationProps) {
  const peek = useTranscriptPeek();
  const time = source.atSeconds === undefined ? null : formatDuration(source.atSeconds);
  const className = cn(citationClass, time ? "whitespace-nowrap tabular-nums" : untimedClass);
  const content = time ? (
    <>
      {!continued && (
        <>
          <span className={timedNameClass}>{source.title}</span>
          {" · "}
        </>
      )}
      <span>{time}</span>
    </>
  ) : (
    source.title
  );
  if (!peek) return <span className={className}>{content}</span>;

  return (
    <button
      type="button"
      id={source.id}
      aria-label={time ? `${source.title} · ${time}` : undefined}
      aria-haspopup="dialog"
      aria-expanded={peek.openId === source.id}
      // A tap also enters, but opens the box at once.
      onPointerEnter={(event) => event.pointerType !== "touch" && peek.preview(source)}
      onPointerLeave={peek.cancelPreview}
      onClick={() => peek.toggle(source)}
      className={cn(className, "hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}
    >
      {content}
    </button>
  );
}
