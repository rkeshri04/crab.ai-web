import { ChatMenu } from "@/components/chat/ChatMenu";
import { AppLink, pendingPulse } from "@/components/layout/AppLink";
import { Button } from "@/components/ui/button";
import { formatChatTime, type ChatListItem } from "@/lib/chat/chats";
import { chatHref } from "@/lib/routes";
import { cn } from "@/lib/utils";

interface ChatListProps {
  chats: ChatListItem[];
  /** The viewer's clock; null until it can be used (the server's would differ). */
  now: number | null;
  hasMore: boolean;
  loading: boolean;
  error: string | null;
  onShowMore: () => Promise<void>;
  onRetry: () => Promise<void>;
}

/** The recent chats under the composer on /chat. */
export function ChatList({ chats, now, hasMore, loading, error, onShowMore, onRetry }: ChatListProps) {
  if (chats.length === 0 && error === null) return null;

  return (
    <section aria-labelledby="recent-chats" className="space-y-3">
      <h2 id="recent-chats" className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        Recent chats
      </h2>
      {error !== null && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
          {error}
          <Button variant="outline" size="sm" disabled={loading} onClick={onRetry}>
            Try again
          </Button>
        </div>
      )}
      {chats.length > 0 && (
        <ul className="divide-y divide-border rounded-xl border border-border bg-card shadow-sm">
          {chats.map((chat) => (
            <li key={chat.id} className="flex items-center gap-2 pr-2">
              <AppLink
                href={chatHref(chat.id)}
                className={cn(
                  "flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3 rounded-xl px-4 py-3 text-sm hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-[pending]:bg-primary/5 data-[pending]:text-primary",
                  pendingPulse,
                )}
              >
                <span className="min-w-0 truncate font-medium">{chat.title}</span>
                <span className="text-xs text-muted-foreground">{now === null ? "" : formatChatTime(chat.updatedAt, now)}</span>
              </AppLink>
              <ChatMenu id={chat.id} title={chat.title} />
            </li>
          ))}
        </ul>
      )}
      {hasMore && (
        <Button variant="outline" size="sm" disabled={loading} busyLabel="Loading…" onClick={onShowMore}>
          Show more
        </Button>
      )}
    </section>
  );
}
