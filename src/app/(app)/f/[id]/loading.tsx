"use client";

import { useParams } from "next/navigation";
import { LoadingStatus } from "@/components/loading/LoadingStatus";
import { DashboardSkeleton } from "@/components/loading/DashboardSkeleton";
import { useUserData } from "@/context/UserDataContext";
import { DashboardScreen } from "../../DashboardScreen";

/**
 * Shown while the server checks a folder: the folder as the dashboard data
 * already has it, or a skeleton if it doesn't. Its actions wait for the real
 * page, which replaces this one (and would close a dialog opened here).
 */
export default function FolderLoading() {
  const { id } = useParams<{ id: string }>();
  const { folderTree } = useUserData();
  if (!folderTree.byId.has(id)) return <DashboardSkeleton />;

  return (
    <>
      <LoadingStatus>Loading folder…</LoadingStatus>
      <DashboardScreen folderId={id} pending />
    </>
  );
}
