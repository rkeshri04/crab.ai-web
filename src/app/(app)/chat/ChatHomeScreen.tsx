"use client";

import { useEffect, useRef, useState } from "react";
import { ChatComposer } from "@/components/chat/ChatComposer";
import { ChatList } from "@/components/chat/ChatList";
import { useChatAnswers } from "@/context/ChatAnswersContext";
import { useChatList } from "@/context/ChatListContext";
import { useNavigation } from "@/context/NavigationContext";
import { useIsClient } from "@/hooks/use-is-client";
import { useMentionCatalog } from "@/hooks/use-mention-catalog";
import { chatHref } from "@/lib/routes";
import type { StoredMention } from "@/lib/validation";

/** "/chat": a new question about all lectures, with the recent chats under it. */
export function ChatHomeScreen() {
  const { navigate } = useNavigation();
  const { send } = useChatAnswers();
  const { chats, hasMore, loading, error, refresh, showMore } = useChatList();
  const isClient = useIsClient();
  const catalog = useMentionCatalog();
  const [openedAt] = useState(() => Date.now());
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const start = async (message: string, mentions: StoredMention[]) => {
    const result = await send({ chatId: null, message, mentions, before: [] });
    if (result.error !== undefined) return result.error;
    // Not if the user has gone elsewhere while it was being sent.
    if (mounted.current) navigate(chatHref(result.data.chatId), { samePage: true });
    return null;
  };

  return (
    // At least as tall as the page, so the block is centred, and scrolls rather than being cut off.
    <div className="flex min-h-full flex-col justify-center px-4 py-8 md:px-8">
      <div className="mx-auto w-full max-w-2xl space-y-8">
        <div className="space-y-4">
          <h1 className="text-center text-2xl font-bold md:text-3xl">What do you want to know?</h1>
          <ChatComposer placeholder="Ask about your lectures… Type @ to choose" catalog={catalog} showScope onSend={start} autoFocus />
        </div>
        <ChatList
          chats={chats}
          now={isClient ? openedAt : null}
          hasMore={hasMore}
          loading={loading}
          error={error}
          onShowMore={() => void showMore()}
          onRetry={() => void refresh()}
        />
      </div>
    </div>
  );
}
