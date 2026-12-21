import { createContext, useContext } from "react";
import type { ChatThreadMessage } from "@/lib/chat/chats";
import type { LiveThread } from "@/lib/chat/chat-thread";
import type { StoredMention } from "@/lib/validation";
import type { ActionResult } from "@/server/actions/result";

/**
 * Asking questions in saved chats. Provided by
 * src/components/data/ChatAnswersProvider.tsx, which stays mounted across pages,
 * so leaving a chat doesn't cut off its answer.
 */
export interface ChatAnswersContextValue {
  /** The chats a question was asked in since the app loaded, by id. */
  threads: Readonly<Record<string, LiveThread>>;
  /** A chat just started, whose page hasn't taken the focus for a follow-up yet. */
  startedChatId: string | null;
  clearStartedChat: () => void;
  /** Saves a question, in a new chat when `chatId` is null, and starts its answer. */
  send: (question: {
    chatId: string | null;
    message: string;
    mentions: StoredMention[];
    before: ChatThreadMessage[];
  }) => Promise<ActionResult<{ chatId: string }>>;
  /** Asks again for the answer to the question `messages` ends with. */
  retry: (chatId: string, messages: ChatThreadMessage[]) => void;
  /** Stops the answer being written, keeping what has arrived. */
  stop: (chatId: string) => void;
  /** Drops a chat that has been deleted, with any answer still on its way. */
  forget: (chatId: string) => void;
}

export const ChatAnswersContext = createContext<ChatAnswersContextValue | undefined>(undefined);

export function useChatAnswers() {
  const ctx = useContext(ChatAnswersContext);
  if (!ctx) throw new Error("useChatAnswers must be used within a ChatAnswersProvider");
  return ctx;
}
