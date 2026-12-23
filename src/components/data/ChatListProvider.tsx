"use client";

import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { broadcast, useBroadcast } from "@nextshell/web";
import { ChatListContext, type ChatListContextValue } from "@/context/ChatListContext";
import { useAuth } from "@/hooks/useAuth";
import { CHAT_PAGE_SIZE, readChats, type ChatPage } from "@/lib/chat/chats";
import { createClient } from "@/lib/supabase/client";

const FAILED = "Failed to load your chats";

/**
 * The signed-in user's saved chats. The (app) layout reads the first page on the
 * server; after that they are read from the browser, as the signed-in user (RLS).
 *
 * Mount it with `key={user.id}`: the initial data is read once, on mount.
 */
export function ChatListProvider({
  initialData,
  initialError,
  children,
}: {
  initialData: ChatPage | null;
  initialError: string | null;
  children: ReactNode;
}) {
  const { user } = useAuth();
  const userId = user?.id;
  const supabase = useMemo(() => createClient(), []);

  const [page, setPage] = useState<ChatPage>(initialData ?? { chats: [], hasMore: false });
  const [error, setError] = useState(initialError);
  const [loading, setLoading] = useState(false);
  /** How many chats are asked for. Always read from the top, since using a chat reorders them. */
  const wanted = useRef(CHAT_PAGE_SIZE);
  // Reads can overlap, so only the newest one is applied.
  const latest = useRef(0);

  const read = useCallback(async () => {
    if (!userId) return;
    const current = ++latest.current;
    setLoading(true);
    const result = await readChats(supabase, userId, 0, wanted.current);
    if (current !== latest.current) return;
    setLoading(false);
    if (result.error) {
      console.error("Failed to refresh chats", result.error);
      setError(FAILED);
      return;
    }
    setError(null);
    setPage(result.data);
  }, [supabase, userId]);

  const refresh = useCallback(async () => {
    broadcast("chats", undefined, { skipSelf: true });
    await read();
  }, [read]);

  useBroadcast("chats", () => void read());

  const showMore = useCallback(() => {
    wanted.current += CHAT_PAGE_SIZE;
    return read();
  }, [read]);

  const value = useMemo<ChatListContextValue>(
    () => ({ ...page, loading, error, refresh, showMore }),
    [page, loading, error, refresh, showMore],
  );

  return <ChatListContext.Provider value={value}>{children}</ChatListContext.Provider>;
}
