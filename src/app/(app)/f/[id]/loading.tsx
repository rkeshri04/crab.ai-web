"use client";

import { useParams } from "next/navigation";
import { useUserData } from "@/context/UserDataContext";
import { DashboardScreen } from "../../DashboardScreen";

/**
 * Shown the moment a folder is clicked, while the server checks it: the folder
 * as the dashboard data already has it. Its actions wait for the real page,
 * which replaces this one (and would close a dialog opened here).
 */
export default function FolderLoading() {
  const { id } = useParams<{ id: string }>();
  const { folderTree } = useUserData();
  if (!folderTree.byId.has(id)) return null;

  return <DashboardScreen folderId={id} pending />;
}
