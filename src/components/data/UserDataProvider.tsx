"use client";

import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { UserDataContext, type UserDataContextValue } from "@/context/UserDataContext";
import { useAuth } from "@/hooks/useAuth";
import { dashboardDataSchema, type DashboardData, profileFromUser, toRecordingItem } from "@/lib/dashboard";
import { createClient } from "@/lib/supabase/client";
import { useIsClient } from "@/lib/use-is-client";

/**
 * The signed-in user's folders and recordings. The (app) layout fetches them
 * on the server and passes them in, so the dashboard renders with its data and
 * no loading phase.
 *
 * Mount it with `key={user.id}`: the initial data is read once, on mount.
 */
export function UserDataProvider({
  initialData,
  initialError,
  children,
}: {
  initialData: DashboardData | null;
  initialError: string | null;
  children: ReactNode;
}) {
  const { user } = useAuth();
  const isClient = useIsClient();
  const supabase = useMemo(() => createClient(), []);

  const [folders, setFolders] = useState(initialData?.folders ?? []);
  const [rows, setRows] = useState(initialData?.recordings ?? []);
  // Only the first load auto-selects the first folder.
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(initialData?.folders[0]?.id ?? null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState<string | null>(initialError);

  // Dates use the viewer's time zone, so they're filled in once in the browser.
  const recordings = useMemo(() => rows.map((rec) => toRecordingItem(rec, isClient)), [rows, isClient]);
  const profile = useMemo(() => (user ? profileFromUser(user) : null), [user]);

  // One RPC call from the browser, as the signed-in user (RLS). Refreshes can
  // overlap, so only the newest one is applied: an older answer may arrive last.
  const latestRefresh = useRef(0);
  const refreshDashboard = useCallback(async () => {
    const refresh = ++latestRefresh.current;
    setDashboardLoading(true);
    setDashboardError(null);
    try {
      const { data, error } = await supabase.rpc("get_dashboard_data");
      if (error) throw new Error(error.message);
      const parsed = dashboardDataSchema.parse(data);
      if (refresh !== latestRefresh.current) return;
      setFolders(parsed.folders);
      setRows(parsed.recordings);
    } catch (err) {
      console.error("Failed to refresh dashboard data", err);
      if (refresh !== latestRefresh.current) return;
      setDashboardError(err instanceof Error ? err.message : "Failed to refresh dashboard data");
    } finally {
      if (refresh === latestRefresh.current) setDashboardLoading(false);
    }
  }, [supabase]);

  const value = useMemo<UserDataContextValue>(
    () => ({
      profile,
      recordings,
      folders,
      selectedFolderId,
      setSelectedFolderId,
      dashboardLoading,
      dashboardError,
      refreshDashboard,
    }),
    [profile, recordings, folders, selectedFolderId, dashboardLoading, dashboardError, refreshDashboard],
  );

  return <UserDataContext.Provider value={value}>{children}</UserDataContext.Provider>;
}
