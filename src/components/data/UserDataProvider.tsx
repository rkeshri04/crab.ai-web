"use client";

import { useRouter } from "next/navigation";
import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { UserDataContext, type UserDataContextValue } from "@/context/UserDataContext";
import { tellOtherPages, useToldByOtherPage } from "@/hooks/use-other-pages";
import { useIsClient } from "@/hooks/use-is-client";
import { useAuth } from "@/hooks/useAuth";
import { dashboardDataSchema, type DashboardData, type ProfileSettings, profileFromUser, toRecordingItem } from "@/lib/dashboard";
import { buildFolderTree } from "@/lib/folder-tree";
import { createClient } from "@/lib/supabase/client";

/**
 * The signed-in user's folders, recordings and settings. The (app) layout fetches them
 * on the server and passes them in, so the dashboard renders with its data and
 * no loading phase.
 *
 * Mount it with `key={user.id}`: the initial data is read once, on mount.
 */
export function UserDataProvider({
  initialData,
  initialError,
  initialSettings,
  children,
}: {
  initialData: DashboardData | null;
  initialError: string | null;
  initialSettings: ProfileSettings;
  children: ReactNode;
}) {
  const { user } = useAuth();
  const isClient = useIsClient();
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);

  const [folders, setFolders] = useState(initialData?.folders ?? []);
  const [rows, setRows] = useState(initialData?.recordings ?? []);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState<string | null>(initialError);

  const [fullName, setFullName] = useState(initialSettings.fullName);
  const [defaultLanguage, setDefaultLanguage] = useState(initialSettings.defaultLanguage);

  const folderTree = useMemo(() => buildFolderTree(folders), [folders]);
  // Dates use the viewer's time zone, so they're filled in once in the browser.
  const recordings = useMemo(() => rows.map((rec) => toRecordingItem(rec, isClient)), [rows, isClient]);
  const profile = useMemo(
    () => (user ? { ...profileFromUser(user, fullName), defaultLanguage } : null),
    [user, fullName, defaultLanguage],
  );

  // One RPC call from the browser, as the signed-in user (RLS). Refreshes can
  // overlap, so only the newest one is applied: an older answer may arrive last.
  const latestRefresh = useRef(0);
  const readDashboard = useCallback(async () => {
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

  const refreshDashboard = useCallback(async () => {
    tellOtherPages("dashboard");
    await readDashboard();
  }, [readDashboard]);

  useToldByOtherPage("dashboard", () => {
    void readDashboard();
    // Trash and the Planner are read on the server.
    router.refresh();
  });

  const value = useMemo<UserDataContextValue>(
    () => ({
      profile,
      recordings,
      folderTree,
      dashboardLoading,
      dashboardError,
      refreshDashboard,
      setFullName,
      setDefaultLanguage,
    }),
    [profile, recordings, folderTree, dashboardLoading, dashboardError, refreshDashboard],
  );

  return <UserDataContext.Provider value={value}>{children}</UserDataContext.Provider>;
}
