import { Check } from "lucide-react";
import { SettingsSection } from "@/components/settings/SettingsSection";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/*
 * A placeholder: nothing here is read from or written to the database. Only
 * Free exists there; the other names are stand-ins until the plans are decided.
 */
const PLANS = [
  { name: "Free", summary: "For getting started.", features: ["10 new recordings a day, 150 a month", "50 chat answers a day", "20 summaries a day"] },
  { name: "Plus", summary: "For a full course load.", features: ["Everything in Free", "Higher limits"] },
  { name: "Pro", summary: "For heavy use.", features: ["Everything in Plus", "The highest limits"] },
];

const CURRENT = "Free";

export function PlanSettings() {
  return (
    <SettingsSection title="Plan" comingSoon>
      <p className="text-sm text-muted-foreground">
        You&apos;re on the <span className="font-medium text-foreground">{CURRENT}</span> plan. Paid plans aren&apos;t available yet.
      </p>
      <ul className="mt-4 grid gap-3 md:grid-cols-3">
        {PLANS.map((plan) => {
          const current = plan.name === CURRENT;
          return (
            <li key={plan.name} className={cn("flex flex-col rounded-lg border p-4", current ? "border-primary bg-primary/5" : "border-border")}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold text-foreground">{plan.name}</h3>
                {current && <Badge className="font-medium hover:bg-primary">Current</Badge>}
              </div>
              <p className="mt-1 text-sm text-muted-foreground">{plan.summary}</p>
              <ul className="mb-4 mt-3 space-y-2">
                {plan.features.map((feature) => (
                  <li key={feature} className="flex gap-2 text-sm text-foreground">
                    <Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    {feature}
                  </li>
                ))}
              </ul>
              <Button variant="outline" className="mt-auto" disabled>
                {current ? "Your plan" : `Upgrade to ${plan.name}`}
              </Button>
            </li>
          );
        })}
      </ul>
    </SettingsSection>
  );
}
