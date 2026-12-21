import { useEffect, useState } from "react";
import { AppLink } from "@/components/layout/AppLink";
import { useUserData } from "@/context/UserDataContext";

/**
 * Stands in for a folder the dashboard data doesn't have: reads the data again,
 * and says so if the folder still isn't there.
 */
export function MissingFolder() {
  const { dashboardLoading, dashboardError, refreshDashboard } = useUserData();
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    void refreshDashboard().then(() => setChecked(true));
  }, [refreshDashboard]);

  if (!checked || dashboardLoading) {
    return (
      <p role="status" className="p-4 md:p-8 text-muted-foreground">
        Loading folder…
      </p>
    );
  }

  return (
    <div className="p-4 md:p-8 space-y-3">
      <p role="alert" className="text-foreground">
        {dashboardError ?? "That folder no longer exists."}
      </p>
      <AppLink href="/" className="text-primary underline hover:text-primary/90">
        Return to Home
      </AppLink>
    </div>
  );
}
