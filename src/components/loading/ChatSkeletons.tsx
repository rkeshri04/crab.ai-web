import { ChatComposer } from "@/components/chat/ChatComposer";
import { ChatFrame } from "@/components/chat/ChatConversation";
import { LoadingStatus } from "@/components/loading/LoadingStatus";
import { Skeleton } from "@/components/ui/skeleton";
import type { MentionCatalog } from "@/lib/chat/mentions";

/**
 * A saved chat whose messages haven't been read, with the composer held back.
 * The title is shown if the chat list has it.
 */
export function SavedChatSkeleton({ title, catalog }: { title: string | null; catalog: MentionCatalog }) {
  return (
    <ChatFrame
      title={title}
      // The height of the three dots, which would otherwise push the messages down.
      menu={<Skeleton className="h-8 w-8 shrink-0" />}
      composer={<ChatComposer placeholder="Ask a follow-up…" catalog={catalog} onSend={async () => null} disabled />}
    >
      <LoadingStatus>Loading chat…</LoadingStatus>
      <div className="min-h-0 flex-1 overflow-hidden">
        <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-4 md:px-8">
          <Skeleton className="ml-auto h-9 w-3/5" />
          <div className="space-y-3 rounded-xl border border-border bg-card px-4 py-3 shadow-sm">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        </div>
      </div>
    </ChatFrame>
  );
}

/**
 * "/chat" before it is here. The block is centred on the page, so it has as many
 * rows as the chat list will, or everything would move.
 */
export function ChatHomeSkeleton({ chats, hasMore }: { chats: number; hasMore: boolean }) {
  return (
    <div className="flex min-h-full flex-col justify-center px-4 py-8 md:px-8">
      <LoadingStatus>Loading chat…</LoadingStatus>
      <div className="mx-auto w-full max-w-2xl space-y-8">
        <div className="space-y-4">
          <Skeleton className="mx-auto h-8 w-72 max-w-full md:h-9" />
          <div>
            <div className="rounded-xl border border-input bg-card p-2 shadow-sm">
              <div className="h-9 px-2 py-2 md:h-8 md:py-1.5">
                <Skeleton className="h-5 w-1/2" />
              </div>
              <div className="flex h-10 items-center justify-between">
                <Skeleton className="h-8 w-8" />
                <Skeleton className="h-10 w-10" />
              </div>
            </div>
            <Skeleton className="mt-4 h-5 w-36" />
          </div>
        </div>
        {chats > 0 && (
          <div className="space-y-3">
            <Skeleton className="h-5 w-28" />
            <div className="divide-y divide-border rounded-xl border border-border bg-card shadow-sm">
              {Array.from({ length: chats }, (_, row) => (
                <div key={row} className="flex h-11 items-center px-4">
                  <Skeleton className="h-4 w-2/5" />
                </div>
              ))}
            </div>
            {hasMore && <Skeleton className="h-9 w-24" />}
          </div>
        )}
      </div>
    </div>
  );
}
