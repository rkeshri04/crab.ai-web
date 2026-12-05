"use client";

import { useParams } from "next/navigation";
import { ChatConversation } from "@/components/chat/ChatConversation";
import { useChatAnswers } from "@/context/ChatAnswersContext";
import { useChatList } from "@/context/ChatListContext";
import { useMentionCatalog } from "@/lib/use-mention-catalog";

/**
 * Shown while the server reads a chat. One this tab has asked something in, such
 * as a chat just started, is shown straight away.
 */
export default function SavedChatLoading() {
  const { id } = useParams<{ id: string }>();
  const { threads, stop } = useChatAnswers();
  const { chats } = useChatList();
  const catalog = useMentionCatalog();
  const thread = threads[id];

  if (!thread) {
    return (
      <p role="status" className="flex h-full items-center justify-center text-muted-foreground">
        Loading chat…
      </p>
    );
  }

  return (
    <ChatConversation
      key={id}
      title={chats.find((c) => c.id === id)?.title ?? "Chat"}
      thread={thread}
      catalog={catalog}
      loading
      onSend={async () => null}
      onStop={() => stop(id)}
    />
  );
}
