"use client";

import { ChatHomeSkeleton } from "@/components/loading/ChatSkeletons";
import { useChatList } from "@/context/ChatListContext";

export default function ChatLoading() {
  const { chats, hasMore } = useChatList();
  return <ChatHomeSkeleton chats={chats.length} hasMore={hasMore} />;
}
