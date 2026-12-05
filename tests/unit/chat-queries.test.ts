import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
const results: Record<string, { data: unknown; error: unknown }> = {};
const range = vi.fn();

/** A query on `table` that answers with results[table] however it is narrowed. */
function query(table: string) {
  const q = {
    select: () => q,
    eq: () => q,
    order: () => q,
    range: (...args: unknown[]) => (range(...args), q),
    maybeSingle: () => q,
    then: (resolve: (value: unknown) => void) => resolve(results[table]),
  };
  return q;
}

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth", () => ({ getCurrentUser }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from: query }) }));
const { CHAT_PAGE_SIZE, getChat, loadChats } = await import("@/server/queries");

const id = "a1000000-0000-4000-8000-000000000001";
const row = (n: number) => ({ id: `${n}`, title: `Chat ${n}`, updated_at: "2026-10-01T00:00:00Z" });
const context = { used: 1, shortened: 0, leftOut: 0, sources: { "1": id } };

beforeEach(() => {
  getCurrentUser.mockResolvedValue({ id: "user" });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

describe("loadChats", () => {
  it("returns a page and whether another follows", async () => {
    results.chats = { data: Array.from({ length: CHAT_PAGE_SIZE + 1 }, (_, n) => row(n)), error: null };
    const { data } = await loadChats(40);
    expect(data?.chats).toHaveLength(CHAT_PAGE_SIZE);
    expect(data?.chats[0]).toEqual({ id: "0", title: "Chat 0", updatedAt: "2026-10-01T00:00:00Z" });
    expect(data?.hasMore).toBe(true);
    expect(range).toHaveBeenCalledWith(40, 40 + CHAT_PAGE_SIZE);

    results.chats = { data: [row(1)], error: null };
    expect((await loadChats()).data?.hasMore).toBe(false);
  });

  it("reports a failure", async () => {
    results.chats = { data: null, error: { message: "down" } };
    expect(await loadChats()).toEqual({ data: null, error: "Failed to load your chats" });
  });
});

describe("getChat", () => {
  beforeEach(() => {
    results.chats = { data: { id, title: "Cells", answer_started_at: null }, error: null };
    results.chat_messages = {
      data: [
        { id: "1", role: "user", content: "Q", mentions: [{ type: "folder", id, name: "Bio" }], context: null, status: "complete" },
        { id: "2", role: "assistant", content: "A", mentions: [], context, status: "stopped" },
        { id: "3", role: "assistant", content: "B", mentions: [], context: { sources: { "1": "https://evil.test" } }, status: "complete" },
      ],
      error: null,
    };
  });

  it("returns the chat with its messages, dropping a malformed report", async () => {
    expect(await getChat(id)).toEqual({
      id,
      title: "Cells",
      answerStartedAt: null,
      messages: [
        { id: "1", role: "user", content: "Q", mentions: [{ type: "folder", id, name: "Bio" }] },
        { id: "2", role: "assistant", content: "A", stopped: true, context },
        { id: "3", role: "assistant", content: "B", stopped: false, context: null },
      ],
    });
  });

  it("is null for an unknown, foreign or malformed id, and when signed out", async () => {
    expect(await getChat("nope")).toBeNull();
    results.chats = { data: null, error: null };
    expect(await getChat(id)).toBeNull();
    getCurrentUser.mockResolvedValue(null);
    expect(await getChat(id)).toBeNull();
  });

  it("throws when the messages can't be read", async () => {
    results.chat_messages = { data: null, error: { message: "down" } };
    await expect(getChat(id)).rejects.toThrow("down");
  });
});
