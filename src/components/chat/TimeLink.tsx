import { useMoments } from "@/context/MomentsContext";
import { formatDuration } from "@/lib/dashboard";

/** A time an answer cites, which goes to that moment in the transcript. */
export function TimeLink({ atSeconds }: { atSeconds: number }) {
  const moments = useMoments();
  const time = formatDuration(atSeconds);
  if (!moments) return time;

  return (
    <button
      type="button"
      aria-label={`Go to ${time}`}
      onClick={() => moments.goTo(atSeconds)}
      className="mx-0.5 rounded bg-primary/10 px-1.5 font-medium tabular-nums text-primary hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {time}
    </button>
  );
}
