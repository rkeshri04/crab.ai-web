import { useEffect, useRef } from "react";
import { AppLink } from "@/components/layout/AppLink";
import { Button } from "@/components/ui/button";
import type { PlannerSuggestion, SuggestionMatch } from "@/lib/planner/suggestion";
import { describeDue, TYPE_LABELS } from "@/lib/planner/view";
import { plannerItemHref } from "@/lib/routes";

interface PlannerSuggestionCardProps {
  suggestion: PlannerSuggestion;
  /** The course's name; null in Home. */
  course: string | null;
  /** The item it already is; null when it is new, undefined while that isn't known. */
  match: SuggestionMatch | null | undefined;
  /** The item added from this card. */
  addedId?: string;
  /** An item is being added, from this card or another. */
  adding: boolean;
  error: string | null;
  /** Given when looking at the Planner failed. */
  onCheckAgain?: () => void;
  onAdd: () => Promise<void>;
}

const linkClass =
  "rounded-sm font-medium text-primary underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** An item an answer offers for the Planner. Its words are the model's, so they are plain text. */
export function PlannerSuggestionCard({
  suggestion,
  course,
  match,
  addedId,
  adding,
  error,
  onCheckAgain,
  onAdd,
}: PlannerSuggestionCardProps) {
  const { type, title, dueDate, dueTime } = suggestion;
  const link = useRef<HTMLAnchorElement>(null);
  // The Add button goes away, which would leave the keyboard nowhere.
  useEffect(() => {
    if (addedId && document.activeElement === document.body) link.current?.focus();
  }, [addedId]);

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border bg-background p-3">
      <div className="min-w-0 flex-1 basis-48">
        <p className="font-semibold">{title}</p>
        <p className="text-muted-foreground">{[TYPE_LABELS[type], course, describeDue(dueDate, dueTime)].filter(Boolean).join(" · ")}</p>
      </div>
      {addedId ? (
        <p>
          Added.{" "}
          <AppLink ref={link} href={plannerItemHref(addedId)} className={linkClass}>
            Open in Planner
          </AppLink>
        </p>
      ) : match ? (
        <p>
          <AppLink href={plannerItemHref(match.itemId)} className={linkClass}>
            Already in Planner
          </AppLink>
          {/* A same-day item can go by another name; saying which lets the user judge. */}
          {match.title !== title && <span className="block text-xs text-muted-foreground">as “{match.title}”</span>}
        </p>
      ) : onCheckAgain ? (
        <Button variant="outline" size="sm" onClick={onCheckAgain}>
          Check again
        </Button>
      ) : match === null ? (
        <Button size="sm" disabled={adding} busyLabel="Adding…" aria-label={`Add ${title} to your Planner`} onClick={onAdd}>
          Add
        </Button>
      ) : (
        <p className="text-muted-foreground">Checking your Planner…</p>
      )}
      {error && (
        <p role="alert" className="basis-full text-destructive">
          {error}
        </p>
      )}
    </li>
  );
}
