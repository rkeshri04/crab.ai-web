"use client";

import { Check } from "lucide-react";
import { SettingsSection } from "@/components/settings/SettingsSection";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { usePlans, usePlanUsage } from "@/hooks/use-plan-usage";
import { planFeatures } from "@/lib/limits";
import { cn } from "@/lib/utils";

// Lowest first. The ids are those of `plans`, where each card's limits are read.
const PLANS = [
  { id: "free", name: "Free", summary: "For getting started." },
  { id: "plus", name: "Plus", summary: "For a full course load." },
  { id: "pro", name: "Pro", summary: "For heavy use." },
];

export function PlanSettings() {
  const { data, error } = usePlanUsage();
  const plans = usePlans();
  // -1 until loaded, and for a plan without a card: nothing is marked as current.
  // `get_my_limits()` gives the plan by name.
  const currentId = plans.data?.find((row) => row.name === data?.plan)?.id;
  const currentIndex = PLANS.findIndex((plan) => plan.id === currentId);

  return (
    <SettingsSection title="Plan">
      <p role="status" className="text-sm text-muted-foreground">
        {data ? (
          <>
            You&apos;re on the <span className="font-medium text-foreground">{data.plan}</span> plan. Paid plans aren&apos;t available yet.
          </>
        ) : (
          (error ?? "Loading your plan…")
        )}
      </p>
      {plans.error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {plans.error}
        </p>
      )}
      <ul className="mt-4 grid gap-3 md:grid-cols-3">
        {PLANS.map((plan, index) => {
          const current = index === currentIndex;
          let action = plan.name;
          if (current) action = "Your plan";
          else if (currentIndex !== -1) action = index > currentIndex ? `Upgrade to ${plan.name}` : "Included in your plan";
          const row = plans.data?.find((candidate) => candidate.id === plan.id);
          return (
            <li key={plan.id} className={cn("flex flex-col rounded-lg border p-4", current ? "border-primary bg-primary/5" : "border-border")}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold text-foreground">{plan.name}</h3>
                {current && <Badge className="font-medium hover:bg-primary">Current</Badge>}
              </div>
              <p className="mt-1 text-sm text-muted-foreground">{plan.summary}</p>
              <ul className="mb-4 mt-3 space-y-2">
                {row &&
                  planFeatures(row).map((feature) => (
                    <li key={feature} className="flex gap-2 text-sm text-foreground">
                      <Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                      {feature}
                    </li>
                  ))}
                {!row && !plans.error && (
                  <li>
                    <Skeleton className="h-28 w-full" />
                  </li>
                )}
              </ul>
              <Button variant="outline" className="mt-auto" disabled>
                {action}
              </Button>
            </li>
          );
        })}
      </ul>
    </SettingsSection>
  );
}
