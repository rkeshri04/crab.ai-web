import { createContext, useContext } from "react";
import type { RecordingData, UserProfileData } from "@/lib/dashboard";
import type { FolderTree } from "@/lib/folder-tree";

export type { Folder, RecordingData, UserProfileData } from "@/lib/dashboard";

/**
 * The signed-in user's folders and recordings, shared by the sidebar, the
 * dashboard and the recording screens. Provided by
 * src/components/data/UserDataProvider.tsx (seeded by the server).
 */
export interface UserDataContextValue {
  profile: UserProfileData | null;
  recordings: RecordingData[];
  /** The folders as a tree (see src/lib/folder-tree.ts). */
  folderTree: FolderTree;
  dashboardLoading: boolean;
  dashboardError: string | null;
  /** Re-reads folders and recordings (one get_dashboard_data call). */
  refreshDashboard: () => Promise<void>;
}

export const UserDataContext = createContext<UserDataContextValue | undefined>(undefined);

export function useUserData() {
  const ctx = useContext(UserDataContext);
  if (!ctx) throw new Error("useUserData must be used within a UserDataProvider");
  return ctx;
}
