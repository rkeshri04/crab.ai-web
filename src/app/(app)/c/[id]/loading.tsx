"use client";

import { useParams } from "next/navigation";
import { ChatConversation } from "@/components/chat/ChatConversation";
import { SavedChatSkeleton } from "@/components/loading/ChatSkeletons";
import { LoadingStatus } from "@/components/loading/LoadingStatus";
import { Skeleton } from "@/components/ui/skeleton";
import { useChatAnswers } from "@/context/ChatAnswersContext";
import { useChatList } from "@/context/ChatListContext";
import { useMentionCatalog } from "@/hooks/use-mention-catalog";

/**
 * Shown while the server reads a chat. One this tab has asked something in, such
 * as a chat just started, shows what was asked and answered; any other has its
 * messages still to come.
 */
export default function SavedChatLoading() {
  const { id } = useParams<{ id: string }>();
  const { threads, stop } = useChatAnswers();
  const { chats } = useChatList();
  const catalog = useMentionCatalog();
  const thread = threads[id];
  const title = chats.find((c) => c.id === id)?.title;

  if (!thread) return <SavedChatSkeleton title={title ?? null} catalog={catalog} />;

  return (
    <>
      <LoadingStatus>Loading chat…</LoadingStatus>
      <ChatConversation
        key={id}
        title={title ?? "Chat"}
        // The height of the three dots, which would otherwise push the messages down.
        menu={<Skeleton className="h-8 w-8 shrink-0" />}
        thread={thread}
        catalog={catalog}
        loading
        onSend={async () => null}
        onStop={() => stop(id)}
      />
    </>
  );
}
