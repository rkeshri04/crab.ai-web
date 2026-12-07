import { PageFrame } from "@/components/layout/PageFrame";
import { PlannerHeader } from "@/components/planner/PlannerHeader";

export default function PlannerLoading() {
  return (
    <PageFrame className="max-w-4xl" header={<PlannerHeader />}>
      <p role="status" className="text-muted-foreground">
        Loading your Planner…
      </p>
    </PageFrame>
  );
}
