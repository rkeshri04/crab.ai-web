import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
const rpc = vi.fn();
const maybeSingle = vi.fn();
const query = { update: vi.fn(), delete: vi.fn(), eq: vi.fn(), select: vi.fn(), maybeSingle };
const from = vi.fn(() => query);

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth", () => ({ getCurrentUser }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc, from }) }));
const { deleteChat, renameChat, sendChatMessage, stopChatAnswer } = await import("@/server/actions/chats");
const { CHAT_GONE } = await import("@/server/chat-errors");
const { SIGNED_OUT } = await import("@/server/actions/result");

const id = "a1000000-0000-4000-8000-000000000001";
const context = { used: 0, shortened: 0, leftOut: 0, sources: {} };
const send = { chatId: null, message: "  What is ATP?  ", mentions: [{ type: "folder" as const, id }] };
const stop = { chatId: id, token: id, content: "Half an ans", context };

beforeEach(() => {
  getCurrentUser.mockResolvedValue({ id: "user" });
  rpc.mockResolvedValue({ data: id, error: null });
  for (const method of [query.update, query.delete, query.eq, query.select]) method.mockReturnValue(query);
  from.mockReturnValue(query);
  maybeSingle.mockResolvedValue({ data: { id }, error: null });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

describe.each([
  ["sendChatMessage", () => sendChatMessage(send)],
  ["renameChat", () => renameChat({ chatId: id, title: "New" })],
  ["deleteChat", () => deleteChat({ chatId: id })],
  ["stopChatAnswer", () => stopChatAnswer(stop)],
])("%s", (_, run) => {
  it("does nothing when signed out", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect(await run()).toEqual({ error: SIGNED_OUT });
    expect(rpc).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
  });
});

describe("sendChatMessage", () => {
  it("starts a chat with the trimmed question and its mentions", async () => {
    expect(await sendChatMessage(send)).toEqual({ data: { chatId: id } });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("send_chat_message", {
      p_content: "What is ATP?",
      p_chat_id: undefined,
      p_mentions: send.mentions,
    });
  });

  it("adds to an existing chat", async () => {
    await sendChatMessage({ ...send, chatId: id });
    expect(rpc.mock.calls[0][1].p_chat_id).toBe(id);
  });

  it.each([
    ["an empty question", { ...send, message: "  " }],
    ["a question over 2,000 characters", { ...send, message: "x".repeat(2_001) }],
    ["21 mentions", { ...send, mentions: Array(21).fill(send.mentions[0]) }],
    ["an unknown kind of mention", { ...send, mentions: [{ type: "user", id }] }],
    ["a bad chat id", { ...send, chatId: "x" }],
  ])("refuses %s without calling the database", async (_, input) => {
    expect((await sendChatMessage(input)).error).toBeDefined();
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["P0002", CHAT_GONE],
    ["CH002", "An answer is already being written in this chat."],
    ["CH004", "This chat is full. Start a new one."],
    ["CH005", "Something you mentioned is no longer available. Remove it and try again."],
    ["XX000", "Couldn't send your message. Try again."],
  ])("explains %s", async (code, message) => {
    rpc.mockResolvedValue({ data: null, error: { code, message: "db" } });
    expect(await sendChatMessage(send)).toEqual({ error: message });
  });

  it("keeps a failing row, which can quote the question, out of the log", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "23514", message: "violates check", details: "Failing row contains (secret)" } });
    await sendChatMessage(send);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("secret");
  });
});

describe.each([
  ["renameChat", () => renameChat({ chatId: id, title: "  New name " })],
  ["deleteChat", () => deleteChat({ chatId: id })],
])("%s", (_, run) => {
  it("changes the caller's own chat", async () => {
    expect(await run()).toEqual({ data: null });
    expect(from).toHaveBeenCalledWith("chats");
    expect(query.eq).toHaveBeenCalledWith("id", id);
    expect(query.eq).toHaveBeenCalledWith("user_id", "user");
  });

  it("says when the chat is gone or someone else's", async () => {
    maybeSingle.mockResolvedValue({ data: null, error: null });
    expect(await run()).toEqual({ error: CHAT_GONE });
  });

  it("returns a database failure", async () => {
    maybeSingle.mockResolvedValue({ data: null, error: { code: "XX000" } });
    expect((await run()).error).toMatch(/Try again/);
  });
});

describe("renameChat", () => {
  it("trims the name and refuses an empty or long one", async () => {
    await renameChat({ chatId: id, title: "  New name " });
    expect(query.update).toHaveBeenCalledWith({ title: "New name" });
    for (const title of [" ", "x".repeat(101)]) expect((await renameChat({ chatId: id, title })).error).toBeDefined();
    expect(query.update).toHaveBeenCalledOnce();
  });
});

describe("stopChatAnswer", () => {
  it("stores what had arrived as a stopped answer", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    expect(await stopChatAnswer(stop)).toEqual({ data: null });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("finish_chat_answer", {
      p_chat_id: id,
      p_token: id,
      p_content: "Half an ans",
      p_status: "stopped",
      p_context: context,
    });
  });

  it("accepts nothing received, and an answer that was already stored", async () => {
    rpc.mockResolvedValue({ data: false, error: null });
    expect(await stopChatAnswer({ ...stop, content: "" })).toEqual({ data: null });
  });

  it("refuses an oversized answer or a malformed report", async () => {
    expect((await stopChatAnswer({ ...stop, content: "x".repeat(100_001) })).error).toBeDefined();
    expect((await stopChatAnswer({ ...stop, context: { ...context, sources: { "0": id } } })).error).toBeDefined();
    expect((await stopChatAnswer({ ...stop, context: { ...context, sources: { "1": "javascript:x" } } })).error).toBeDefined();
    expect(rpc).not.toHaveBeenCalled();
  });
});
