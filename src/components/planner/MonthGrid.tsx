import { useEffect, useRef, type KeyboardEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { addMonths, dayAnnouncement, dayForKey, monthName, monthWeeks } from "@/lib/planner/calendar";
import type { PlannerItem } from "@/lib/planner/view";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
/** How much of a day is shown in its cell; the rest is counted. */
const TITLES = 2;
const DOTS = 3;

interface MonthGridProps {
  byDay: ReadonlyMap<string, readonly PlannerItem[]>;
  /** The chosen day, whose month is shown. */
  day: string;
  today: string;
  onChoose: (day: string) => void;
}

/**
 * A month as a grid of days. One day is in the tab order, the chosen one, and the
 * arrow keys choose another. The cells only show what is there: the items are
 * acted on in the list of the chosen day.
 */
export function MonthGrid({ byDay, day, today, onChoose }: MonthGridProps) {
  const grid = useRef<HTMLTableElement>(null);
  /** Set by a key, as the day it moves to may be drawn only by the next render. */
  const moveFocus = useRef(false);

  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    grid.current?.querySelector<HTMLElement>(`[data-day="${day}"]`)?.focus();
  }, [day]);

  const onKeyDown = (event: KeyboardEvent) => {
    // With a modifier these are the browser's, such as Alt+Left for back.
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const next = dayForKey(day, event.key);
    if (!next) return;
    event.preventDefault();
    moveFocus.current = true;
    onChoose(next);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <h2 id="planner-month" aria-live="polite" className="min-w-0 flex-1 text-lg font-semibold text-foreground">
          {monthName(day)}
        </h2>
        <Button variant="outline" size="sm" onClick={() => onChoose(today)}>
          Today
        </Button>
        <Button variant="outline" size="icon" className="h-9 w-9" aria-label="Previous month" onClick={() => onChoose(addMonths(day, -1))}>
          <ChevronLeft aria-hidden />
        </Button>
        <Button variant="outline" size="icon" className="h-9 w-9" aria-label="Next month" onClick={() => onChoose(addMonths(day, 1))}>
          <ChevronRight aria-hidden />
        </Button>
      </div>

      <table
        ref={grid}
        role="grid"
        aria-labelledby="planner-month"
        className="w-full table-fixed border-collapse overflow-hidden rounded-lg bg-card"
      >
        <thead>
          <tr>
            {WEEKDAYS.map((weekday) => (
              <th key={weekday} scope="col" abbr={weekday} className="border border-border py-1 text-xs font-medium text-muted-foreground">
                <span aria-hidden>{weekday.slice(0, 3)}</span>
                <span className="sr-only">{weekday}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthWeeks(day).map((week) => (
            <tr key={week[0]}>
              {week.map((date) => (
                // The cell's height lets its button fill it.
                <td key={date} role="gridcell" aria-selected={date === day} className="h-px border border-border p-0 align-top">
                  <Day
                    date={date}
                    items={byDay.get(date) ?? []}
                    chosen={date === day}
                    today={date === today}
                    outside={date.slice(0, 7) !== day.slice(0, 7)}
                    onClick={() => onChoose(date)}
                    onKeyDown={onKeyDown}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface DayProps {
  date: string;
  items: readonly PlannerItem[];
  chosen: boolean;
  today: boolean;
  /** Of the month before or after. */
  outside: boolean;
  onClick: () => void;
  onKeyDown: (event: KeyboardEvent) => void;
}

function Day({ date, items, chosen, today, outside, onClick, onKeyDown }: DayProps) {
  return (
    <button
      type="button"
      data-day={date}
      tabIndex={chosen ? 0 : -1}
      aria-label={dayAnnouncement(date, items)}
      aria-current={today ? "date" : undefined}
      className={cn(
        "flex h-full min-h-12 w-full min-w-0 flex-col items-center gap-1 p-1 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:min-h-24 md:items-stretch",
        chosen && "bg-primary/10 hover:bg-primary/10",
      )}
      onClick={onClick}
      onKeyDown={onKeyDown}
    >
      <span
        className={cn(
          "flex h-6 w-6 items-center justify-center rounded-full text-sm",
          outside && "text-muted-foreground",
          today && "bg-primary font-semibold text-primary-foreground",
        )}
      >
        {Number(date.slice(8))}
      </span>

      {/* On a phone there is room for dots only. A suggestion's is hollow. */}
      <span className="flex gap-0.5 md:hidden">
        {items.slice(0, DOTS).map((item) => (
          <span
            key={item.id}
            className={cn(
              "h-1.5 w-1.5 rounded-full border border-primary",
              !item.suggested && "bg-primary",
              item.doneAt && "border-muted-foreground bg-muted-foreground",
            )}
          />
        ))}
      </span>

      <span className="hidden min-w-0 flex-col gap-0.5 md:flex">
        {items.slice(0, TITLES).map((item) => (
          <span
            key={item.id}
            className={cn(
              "truncate rounded border border-transparent bg-secondary px-1 text-xs text-secondary-foreground",
              item.suggested && "border-dashed border-muted-foreground bg-transparent",
              item.doneAt && "text-muted-foreground line-through",
            )}
          >
            {item.title}
          </span>
        ))}
        {items.length > TITLES && <span className="px-1 text-xs text-muted-foreground">+{items.length - TITLES} more</span>}
      </span>
    </button>
  );
}
