import { DashboardScreen } from "../DashboardScreen";

/**
 * "/" for a signed-in user: the dashboard. Its data comes from the (app) layout.
 * The (home) folder keeps loading.tsx to this page: beside (app)/layout.tsx it
 * would stand in for every other page as well.
 */
export default function HomePage() {
  return <DashboardScreen folderId={null} />;
}
