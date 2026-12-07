import { Check, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { dayLabel, formatTime, TYPE_LABELS, type PlannerItem } from "@/lib/planner/view";
import { cn } from "@/lib/utils";

/** What a row can ask for. */
export interface ItemRowActions {
  onOpen: (item: PlannerItem) => void;
  onReview: (item: PlannerItem, status: "confirmed" | "dismissed") => void;
  onDone: (item: PlannerItem, done: boolean) => void;
}

export interface ItemRowProps extends ItemRowActions {
  item: PlannerItem;
  /** The course's name; null in Home. */
  course: string | null;
  hintCount: number;
  today: string;
  /** Where the list the row is in already says which day, or that there is none. */
  hideDate?: boolean;
  /** Holds back the buttons while a change is being made. */
  disabled: boolean;
}

export function ItemRow({ item, course, hintCount, today, hideDate, disabled, onOpen, onReview, onDone }: ItemRowProps) {
  const date = item.dueDate ? dayLabel(item.dueDate, today) : null;
  const details = [
    TYPE_LABELS[item.type],
    course,
    hintCount > 0 && `${hintCount} ${hintCount === 1 ? "hint" : "hints"}`,
    !item.dueDate && item.dateWords && `“${item.dateWords}”`,
    hideDate && item.dueTime && formatTime(item.dueTime),
  ].filter(Boolean);

  return (
    <li>
      <Card className={cn("flex items-center gap-3 p-3 bg-card border-border", item.suggested && "border-dashed")}>
        {!hideDate && (
          <div className="w-14 shrink-0 text-center text-xs text-muted-foreground">
            {date ? (
              <time dateTime={item.dueDate!}>
                <span className="block">{date.weekday}</span> <span className="block font-semibold text-foreground">{date.day}</span>
              </time>
            ) : (
              <span aria-hidden>—</span>
            )}
          </div>
        )}
        <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-item-id={item.id}
              aria-haspopup="dialog"
              className={cn(
                "rounded-sm text-left font-semibold text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                item.doneAt && "line-through text-muted-foreground",
              )}
              onClick={() => onOpen(item)}
            >
              {item.title}
            </button>
            {item.suggested && <Badge variant="secondary">Suggested</Badge>}
            {item.proposal && <Badge variant="outline">New date proposed</Badge>}
          </div>
          <p className="text-sm text-muted-foreground">{details.join(" · ")}</p>
        </div>
        {item.suggested ? (
          <div className="flex shrink-0 gap-1">
            <Button variant="outline" size="icon" disabled={disabled} aria-label={`Confirm ${item.title}`} onClick={() => onReview(item, "confirmed")}>
              <Check aria-hidden />
            </Button>
            <Button variant="ghost" size="icon" disabled={disabled} aria-label={`Dismiss ${item.title}`} onClick={() => onReview(item, "dismissed")}>
              <X aria-hidden />
            </Button>
          </div>
        ) : (
          // The label gives the small box a target as big as the buttons beside it.
          <label className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center">
            <input
              type="checkbox"
              className="h-5 w-5 accent-primary"
              aria-label={`Done: ${item.title}`}
              checked={item.doneAt !== null}
              disabled={disabled}
              onChange={(event) => onDone(item, event.target.checked)}
            />
          </label>
        )}
      </Card>
    </li>
  );
}
