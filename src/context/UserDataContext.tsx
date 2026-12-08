import { createContext, useContext } from "react";
import type { ProfileSettings, RecordingData, UserProfileData } from "@/lib/dashboard";
import type { FolderTree } from "@/lib/folder-tree";

export type { Folder, RecordingData, UserProfileData } from "@/lib/dashboard";

/**
 * The signed-in user's folders, recordings and settings, shared by the sidebar,
 * the dashboard, the recording screens and settings. Provided by
 * src/components/data/UserDataProvider.tsx (seeded by the server).
 */
export interface UserDataContextValue {
  /** `displayName` already takes the name set in settings into account. */
  profile: (UserProfileData & Pick<ProfileSettings, "defaultLanguage">) | null;
  recordings: RecordingData[];
  /** The folders as a tree (see src/lib/folder-tree.ts). */
  folderTree: FolderTree;
  dashboardLoading: boolean;
  dashboardError: string | null;
  /** Re-reads folders and recordings (one get_dashboard_data call). */
  refreshDashboard: () => Promise<void>;
  /** Takes over a display name that has been saved. It doesn't save it. */
  setFullName: (fullName: string) => void;
  /** Takes over a default language that has been saved. It doesn't save it. */
  setDefaultLanguage: (language: string) => void;
}

export const UserDataContext = createContext<UserDataContextValue | undefined>(undefined);

export function useUserData() {
  const ctx = useContext(UserDataContext);
  if (!ctx) throw new Error("useUserData must be used within a UserDataProvider");
  return ctx;
}
