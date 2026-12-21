import { ChevronDown, MessageSquare } from "lucide-react";
import { ChatMenu } from "@/components/chat/ChatMenu";
import { AppLink, pendingPulse } from "@/components/layout/AppLink";
import { rowButtonClass, rowClass, rowMenuClass, sectionClass, sectionListClass } from "@/components/layout/sidebar-rows";
import { CHAT_PAGE_SIZE, type ChatListItem } from "@/lib/chat/chats";
import { chatHref, NEW_CHAT_HREF } from "@/lib/routes";
import { cn } from "@/lib/utils";

interface SidebarChatsProps {
  chats: readonly ChatListItem[];
  error: string | null;
  expanded: boolean;
  onToggle: () => void;
  /** /chat itself is open. */
  active: boolean;
  activeChatId?: string;
  onNavigate?: () => void;
  onItemAction?: () => void;
}

/** The Chat section: its name opens /chat, and the arrow beside it shows or hides the recent chats. */
export function SidebarChats({ chats, error, expanded, onToggle, active, activeChatId, onNavigate, onItemAction }: SidebarChatsProps) {
  return (
    <div className={sectionClass}>
      <div className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        <AppLink
          href={NEW_CHAT_HREF}
          className={cn(
            "flex-1 rounded-md px-4 py-2 text-left uppercase tracking-wider hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            active && "bg-sidebar-accent text-sidebar-accent-foreground",
            pendingPulse,
          )}
          aria-current={active ? "page" : undefined}
          onNavigate={onNavigate}
        >
          Chat
        </AppLink>
        <button
          type="button"
          className="flex h-8 w-12 shrink-0 items-center justify-center rounded-md hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          aria-expanded={expanded}
          aria-label={expanded ? "Collapse chats" : "Expand chats"}
          onClick={onToggle}
        >
          <ChevronDown aria-hidden className={cn("w-4 h-4 transition-transform", expanded && "rotate-180")} />
        </button>
      </div>

      {expanded && (
        <ul className={cn("mt-1 space-y-1", sectionListClass)}>
          {chats.slice(0, CHAT_PAGE_SIZE).map((chat) => {
            const current = activeChatId === chat.id;
            return (
              <li key={chat.id}>
                <div className={cn(rowClass(current), !current && "font-medium")}>
                  <AppLink
                    href={chatHref(chat.id)}
                    className={cn(rowButtonClass, "pl-4 pr-1", pendingPulse)}
                    aria-current={current ? "page" : undefined}
                    title={chat.title}
                    onNavigate={onNavigate}
                  >
                    <MessageSquare aria-hidden className="w-4 h-4 shrink-0" />
                    <span className="truncate">{chat.title}</span>
                  </AppLink>
                  <ChatMenu id={chat.id} title={chat.title} onChoose={onItemAction} className={cn("h-9", rowMenuClass)} />
                </div>
              </li>
            );
          })}
          <li>
            {error !== null && chats.length === 0 ? (
              <p className="px-4 py-2 text-sm text-destructive">{error}</p>
            ) : chats.length === 0 ? (
              <p className="px-4 py-2 text-sm text-muted-foreground">No chats yet</p>
            ) : (
              <div className={rowClass(false)}>
                <AppLink href={NEW_CHAT_HREF} className={cn(rowButtonClass, "px-4", pendingPulse)} onNavigate={onNavigate}>
                  All chats
                </AppLink>
              </div>
            )}
          </li>
        </ul>
      )}
    </div>
  );
}
