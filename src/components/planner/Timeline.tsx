import { ItemRow, type ItemRowActions } from "@/components/planner/ItemRow";
import type { PlannerItem, TimelineGroup } from "@/lib/planner/view";

interface TimelineProps extends ItemRowActions {
  groups: readonly TimelineGroup[];
  done: readonly PlannerItem[];
  courseOf: (item: PlannerItem) => string | null;
  hintCountOf: (item: PlannerItem) => number;
  today: string;
  disabled: boolean;
}

/** The items by when they are due, with what is done folded away at the end. */
export function Timeline({ groups, done, courseOf, hintCountOf, ...row }: TimelineProps) {
  const rows = (items: readonly PlannerItem[]) =>
    items.map((item) => <ItemRow key={item.id} item={item} course={courseOf(item)} hintCount={hintCountOf(item)} {...row} />);

  return (
    <div className="space-y-6">
      {groups.map((group) => (
        <section key={group.key} aria-labelledby={`planner-${group.key}`}>
          <h2 id={`planner-${group.key}`} className="mb-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            {group.label}
          </h2>
          <ul aria-labelledby={`planner-${group.key}`} className="space-y-2">
            {rows(group.items)}
          </ul>
        </section>
      ))}
      {done.length > 0 && (
        <details>
          <summary className="cursor-pointer rounded-sm text-sm font-semibold uppercase tracking-wider text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            Done ({done.length})
          </summary>
          <ul aria-label="Done" className="mt-2 space-y-2">
            {rows(done)}
          </ul>
        </details>
      )}
    </div>
  );
}
