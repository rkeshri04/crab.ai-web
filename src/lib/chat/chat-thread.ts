import type { ChatThreadMessage } from "@/lib/chat/chats";
import type { ChatAnswerContext } from "@/lib/validation";

/**
 * A chat as this tab knows it from asking a question in it. It runs ahead of
 * what the server rendered: while the answer is written, and afterwards on any
 * page the router kept from before.
 */
export interface LiveThread {
  messages: ChatThreadMessage[];
  phase: "answering" | "stopping" | "settled";
  /** The part of an answer that isn't in `messages`: still being written, or left over from one that failed. */
  draft: string;
  /** What the draft is being built from. */
  draftContext?: ChatAnswerContext | null;
  error: string | null;
}

/** `messages` ends with the question being answered. */
export const askingThread = (messages: ChatThreadMessage[]): LiveThread => ({ messages, phase: "answering", draft: "", error: null });

export const withDraft = (thread: LiveThread, draft: string, draftContext?: ChatAnswerContext): LiveThread => ({
  ...thread,
  draft,
  draftContext,
});

export const stoppingThread = (thread: LiveThread): LiveThread => ({ ...thread, phase: "stopping" });

/** The answer is stored. A blank one (stopped before any text) leaves the question unanswered. */
export function answeredThread(
  thread: LiveThread,
  answer: { id: string; content: string; stopped: boolean; context: ChatAnswerContext | null },
): LiveThread {
  const messages: ChatThreadMessage[] = answer.content.trim() ? [...thread.messages, { role: "assistant", ...answer }] : thread.messages;
  return { messages, phase: "settled", draft: "", error: null };
}

export const failedThread = (thread: LiveThread, error: string, draft: string): LiveThread => ({
  ...thread,
  phase: "settled",
  draft,
  error,
});

/**
 * What a chat's page shows, given what the server rendered and what this tab
 * knows. While an answer is being written the tab is ahead. Afterwards the
 * server's copy wins once it has caught up, which includes anything added
 * elsewhere; an older copy of the page doesn't.
 */
export function visibleThread(server: ChatThreadMessage[], live: LiveThread | undefined): LiveThread & { fromServer: boolean } {
  const fromServer = { messages: server, phase: "settled" as const, draft: "", error: null, fromServer: true };
  if (!live) return fromServer;
  if (live.phase === "settled") {
    const answered = live.messages.at(-1)?.role === "assistant";
    if (server.length > live.messages.length || (answered && server.length === live.messages.length)) return fromServer;
  }
  return { ...live, fromServer: false };
}
