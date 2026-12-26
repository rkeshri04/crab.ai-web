import { CalendarCheck, Home, ChevronDown, PanelLeft, Trash2 } from "lucide-react";
import { AccountMenu } from "@/components/layout/AccountMenu";
import { AppLink, pendingPulse } from "@/components/layout/AppLink";
import { Brand } from "@/components/layout/Brand";
import { SidebarChats } from "@/components/layout/SidebarChats";
import { SidebarFolders, useFolderExpansion } from "@/components/layout/SidebarFolders";
import { SidebarRail } from "@/components/layout/SidebarRail";
import { SidebarToggle } from "@/components/layout/SidebarToggle";
import { sectionClass, sectionListClass } from "@/components/layout/sidebar-rows";
import { Button } from "@/components/ui/button";
import { cn, getUserName, getUserInitials, getUserAvatar } from "@/lib/utils";
import { useState, useMemo } from "react";
import { useSidebarPeek } from "@/components/layout/use-sidebar-peek";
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
  id?: string;
  /** A strip of icons instead of the whole sidebar. */
  collapsed?: boolean;
  /** Where the sidebar can be collapsed; without it, as in the phone menu, it is only itself. */
  onCollapsedChange?: (collapsed: boolean) => void;
  className?: string;
}

/** What is open or closed in it is held here, so it survives collapsing to the strip and back. */
export function Sidebar({ activeView, activeId, onNavigate, onUsage, onItemAction, id, collapsed, onCollapsedChange, className }: SidebarProps) {
  const [chatsExpanded, setChatsExpanded] = useState(true);
  const [recordingsExpanded, setRecordingsExpanded] = useState(true);
  const { user, signOut } = useAuth();
  const { profile, folderTree, recordings } = useUserData();
  const { chats, error: chatsError } = useChatList();
  const activeFolderId = activeView === "folder" ? activeId : undefined;
  const activeRecordingId = activeView === "recording" ? activeId : undefined;
  // Held here, not in the tree, so it survives collapsing the whole section.
  const expansion = useFolderExpansion(folderTree, recordings, activeFolderId, activeRecordingId);

  const dockable = onCollapsedChange !== undefined;
  const { peek, ref: asideRef, show: showPeek } = useSidebarPeek(dockable && !!collapsed);

  const userName = useMemo(() => getUserName(user, profile), [user, profile]);
  const userInitials = useMemo(() => getUserInitials(user, profile), [user, profile]);
  const userAvatar = useMemo(() => getUserAvatar(user, profile), [user, profile]);

  const accountMenu = (compact: boolean) => (
    <AccountMenu
      name={userName}
      initials={userInitials}
      avatar={userAvatar}
      compact={compact}
      settingsActive={activeView === "settings"}
      onNavigate={onNavigate}
      onUsage={(focusAfter) => {
        onItemAction?.();
        onUsage(focusAfter);
      }}
      onSignOut={signOut}
    />
  );

  // Away, it waits off the left edge, so that it can slide in.
  const shown = !collapsed || peek === "shown";
  // Brought out for a while, it floats under the strip's button and has no header of its own.
  const floating = peek !== null;

  const sidebar = (
    <aside
      ref={asideRef}
      id={id}
      className={cn(
        "w-72 h-full bg-sidebar border-r border-sidebar-border flex flex-col",
        dockable && "absolute h-auto w-[var(--sidebar-width)] duration-200 motion-reduce:transition-none",
        dockable && (floating ? "bottom-2 left-2 top-[3.75rem] rounded-xl border shadow-xl dark:border-input dark:ring-1 dark:ring-input" : "inset-y-0 left-0"),
        // Visibility transitions only on the way out: on the way in, the button that takes the focus must be there at once.
        // Floating, it stands a little off the edge, which it has to clear too.
        dockable && !shown && ["invisible transition-[transform,visibility]", floating ? "-translate-x-[calc(100%+0.5rem)]" : "-translate-x-full"],
        dockable && shown && (floating ? "visible transition-transform" : "visible transition-[transform,top,bottom,left,border-radius]"),
        className,
      )}
    >
      <div
        className={cn(
          "flex shrink-0 items-center justify-between gap-2 pl-6 pr-3",
          // It grows as a floating sidebar is locked open, which keeps what is under it in place.
          floating ? "invisible h-0 overflow-hidden opacity-0" : "h-16 transition-[height,opacity] duration-200 motion-reduce:transition-none",
        )}
      >
        <Brand nameOnly />
        {dockable && (
          <SidebarToggle data-sidebar-collapse label="Close sidebar" icon={PanelLeft} tooltip="below" onClick={() => onCollapsedChange(true)} />
        )}
      </div>

      <nav className={cn("flex flex-1 min-h-0 flex-col overflow-y-auto px-4 pb-2", floating && "pt-3")}>
        <div className="shrink-0 space-y-1">
          <Button asChild variant={activeView === "dashboard" ? "sidebarActive" : "sidebar"} className={cn("w-full", pendingPulse)}>
            <AppLink href={"/"} aria-current={activeView === "dashboard" ? "page" : undefined} onNavigate={onNavigate}>
              <Home className="w-4 h-4 mr-3" />
              Home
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
        {accountMenu(false)}
      </div>
    </aside>
  );

  if (!dockable) return sidebar;

  return (
    // The room the sidebar takes beside the page. Its width slides between the two, except while it is dragged.
    <div
      data-sidebar-dock
      className={cn(
        "relative z-30 hidden shrink-0 transition-[width] duration-200 group-data-[resizing]/shell:transition-none motion-reduce:transition-none md:flex",
        collapsed ? "w-14" : "w-[var(--sidebar-width)]",
      )}
    >
      <SidebarRail
        activeView={activeView}
        account={accountMenu(true)}
        onPeek={showPeek}
        bare={peek === "shown"}
        onExpand={() => onCollapsedChange(false)}
        // Folders have no page of their own, so the way to them is the open sidebar.
        onOpenRecordings={() => {
          setRecordingsExpanded(true);
          onCollapsedChange(false);
        }}
        // It stays until the closing sidebar has uncovered it, and while the opening one covers it.
        className={collapsed ? "visible" : "invisible transition-[visibility] duration-200 motion-reduce:transition-none"}
      />
      {sidebar}
    </div>
  );
}
