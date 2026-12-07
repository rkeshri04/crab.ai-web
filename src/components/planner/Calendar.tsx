import { ItemRow, type ItemRowActions } from "@/components/planner/ItemRow";
import { MonthGrid } from "@/components/planner/MonthGrid";
import { dayName, toCalendar } from "@/lib/planner/calendar";
import type { PlannerItem } from "@/lib/planner/view";

interface CalendarProps extends ItemRowActions {
  items: readonly PlannerItem[];
  /** The chosen day. */
  day: string;
  onChooseDay: (day: string) => void;
  courseOf: (item: PlannerItem) => string | null;
  hintCountOf: (item: PlannerItem) => number;
  today: string;
  disabled: boolean;
}

/** The items on a month grid, with the chosen day's under it and the undated ones beside it. */
export function Calendar({ items, day, onChooseDay, courseOf, hintCountOf, ...row }: CalendarProps) {
  const { byDay, undated } = toCalendar(items);

  const list = (id: string, title: string, listed: readonly PlannerItem[], empty: string) => (
    <section aria-labelledby={id}>
      <h2 id={id} className="mb-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        {title}
      </h2>
      {listed.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul aria-labelledby={id} className="space-y-2">
          {listed.map((item) => (
            <ItemRow key={item.id} item={item} course={courseOf(item)} hintCount={hintCountOf(item)} hideDate {...row} />
          ))}
        </ul>
      )}
    </section>
  );

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_18rem] xl:items-start">
      <div className="min-w-0 space-y-6">
        <MonthGrid byDay={byDay} day={day} today={row.today} onChoose={onChooseDay} />
        {list("planner-day", dayName(day), byDay.get(day) ?? [], "Nothing on this day.")}
      </div>
      <div className="min-w-0">{list("planner-undated", "No date", undated, "Everything has a date.")}</div>
    </div>
  );
}
