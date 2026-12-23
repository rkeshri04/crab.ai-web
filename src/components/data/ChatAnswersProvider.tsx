"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChatAnswersContext, type ChatAnswersContextValue } from "@/context/ChatAnswersContext";
import { useChatList } from "@/context/ChatListContext";
import { useUserData } from "@/context/UserDataContext";
import { readChatAnswer, type ChatAnswerResult } from "@/lib/chat/chat-answer";
import { answeredThread, askingThread, failedThread, stoppingThread, withDraft, type LiveThread } from "@/lib/chat/chat-thread";
import type { ChatThreadMessage } from "@/lib/chat/chats";
import { randomId } from "@/lib/random-id";
import { MAX_CHAT_ANSWER_CHARS } from "@/lib/validation";
import { sendChatMessage, stopChatAnswer } from "@/server/actions/chats";

/** Why an answer is abandoned without saving anything: its chat is gone, or the app is. */
const DISCARD = "discard";

const STOP_FAILED = "Couldn't save the stopped answer.";

/**
 * Writes the answers of saved chats. It sits above the pages, so an answer keeps
 * arriving while the user is elsewhere. A closed or reloaded tab loses it; the
 * claim on the question then expires and it can be retried.
 */
export function ChatAnswersProvider({ children }: { children: ReactNode }) {
  const { refresh } = useChatList();
  const { refreshDashboard } = useUserData();
  const [threads, setThreads] = useState<Record<string, LiveThread>>({});
  const [startedChatId, setStartedChatId] = useState<string | null>(null);
  const clearStartedChat = useCallback(() => setStartedChatId(null), []);
  /** The answers being written, by chat id. */
  const running = useRef(new Map<string, AbortController>());

  useEffect(() => {
    const answers = running.current;
    return () => answers.forEach((controller) => controller.abort(DISCARD));
  }, []);

  const change = useCallback((chatId: string, next: (thread: LiveThread) => LiveThread) => {
    setThreads((all) => (all[chatId] ? { ...all, [chatId]: next(all[chatId]) } : all));
  }, []);

  const answer = useCallback(
    async (chatId: string, messages: ChatThreadMessage[]) => {
      if (running.current.has(chatId)) return;
      const controller = new AbortController();
      running.current.set(chatId, controller);
      setThreads((all) => ({ ...all, [chatId]: askingThread(messages) }));

      const result = await readChatAnswer(chatId, {
        signal: controller.signal,
        onText: (text, context) => change(chatId, (thread) => withDraft(thread, text, context)),
      });
      if (controller.signal.reason !== DISCARD) {
        const settled = await settle(chatId, result);
        change(chatId, settled);
        void refresh();
        // What was mentioned may be gone: reading the lists again marks it.
        if (result.outcome === "failed" && hasMentions(messages.at(-1))) void refreshDashboard();
      }
      // Only now: until the claim is released, asking again would be refused.
      if (running.current.get(chatId) === controller) running.current.delete(chatId);
    },
    [change, refresh, refreshDashboard],
  );

  const send = useCallback<ChatAnswersContextValue["send"]>(
    async ({ chatId, message, mentions, before }) => {
      const result = await sendChatMessage({ chatId, message, mentions: mentions.map(({ type, id }) => ({ type, id })) });
      if (result.error !== undefined) {
        // The chat may have been deleted or answered elsewhere, or something mentioned in the question.
        void refresh();
        if (mentions.length > 0) void refreshDashboard();
        return result;
      }
      const question: ChatThreadMessage = { id: randomId(), role: "user", content: message.trim(), mentions };
      if (chatId === null) setStartedChatId(result.data.chatId);
      void answer(result.data.chatId, [...before, question]);
      void refresh();
      return result;
    },
    [answer, refresh, refreshDashboard],
  );

  const retry = useCallback((chatId: string, messages: ChatThreadMessage[]) => void answer(chatId, messages), [answer]);

  const stop = useCallback(
    (chatId: string) => {
      const controller = running.current.get(chatId);
      if (!controller || controller.signal.aborted) return;
      change(chatId, stoppingThread);
      controller.abort();
    },
    [change],
  );

  const forget = useCallback((chatId: string) => {
    running.current.get(chatId)?.abort(DISCARD);
    running.current.delete(chatId);
    setThreads((all) => Object.fromEntries(Object.entries(all).filter(([id]) => id !== chatId)));
  }, []);

  const value = useMemo<ChatAnswersContextValue>(
    () => ({ threads, startedChatId, clearStartedChat, send, retry, stop, forget }),
    [threads, startedChatId, clearStartedChat, send, retry, stop, forget],
  );

  return <ChatAnswersContext.Provider value={value}>{children}</ChatAnswersContext.Provider>;
}

const hasMentions = (question: ChatThreadMessage | undefined) => question?.role === "user" && question.mentions.length > 0;

/**
 * Finishes off an answer that has stopped arriving, storing or releasing what the
 * server couldn't, and returns what that does to the chat.
 */
async function settle(chatId: string, result: ChatAnswerResult): Promise<(thread: LiveThread) => LiveThread> {
  const id = randomId();
  if (result.outcome === "answered") {
    return (thread) => answeredThread(thread, { id, content: result.text, stopped: false, context: result.header.context });
  }

  const keep = result.outcome === "aborted" ? result.text.slice(0, MAX_CHAT_ANSWER_CHARS) : "";
  let saved = true;
  // Without a header there is no token; the server releases the claim itself.
  if (result.header) {
    const { token, context } = result.header;
    try {
      saved = (await stopChatAnswer({ chatId, token, context, content: keep })).error === undefined;
    } catch (error) {
      console.error("Failed to release a chat answer", error);
      saved = false;
    }
  }

  if (result.outcome === "failed") return (thread) => failedThread(thread, result.error, result.text);
  if (!saved && keep.trim()) return (thread) => failedThread(thread, STOP_FAILED, keep);
  return (thread) => answeredThread(thread, { id, content: keep, stopped: true, context: result.header?.context ?? null });
}
