import { describe, expect, it } from "vitest";
import { answeredThread, askingThread, failedThread, stoppingThread, visibleThread, withDraft } from "@/lib/chat/chat-thread";
import type { ChatThreadMessage } from "@/lib/chat/chats";

const question: ChatThreadMessage = { id: "q", role: "user", content: "What is ATP?", mentions: [] };
const answer = { id: "a", content: "Energy.", stopped: false, context: null };
const asked = askingThread([question]);
const answered = answeredThread(withDraft(asked, "Ener"), answer);
const server: ChatThreadMessage[] = [{ ...question, id: "server-q" }];
const serverAnswered: ChatThreadMessage[] = [...server, { ...answer, id: "server-a", role: "assistant" }];

describe("a chat being answered", () => {
  it("adds the finished answer to the messages", () => {
    expect(answered).toEqual({ messages: [question, { role: "assistant", ...answer }], phase: "settled", draft: "", error: null });
  });

  it("leaves the question unanswered when it was stopped before any text", () => {
    expect(answeredThread(stoppingThread(asked), { ...answer, content: "  ", stopped: true }).messages).toEqual([question]);
  });

  it("remembers what the answer being written is built from", () => {
    const context = { used: 1, shortened: 0, leftOut: 0, sources: { "1": "r" } };
    expect(failedThread(withDraft(asked, "Half [1]", context), "Broken", "Half [1]").draftContext).toBe(context);
    expect(answeredThread(withDraft(asked, "Half", context), answer).draftContext).toBeUndefined();
  });

  it("keeps what had arrived of a failed answer, with the error", () => {
    expect(failedThread(asked, "Broken", "Half")).toEqual({ messages: [question], phase: "settled", draft: "Half", error: "Broken" });
  });
});

describe("visibleThread", () => {
  it("shows the server's messages when nothing was asked here", () => {
    expect(visibleThread(server, undefined)).toMatchObject({ messages: server, phase: "settled", fromServer: true });
  });

  it("stays ahead of the server while the answer is written", () => {
    for (const live of [withDraft(asked, "Ener"), stoppingThread(asked)]) {
      expect(visibleThread(serverAnswered, live)).toMatchObject({ phase: live.phase, draft: live.draft, fromServer: false });
    }
  });

  it("isn't taken back by an older copy of the page", () => {
    expect(visibleThread([], answered).messages).toBe(answered.messages);
    expect(visibleThread(server, answered).messages).toBe(answered.messages);
  });

  it("gives way once the server has caught up", () => {
    expect(visibleThread(serverAnswered, answered).fromServer).toBe(true);
    expect(visibleThread([...serverAnswered, question], answered).fromServer).toBe(true);
    // Answered elsewhere after failing here.
    expect(visibleThread(serverAnswered, failedThread(asked, "Broken", "")).fromServer).toBe(true);
  });

  it("keeps a failure while the server has nothing newer", () => {
    expect(visibleThread(server, failedThread(asked, "Broken", ""))).toMatchObject({ error: "Broken", fromServer: false });
  });
});
