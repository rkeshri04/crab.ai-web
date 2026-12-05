import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RecordingCard } from "@/components/recordings/RecordingCard";
import { useAuth } from "@/hooks/useAuth";
import { useUserData } from "@/context/UserDataContext";
import { useState, type ReactNode } from "react";
import { NewFolderModal } from "@/components/folder/NewFolderModal";
import type { Folder } from "@/lib/dashboard";
import { useIsClient } from "@/lib/use-is-client";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { cn } from "@/lib/utils";

interface Recording {
  id: string;
  title: string;
  preview: string;
  date: string;
  duration: string;
  status: "ready" | "processing" | "recording";
  folder_id?: string | null;
}

interface DashboardProps {
  recordings: Recording[];
  onNewRecording: () => void;
  onSelectRecording: (id: string) => void;
  /** Creates the folder (rejects on failure). */
  onCreateFolder: (name: string) => Promise<void>;
  /** Shown above the folders: anything that needs the user's attention. */
  notice?: ReactNode;
}

export function Dashboard({ recordings, onNewRecording, onSelectRecording, onCreateFolder, notice }: DashboardProps) {
  const { user } = useAuth();
  const isClient = useIsClient();
  const {
    profile,
    folders,
    selectedFolderId,
    setSelectedFolderId,
    dashboardLoading,
    dashboardError,
    refreshDashboard,
  } = useUserData();

  const [isNewFolderOpen, setIsNewFolderOpen] = useState(false);

  const handleCreateFolder = async (name: string) => {
    try {
      await onCreateFolder(name);
      await refreshDashboard();
      setIsNewFolderOpen(false);
    } catch (error) {
      console.error("Failed to create folder:", error);
    }
  };

  const handleFolderClick = (folder: Folder) => {
    if (folder.id !== selectedFolderId) {
      setSelectedFolderId(folder.id);
    }
  };

  const filteredRecordings = selectedFolderId
    ? recordings.filter((r) => r.folder_id === selectedFolderId)
    : recordings;

  const canCreateRecording = folders.length > 0 && !!selectedFolderId;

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
    <div className="p-4 md:p-8 max-w-6xl mx-auto">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between mb-8">
        <div>
          <h1 className="text-3xl font-bold text-foreground mb-2">
            {/* Uses the viewer's clock, so it waits for the browser (a non-breaking space keeps the height). */}
            {isClient ? `${getGreeting()}, ${getUserFirstName()}` : "\u00a0"}
          </h1>
          <p className="text-muted-foreground">
            Manage your voice notes and transcripts.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => setIsNewFolderOpen(true)}>
            <Plus className="w-4 h-4 mr-2" />
            New Folder
          </Button>
          <Button size="lg" onClick={onNewRecording} disabled={!canCreateRecording}>
            <Plus className="w-5 h-5 mr-2" />
            New Recording
          </Button>
        </div>
      </div>

      {dashboardError && (
        <Alert className="mb-4" variant="destructive">
          <AlertTitle>Something went wrong</AlertTitle>
          <AlertDescription>{dashboardError}</AlertDescription>
        </Alert>
      )}

      {notice}

      {!dashboardLoading && folders.length === 0 && (
        <Alert className="mb-6" variant="default">
          <AlertTitle>Create a folder first</AlertTitle>
          <AlertDescription>
            You need at least one folder before you can create recordings. Click &quot;New Folder&quot; to get started.
          </AlertDescription>
        </Alert>
      )}

      {folders.length > 0 && (
        <div className="mb-8">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-semibold">Folders</h2>
            {dashboardLoading && (
              <span className="text-xs text-muted-foreground">Refreshing…</span>
            )}
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {folders.map((folder) => (
              <div
                key={folder.id}
                className={cn(
                  "border rounded-lg p-3 cursor-pointer transition-colors",
                  selectedFolderId === folder.id ? "bg-accent border-primary" : "hover:bg-accent"
                )}
                onClick={() => handleFolderClick(folder)}
              >
                <div className="font-medium truncate">{folder.name}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {filteredRecordings.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredRecordings.map((recording) => (
            <RecordingCard
              key={recording.id}
              {...recording}
              onClick={() => onSelectRecording(recording.id)}
            />
          ))}
        </div>
      )}

      <NewFolderModal
        open={isNewFolderOpen}
        onClose={() => setIsNewFolderOpen(false)}
        onCreate={handleCreateFolder}
      />
    </div>
  );
}
