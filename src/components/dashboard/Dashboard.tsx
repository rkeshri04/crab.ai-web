import { useMemo, useState, type ReactNode } from "react";
import { Plus } from "lucide-react";
import { FolderBreadcrumbs } from "@/components/folder/FolderBreadcrumbs";
import { FolderCard } from "@/components/folder/FolderCard";
import { ItemMenu } from "@/components/folder/ItemMenu";
import { NewFolderModal } from "@/components/folder/NewFolderModal";
import { PageFrame } from "@/components/layout/PageFrame";
import { RecordingCard } from "@/components/recordings/RecordingCard";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useUserData } from "@/context/UserDataContext";
import { useAuth } from "@/hooks/useAuth";
import type { RecordingData } from "@/lib/dashboard";
import { countContents, pathLabel, pathTo } from "@/lib/folder-tree";
import { useIsClient } from "@/lib/use-is-client";
import { cn } from "@/lib/utils";
import { FOLDER_TOO_DEEP, MAX_FOLDER_DEPTH } from "@/lib/validation";

interface DashboardProps {
  /** The open folder, which must be in the tree; null for the top level ("/"). */
  folderId: string | null;
  /** Holds back the actions while the page is still loading. */
  pending?: boolean;
  /** Every recording; a folder shows those directly in it. */
  recordings: RecordingData[];
  onNewRecording: () => void;
  onSelectRecording: (id: string) => void;
  /** Creates a folder in the open one. Resolves with the error to show, or null. */
  onCreateFolder: (name: string) => Promise<string | null>;
  /** Shown above the folders: anything that needs the user's attention. */
  notice?: ReactNode;
}

/**
 * What is directly in one folder: its subfolders and recordings. At the top
 * level: the top-level folders and all recordings.
 */
export function Dashboard({ folderId, pending, recordings, onNewRecording, onSelectRecording, onCreateFolder, notice }: DashboardProps) {
  const { user } = useAuth();
  const isClient = useIsClient();
  const { profile, folderTree, dashboardLoading, dashboardError } = useUserData();

  const [isNewFolderOpen, setIsNewFolderOpen] = useState(false);

  const path = pathTo(folderTree, folderId);
  const folder = path.at(-1);
  const subfolders = folderTree.childrenOf.get(folderId) ?? [];
  const contents = useMemo(() => countContents(folderTree, recordings), [folderTree, recordings]);
  const shownRecordings = folderId === null ? recordings : recordings.filter((r) => r.folder_id === folderId);
  const hasFolders = folderTree.byId.size > 0;
  const atMaxDepth = path.length >= MAX_FOLDER_DEPTH;

  // Why New Folder is disabled, said next to it.
  const newFolderHint = atMaxDepth ? FOLDER_TOO_DEEP : null;

  // Beside a folder's dots, the two buttons need narrower sides to share a phone's width.
  const headerButtonClass = folder && "max-sm:px-3";

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return "Good morning";
    if (hour < 18) return "Good afternoon";
    return "Good evening";
  };

  const getUserFirstName = () => {
    if (profile?.displayName) {
      return profile.displayName.split(" ")[0];
    }
    if (!user) return "there";
    const metadata = user.user_metadata;
    if (metadata?.full_name) {
      return metadata.full_name.split(" ")[0];
    }
    if (metadata?.name) {
      return metadata.name.split(" ")[0];
    }
    return user.email?.split("@")[0] || "there";
  };

  return (
    <PageFrame
      className="max-w-6xl"
      header={
        <>
          {folder && <FolderBreadcrumbs key={folder.id} path={path} className="mb-4" />}

          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between mb-6">
            <div className="min-w-0">
              <h1 className="text-3xl font-bold text-foreground mb-2 [overflow-wrap:anywhere]">
                {/* The greeting uses the viewer's clock, so it waits for the browser (a non-breaking space keeps the height). */}
                {folder ? folder.name : isClient ? `${getGreeting()}, ${getUserFirstName()}` : "\u00a0"}
              </h1>
              {!folder && <p className="text-muted-foreground">Manage your voice notes and transcripts.</p>}
            </div>
            <div className="flex shrink-0 flex-col gap-2 sm:items-end">
              <div className="flex flex-wrap items-center gap-2">
                {folder && (
                  <ItemMenu kind="folder" id={folder.id} name={folder.name} disabled={pending} className="h-10 w-10 rounded-lg border border-input bg-background" />
                )}
                <Button
                  variant="outline"
                  onClick={() => setIsNewFolderOpen(true)}
                  disabled={pending || atMaxDepth}
                  className={cn(headerButtonClass)}
                  aria-describedby={newFolderHint ? "new-folder-hint" : undefined}
                >
                  <Plus className="w-4 h-4 mr-2" />
                  New Folder
                </Button>
                {/* A recording is saved in a folder. With none at all, the alert below explains. */}
                <Button size="lg" onClick={onNewRecording} disabled={pending || !hasFolders} className={cn(headerButtonClass)}>
                  <Plus className="w-5 h-5 mr-2" />
                  New Recording
                </Button>
              </div>
              {newFolderHint && (
                <p id="new-folder-hint" className="text-xs text-muted-foreground">
                  {newFolderHint}
                </p>
              )}
            </div>
          </div>
        </>
      }
    >
      {dashboardError && (
        <Alert className="mb-4" variant="destructive">
          <AlertTitle>Something went wrong</AlertTitle>
          <AlertDescription>{dashboardError}</AlertDescription>
        </Alert>
      )}

      {notice}

      {!dashboardLoading && !hasFolders && (
        <Alert className="mb-6" variant="default">
          <AlertTitle>Create a folder first</AlertTitle>
          <AlertDescription>
            You need at least one folder before you can create recordings. Click &quot;New Folder&quot; to get started.
          </AlertDescription>
        </Alert>
      )}

      {subfolders.length > 0 && (
        <section className="mb-8">
          <div className="flex items-center justify-between mb-3">
            <h2 id="folders-heading" className="text-lg font-semibold">
              Folders
            </h2>
            {dashboardLoading && <span className="text-xs text-muted-foreground">Refreshing…</span>}
          </div>
          <ul aria-labelledby="folders-heading" className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {subfolders.map((subfolder) => (
              <li key={subfolder.id} className="min-w-0">
                <FolderCard folder={subfolder} contents={contents.get(subfolder.id)!} pending={pending} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {shownRecordings.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold mb-3">Recordings</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {shownRecordings.map((recording) => (
              <RecordingCard
                key={recording.id}
                {...recording}
                pending={pending}
                folderPath={folderId === null ? pathTo(folderTree, recording.folder_id ?? null) : undefined}
                onClick={() => onSelectRecording(recording.id)}
              />
            ))}
          </div>
        </section>
      )}

      {folder && subfolders.length === 0 && shownRecordings.length === 0 && (
        <p className="rounded-lg border border-dashed border-border bg-card/50 p-8 text-center text-muted-foreground">
          This folder is empty. {atMaxDepth ? "Start a recording" : "Add a folder or start a recording"} to fill it.
        </p>
      )}

      <NewFolderModal open={isNewFolderOpen} onClose={() => setIsNewFolderOpen(false)} location={pathLabel(path)} onCreate={onCreateFolder} />
    </PageFrame>
  );
}
