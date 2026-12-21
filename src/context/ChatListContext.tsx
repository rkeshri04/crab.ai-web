import { createContext, useContext } from "react";
import type { ChatListItem } from "@/lib/chat/chats";

export type { ChatListItem } from "@/lib/chat/chats";

/**
 * The user's saved chats, shared by the sidebar and the chat pages. Provided by
 * src/components/data/ChatListProvider.tsx (seeded by the server).
 */
export interface ChatListContextValue {
  /** Most recently used first. */
  chats: ChatListItem[];
  hasMore: boolean;
  loading: boolean;
  error: string | null;
  /** Reads the chats listed so far again. */
  refresh: () => Promise<void>;
  /** Lists another page of older chats. */
  showMore: () => Promise<void>;
}

export const ChatListContext = createContext<ChatListContextValue | undefined>(undefined);

export function useChatList() {
  const ctx = useContext(ChatListContext);
  if (!ctx) throw new Error("useChatList must be used within a ChatListProvider");
  return ctx;
}
