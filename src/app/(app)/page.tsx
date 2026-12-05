import { DashboardScreen } from "./DashboardScreen";

/** "/" for a signed-in user: the dashboard. Its data comes from the (app) layout. */
export default function HomePage() {
  return <DashboardScreen folderId={null} />;
}
