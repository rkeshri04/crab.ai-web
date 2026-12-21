import { CalendarCheck, Home, ChevronDown, Trash2 } from "lucide-react";
import { AccountMenu } from "@/components/layout/AccountMenu";
import { AppLink, pendingPulse } from "@/components/layout/AppLink";
import { Brand } from "@/components/layout/Brand";
import { SidebarChats } from "@/components/layout/SidebarChats";
import { SidebarFolders, useFolderExpansion } from "@/components/layout/SidebarFolders";
import { sectionClass, sectionListClass } from "@/components/layout/sidebar-rows";
import { Button } from "@/components/ui/button";
import { cn, getUserName, getUserInitials, getUserAvatar } from "@/lib/utils";
import { useState, useMemo } from "react";
import { useChatList } from "@/context/ChatListContext";
import { useAuth } from "@/hooks/useAuth";
import { useUserData } from "@/context/UserDataContext";
import { PLANNER_HREF } from "@/lib/routes";

export type SidebarView = "dashboard" | "planner" | "chat" | "savedChat" | "folder" | "recording" | "trash" | "settings";

export interface SidebarProps {
  activeView: SidebarView;
  /** The open chat, folder or recording, for those views. */
  activeId?: string;
  /** Called when a link to a page is followed (the phone menu closes itself). */
  onNavigate?: () => void;
  onUsage: (focusAfter: HTMLElement | null) => void;
  /** Called when something is chosen from a menu that opens a dialog. */
  onItemAction?: () => void;
  className?: string;
}

export function Sidebar({ activeView, activeId, onNavigate, onUsage, onItemAction, className }: SidebarProps) {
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

      <nav className="flex flex-1 min-h-0 flex-col overflow-y-auto px-4 pb-2">
        <div className="shrink-0 space-y-1">
          <Button asChild variant={activeView === "dashboard" ? "sidebarActive" : "sidebar"} className={cn("w-full", pendingPulse)}>
            <AppLink href={"/"} aria-current={activeView === "dashboard" ? "page" : undefined} onNavigate={onNavigate}>
              <Home className="w-4 h-4 mr-3" />
              Dashboard
            </AppLink>
          </Button>
          <Button asChild variant={activeView === "planner" ? "sidebarActive" : "sidebar"} className={cn("w-full", pendingPulse)}>
            <AppLink href={PLANNER_HREF} aria-current={activeView === "planner" ? "page" : undefined} onNavigate={onNavigate}>
              <CalendarCheck className="w-4 h-4 mr-3" />
              Planner
            </AppLink>
          </Button>
        </div>

        {/* Grid rows share the height evenly, but a short list takes only what it needs. */}
        <div className="grid shrink-0 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,auto)_minmax(0,auto)] content-start [@media(min-height:40rem)]:min-h-0 [@media(min-height:40rem)]:shrink">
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

          <div className={sectionClass}>
            <button
              className="w-full flex items-center justify-between px-4 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider hover:text-foreground transition-colors"
              onClick={() => setRecordingsExpanded(!recordingsExpanded)}
            >
              Recordings
              <ChevronDown className={cn("w-4 h-4 transition-transform", recordingsExpanded && "rotate-180")} />
            </button>

            {recordingsExpanded && (
              <div className={sectionListClass}>
                <SidebarFolders
                  tree={folderTree}
                  recordings={recordings}
                  expansion={expansion}
                  activeFolderId={activeFolderId}
                  activeRecordingId={activeRecordingId}
                  onNavigate={onNavigate}
                  onItemAction={onItemAction}
                />
              </div>
            )}
          </div>
        </div>
      </nav>

      <div className="space-y-1 p-2 border-t border-sidebar-border">
        {/* The padding lines Trash up with the items at the top. */}
        <div className="px-2">
          <Button asChild variant={activeView === "trash" ? "sidebarActive" : "sidebar"} className={cn("w-full", pendingPulse)}>
            <AppLink href={"/trash"} aria-current={activeView === "trash" ? "page" : undefined} onNavigate={onNavigate}>
              <Trash2 className="w-4 h-4 mr-3" />
              Trash
            </AppLink>
          </Button>
        </div>
        <AccountMenu
          name={userName}
          initials={userInitials}
          avatar={userAvatar}
          settingsActive={activeView === "settings"}
          onNavigate={onNavigate}
          onUsage={(focusAfter) => {
            onItemAction?.();
            onUsage(focusAfter);
          }}
          onSignOut={signOut}
        />
      </div>
    </aside>
  );
}
