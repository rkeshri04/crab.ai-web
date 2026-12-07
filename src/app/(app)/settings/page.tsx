import { PageFrame } from "@/components/layout/PageFrame";
import { PlanUsageCard } from "@/components/settings/PlanUsageCard";
import { SettingsHeader } from "@/components/settings/SettingsHeader";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { loadPlanUsage } from "@/server/queries";

/** "/settings": the user's plan and usage, read on the server. */
export default async function SettingsPage() {
  const { data, error } = await loadPlanUsage();
  return (
    <PageFrame className="max-w-4xl" header={<SettingsHeader />}>
      {data ? (
        <PlanUsageCard usage={data} />
      ) : (
        <Alert variant="destructive">
          <AlertTitle>Something went wrong</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </PageFrame>
  );
}
