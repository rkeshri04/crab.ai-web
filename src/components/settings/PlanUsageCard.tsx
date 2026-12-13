import { describeUse, localResetTimes, usedPercent, type PlanUsage } from "@/lib/limits";
import { cn } from "@/lib/utils";

/** The user's plan, with what is used and left of each of its limits. */
export function PlanUsageCard({ usage }: { usage: PlanUsage }) {
  // Shown only once the browser has read the usage, so this is the viewer's clock.
  const resets = localResetTimes(new Date());
  return (
    <div className="min-w-0">
      <h3 className="text-lg font-semibold text-foreground">{usage.plan} plan</h3>
      <ul aria-label="Usage" className="mt-1 divide-y divide-border">
        {usage.items.map((item) => (
          <li key={item.metric} className="py-3">
            <h4 className="text-sm font-medium text-foreground">{item.label}</h4>
            <dl className="mt-1 space-y-2 sm:space-y-1">
              {item.periods.map((period) => {
                const percent = usedPercent(period);
                return (
                  // On a phone the bar takes its own line, under the words.
                  <div key={period.name} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 text-sm sm:grid-cols-[5.5rem_minmax(0,1fr)_11.5rem]">
                    <dt className="text-muted-foreground">{period.name}</dt>
                    {/* The words beside it say the same, so screen readers skip the bar. */}
                    <dd aria-hidden className="order-last col-span-2 sm:order-none sm:col-span-1">
                      {percent !== null && (
                        <div className="h-1.5 overflow-hidden rounded-full bg-primary/10 dark:bg-foreground/10">
                          <div className={cn("h-full rounded-full", period.left === 0 ? "bg-destructive" : "bg-primary")} style={{ width: `${percent}%` }} />
                        </div>
                      )}
                    </dd>
                    <dd className="text-right text-foreground">{describeUse(period)}</dd>
                  </div>
                );
              })}
            </dl>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-sm text-muted-foreground">
        Daily limits reset at {resets.day} your time, and monthly ones next on {resets.month}. Deleting a recording or a chat doesn&apos;t give a use back.
        AI answers and summaries also share one daily limit across all users.
      </p>
    </div>
  );
}
