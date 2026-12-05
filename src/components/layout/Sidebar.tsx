import { Home, FileText, Settings, ChevronDown, LogOut, Folder as FolderIcon, ChevronRight } from "lucide-react";
import { Brand } from "@/components/layout/Brand";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn, getUserName, getUserInitials, getUserAvatar } from "@/lib/utils";
import { useState, useMemo } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useUserData } from "@/context/UserDataContext";

interface Recording {
  id: string;
  title: string;
}

export type SidebarView = "dashboard" | "recording" | "settings";

interface SidebarProps {
  recordings: Recording[];
  activeView: string;
  activeRecordingId?: string;
  /** Navigates to the view's route. Wired to the router by AppShell. */
  onNavigate: (view: SidebarView, recordingId?: string) => void;
  className?: string;
}

export function Sidebar({ activeView, activeRecordingId, onNavigate, className }: SidebarProps) {
  const [recordingsExpanded, setRecordingsExpanded] = useState(true);
  const [folderExpandedState, setFolderExpandedState] = useState<Record<string, boolean>>({});
  const { user, signOut } = useAuth();
  const { profile, folders: contextFolders, recordings: contextRecordings } = useUserData();

  const userName = useMemo(() => getUserName(user, profile), [user, profile]);
  const userInitials = useMemo(() => getUserInitials(user, profile), [user, profile]);
  const userAvatar = useMemo(() => getUserAvatar(user, profile), [user, profile]);

  const folders = useMemo(() => {
    return contextFolders.map((folder) => ({
      id: folder.id,
      name: folder.name,
      expanded: folderExpandedState[folder.id] ?? true,
      recordings: contextRecordings
        .filter((rec) => rec.folder_id === folder.id)
        .map((rec) => ({ id: rec.id, title: rec.title })),
    }));
  }, [contextFolders, contextRecordings, folderExpandedState]);

  return (
    <aside className={cn("w-72 h-screen bg-sidebar border-r border-sidebar-border flex flex-col", className)}>
      <div className="p-6">
        <Brand />
      </div>

      <nav className="flex-1 min-h-0 overflow-y-auto px-4 space-y-1">
        <Button
          variant={activeView === "dashboard" ? "sidebarActive" : "sidebar"}
          className="w-full"
          onClick={() => onNavigate("dashboard")}
        >
          <Home className="w-4 h-4 mr-3" />
          Dashboard
        </Button>

        <div className="pt-4">
          <button
            className="w-full flex items-center justify-between px-4 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider hover:text-foreground transition-colors"
            onClick={() => setRecordingsExpanded(!recordingsExpanded)}
          >
            Recordings
            <ChevronDown className={cn("w-4 h-4 transition-transform", recordingsExpanded && "rotate-180")} />
          </button>

          {recordingsExpanded && (
            <div className="mt-1 space-y-1">
              {folders.map((folder) => (
                <div key={folder.id} className="space-y-1">
                  <button
                    className="w-full flex items-center justify-between px-4 py-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                    onClick={() =>
                      setFolderExpandedState((prev) => ({
                        ...prev,
                        [folder.id]: !folder.expanded,
                      }))
                    }
                  >
                    <span className="flex items-center gap-2 truncate">
                      <ChevronRight
                        className={cn(
                          "w-3 h-3 transition-transform",
                          folder.expanded && "rotate-90"
                        )}
                      />
                      <FolderIcon className="w-3 h-3" />
                      <span className="truncate">{folder.name}</span>
                    </span>
                  </button>

                  {folder.expanded && folder.recordings.length > 0 && (
                    <div className="ml-6 space-y-1">
                      {folder.recordings.map((rec) => (
                        <Button
                          key={rec.id}
                          variant={activeRecordingId === rec.id ? "sidebarActive" : "sidebar"}
                          className="w-full text-sm justify-start"
                          onClick={() => onNavigate("recording", rec.id)}
                        >
                          <FileText className="w-4 h-4 mr-3" />
                          <span className="truncate">{rec.title}</span>
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="pt-4">
          <Button
            variant={activeView === "settings" ? "sidebarActive" : "sidebar"}
            className="w-full"
            onClick={() => onNavigate("settings")}
          >
            <Settings className="w-4 h-4 mr-3" />
            Settings
          </Button>
        </div>
      </nav>

      <div className="p-4 border-t border-sidebar-border">
        <div className="flex items-center gap-3 mb-3">
          <Avatar className="h-10 w-10">
            <AvatarImage src={userAvatar} />
            <AvatarFallback>{userInitials}</AvatarFallback>
          </Avatar>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-foreground truncate">{userName}</p>
          </div>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="w-full justify-start text-muted-foreground hover:text-foreground"
          onClick={signOut}
        >
          <LogOut className="w-4 h-4 mr-2" />
          Sign out
        </Button>
      </div>
    </aside>
  );
}
