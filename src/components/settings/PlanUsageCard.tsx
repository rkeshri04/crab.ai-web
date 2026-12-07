import { Card } from "@/components/ui/card";
import { describeUse, type PlanUsage } from "@/lib/limits";

/** The user's plan, with what is used and left of each of its limits. */
export function PlanUsageCard({ usage }: { usage: PlanUsage }) {
  return (
    <Card className="p-4 md:p-6 bg-card border-border">
      <h2 className="text-lg font-semibold text-foreground">{usage.plan} plan</h2>
      <ul aria-label="Usage" className="mt-2 divide-y divide-border">
        {usage.items.map((item) => (
          <li key={item.metric} className="flex flex-col gap-1 py-3 sm:flex-row sm:justify-between sm:gap-4">
            <h3 className="font-medium text-foreground">{item.label}</h3>
            <dl className="text-sm sm:text-right">
              {item.periods.map((period) => (
                <div key={period.name} className="flex flex-wrap gap-x-2 sm:justify-end">
                  <dt className="text-muted-foreground">{period.name}:</dt>
                  <dd className="text-foreground">{describeUse(period)}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-sm text-muted-foreground">
        Daily limits reset at midnight UTC and monthly ones on the 1st. Deleting a recording or a chat doesn&apos;t give a use back.
        AI answers and summaries also share one daily limit across all users.
      </p>
    </Card>
  );
}
