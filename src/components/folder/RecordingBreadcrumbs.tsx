import { FolderBreadcrumbs } from "@/components/folder/FolderBreadcrumbs";
import { useUserData } from "@/context/UserDataContext";
import { folderOfRecording, pathTo } from "@/lib/folder-tree";

/**
 * The way from Home to a recording's folder. It follows the dashboard data, as
 * the sidebar does, so it shows while the recording itself is still loading.
 */
export function RecordingBreadcrumbs({ recordingId }: { recordingId: string }) {
  const { recordings, folderTree } = useUserData();
  const folderId = folderOfRecording(folderTree, recordings, recordingId);

  return <FolderBreadcrumbs key={folderId ?? "home"} path={pathTo(folderTree, folderId)} recordingId={recordingId} className="mb-4" />;
}
