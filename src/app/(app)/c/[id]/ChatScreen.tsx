"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChatConversation } from "@/components/chat/ChatConversation";
import { ChatMenu } from "@/components/chat/ChatMenu";
import { useChatAnswers } from "@/context/ChatAnswersContext";
import { useChatList } from "@/context/ChatListContext";
import { useMentionCatalog } from "@/hooks/use-mention-catalog";
import { visibleThread } from "@/lib/chat/chat-thread";
import type { ChatDetail } from "@/lib/chat/chats";
import { getTranscript } from "@/server/actions/recordings";
import { PlannerSuggestions } from "./PlannerSuggestions";

/** A saved chat, with what the server read and what this tab has asked since. */
export function ChatScreen({ chat }: { chat: ChatDetail }) {
  const router = useRouter();
  const { threads, startedChatId, clearStartedChat, send, retry, stop } = useChatAnswers();
  const { chats } = useChatList();
  const catalog = useMentionCatalog();
  const [checking, startChecking] = useTransition();
  // Counts the items added from here, so that every card looks at the Planner again.
  const [added, setAdded] = useState(0);
  // Just started from /chat: the focus carries on to the follow-up.
  const [autoFocus] = useState(() => startedChatId === chat.id);
  useEffect(() => {
    if (startedChatId === chat.id) clearStartedChat();
  }, [startedChatId, chat.id, clearStartedChat]);

  const thread = visibleThread(chat.messages, threads[chat.id]);
  // The list is brought up to date after a rename; an old chat may not be in it.
  const title = chats.find((c) => c.id === chat.id)?.title ?? chat.title;

  return (
    <ChatConversation
      title={title}
      menu={<ChatMenu id={chat.id} title={title} />}
      thread={thread}
      catalog={catalog}
      pendingElsewhere={thread.fromServer && chat.answerStartedAt !== null}
      autoFocus={autoFocus}
      onSend={async (message, mentions) => (await send({ chatId: chat.id, message, mentions, before: thread.messages })).error ?? null}
      onStop={() => stop(chat.id)}
      onRetry={() => retry(chat.id, thread.messages)}
      onCheckAgain={() => startChecking(() => router.refresh())}
      checking={checking}
      loadTranscript={getTranscript}
      renderSuggestions={(suggestions, context) => (
        <PlannerSuggestions suggestions={suggestions} context={context} added={added} onAdded={() => setAdded((count) => count + 1)} />
      )}
    />
  );
}
