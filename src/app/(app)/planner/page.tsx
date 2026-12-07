import { loadPlanner } from "@/server/queries";
import { PlannerScreen } from "./PlannerScreen";

/** "/planner": exams, quizzes, assignments and class preparation, read on the server. */
export default async function PlannerPage() {
  const { data, error } = await loadPlanner();
  return <PlannerScreen data={data} loadError={error} />;
}
