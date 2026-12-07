import { CalendarCheck, Home, Settings, ChevronDown, LogOut, Trash2 } from "lucide-react";
import { Brand } from "@/components/layout/Brand";
import { SidebarChats } from "@/components/layout/SidebarChats";
import { SidebarFolders, useFolderExpansion } from "@/components/layout/SidebarFolders";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn, getUserName, getUserInitials, getUserAvatar } from "@/lib/utils";
import { useState, useMemo } from "react";
import { useChatList } from "@/context/ChatListContext";
import { useAuth } from "@/hooks/useAuth";
import { useUserData } from "@/context/UserDataContext";

export type SidebarView = "dashboard" | "planner" | "chat" | "savedChat" | "folder" | "recording" | "trash" | "settings";

export interface SidebarProps {
  activeView: SidebarView;
  /** The open chat, folder or recording, for those views. */
  activeId?: string;
  /** Navigates to the view's route. Wired to the router by AppShell. */
  onNavigate: (view: SidebarView, id?: string) => void;
  /** Called when something is chosen from a folder's or recording's menu. */
  onItemAction?: () => void;
  className?: string;
}

export function Sidebar({ activeView, activeId, onNavigate, onItemAction, className }: SidebarProps) {
  const [chatsExpanded, setChatsExpanded] = useState(true);
  const [recordingsExpanded, setRecordingsExpanded] = useState(true);
  const { user, signOut } = useAuth();
  const { profile, folderTree, recordings } = useUserData();
  const { chats, error: chatsError } = useChatList();
  const activeFolderId = activeView === "folder" ? activeId : undefined;
  const activeRecordingId = activeView === "recording" ? activeId : undefined;
  // Held here, not in the tree, so it survives collapsing the whole section.
  const expansion = useFolderExpansion(folderTree, recordings, activeFolderId, activeRecordingId);

  const userName = useMemo(() => getUserName(user, profile), [user, profile]);
  const userInitials = useMemo(() => getUserInitials(user, profile), [user, profile]);
  const userAvatar = useMemo(() => getUserAvatar(user, profile), [user, profile]);

  return (
    <aside className={cn("w-72 h-full bg-sidebar border-r border-sidebar-border flex flex-col", className)}>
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
        <Button
          variant={activeView === "planner" ? "sidebarActive" : "sidebar"}
          className="w-full"
          onClick={() => onNavigate("planner")}
        >
          <CalendarCheck className="w-4 h-4 mr-3" />
          Planner
        </Button>

        <SidebarChats
          chats={chats}
          error={chatsError}
          expanded={chatsExpanded}
          onToggle={() => setChatsExpanded(!chatsExpanded)}
          active={activeView === "chat"}
          activeChatId={activeView === "savedChat" ? activeId : undefined}
          onNavigate={onNavigate}
          onItemAction={onItemAction}
        />

        <div className="pt-4">
          <button
            className="w-full flex items-center justify-between px-4 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider hover:text-foreground transition-colors"
            onClick={() => setRecordingsExpanded(!recordingsExpanded)}
          >
            Recordings
            <ChevronDown className={cn("w-4 h-4 transition-transform", recordingsExpanded && "rotate-180")} />
          </button>

          {recordingsExpanded && (
            <SidebarFolders
              tree={folderTree}
              recordings={recordings}
              expansion={expansion}
              activeFolderId={activeFolderId}
              activeRecordingId={activeRecordingId}
              onNavigate={onNavigate}
              onItemAction={onItemAction}
            />
          )}
        </div>

        <div className="space-y-1 pt-4">
          <Button
            variant={activeView === "trash" ? "sidebarActive" : "sidebar"}
            className="w-full"
            onClick={() => onNavigate("trash")}
          >
            <Trash2 className="w-4 h-4 mr-3" />
            Trash
          </Button>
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
