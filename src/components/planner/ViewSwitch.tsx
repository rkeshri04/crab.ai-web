import { CalendarDays, List } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PlannerView } from "@/lib/planner/view-preference";
import { cn } from "@/lib/utils";

const VIEWS = [
  { view: "timeline", label: "Timeline", Icon: List },
  { view: "calendar", label: "Calendar", Icon: CalendarDays },
] as const;

export function ViewSwitch({ value, onChange }: { value: PlannerView; onChange: (view: PlannerView) => void }) {
  return (
    <div role="group" aria-label="View" className="flex shrink-0 rounded-lg border border-input bg-background p-0.5">
      {VIEWS.map(({ view, label, Icon }) => (
        <Button
          key={view}
          variant="ghost"
          size="sm"
          className={cn("h-[34px]", value === view && "bg-primary/10 text-primary hover:bg-primary/10 hover:text-primary")}
          aria-pressed={value === view}
          onClick={() => onChange(view)}
        >
          <Icon aria-hidden className="sm:hidden" />
          {/* Only the icon fits beside the filter and Add on a phone. */}
          <span className="sr-only sm:not-sr-only">{label}</span>
        </Button>
      ))}
    </div>
  );
}
