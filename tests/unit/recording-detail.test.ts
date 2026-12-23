import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
const loadChunks = vi.fn();
const loadMarks = vi.fn();
const filterChunks = vi.fn();
const conversation = vi.fn();
const recording = vi.fn();
const cache = vi.fn();

/** A query builder whose every filter returns itself, answering from `read`. */
function query(read: () => Promise<unknown>) {
  const builder = {
    select: () => builder,
    eq: (column: string, value: unknown) => (filters.push([column, value]), builder),
    is: (column: string, value: unknown) => (filters.push([column, value]), builder),
    maybeSingle: () => ({ then: (resolve: (v: unknown) => void, reject: (e: unknown) => void) => read().then(resolve, reject) }),
  };
  return builder;
}
const filters: [string, unknown][] = [];
const from = vi.fn((table: string) => query(table === "recordings" ? recording : table === "recording_ai" ? cache : conversation));

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth", () => ({ getCurrentUser }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from }) }));
vi.mock("@/server/chunks", () => ({ loadChunks, loadMarks, filterChunks }));
vi.mock("next/server", async (original) => ({ ...(await original()), after: vi.fn() }));
const { getAiContext, getRecordingDetail } = await import("@/server/queries");
const { getTranscript, reloadConversation } = await import("@/server/actions/recordings");

const ROW = { id: "rec", title: "Cells", created_at: "2026-01-05T10:00:00Z", duration: 90, language: "en" };
const CHUNKS = { data: [{ chunk_index: 0, transcript: "Cells divide.", start_time: 0, end_time: 5 }], error: null };
const MESSAGES = [{ role: "user", message: "Why?" }];
const never = () => new Promise<never>(() => {});

beforeEach(() => {
  filters.length = 0;
  getCurrentUser.mockResolvedValue({ id: "user" });
  recording.mockResolvedValue({ data: ROW, error: null });
  loadChunks.mockResolvedValue(CHUNKS);
  loadMarks.mockResolvedValue({ data: [3, 40], error: null });
  conversation.mockResolvedValue({ data: { messages: MESSAGES }, error: null });
  cache.mockResolvedValue({ data: { timed_transcript: "[0:00] cells [0:31] divide", summary: null }, error: null });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("getRecordingDetail", () => {
  it("doesn't wait for the transcript, and hands on the conversation when it arrives", async () => {
    loadChunks.mockImplementation(never);
    const detail = await getRecordingDetail("rec");
    expect(detail!.recording.title).toBe("Cells");
    expect(await detail!.messages).toEqual(MESSAGES);
  });

  it("doesn't wait for the conversation, and hands on the transcript when it arrives", async () => {
    conversation.mockImplementation(never);
    const detail = await getRecordingDetail("rec");
    expect(await detail!.transcript).toEqual([{ startTime: 0, text: "Cells divide." }]);
  });

  it.each([
    ["returns an error", () => Promise.resolve({ data: null, error: { message: "down" } })],
    ["throws", () => Promise.reject(new Error("offline"))],
  ])("keeps the page when a read %s", async (_, fail) => {
    loadChunks.mockImplementation(fail);
    conversation.mockImplementation(fail);
    const detail = await getRecordingDetail("rec");
    expect(await detail!.transcript).toEqual([]);
    // Not [], which would read as a conversation that is empty.
    expect(await detail!.messages).toBeNull();
    expect(console.error).toHaveBeenCalledTimes(2);
  });

  it("hands on the marked moments", async () => {
    expect(await (await getRecordingDetail("rec"))!.marks).toEqual([3, 40]);
  });

  it.each([
    ["returns an error", () => Promise.resolve({ data: null, error: { message: "down" } })],
    ["throws", () => Promise.reject(new Error("offline"))],
  ])("shows the transcript without marks when reading them %s", async (_, fail) => {
    loadMarks.mockImplementation(fail);
    const detail = await getRecordingDetail("rec");
    expect(await detail!.marks).toEqual([]);
    expect(await detail!.transcript).toHaveLength(1);
  });

  it("hands on an empty conversation when there is none", async () => {
    conversation.mockResolvedValue({ data: null, error: null });
    expect(await (await getRecordingDetail("rec"))!.messages).toEqual([]);
  });

  it("is null for a recording that isn't there, whatever the other reads do", async () => {
    recording.mockResolvedValue({ data: null, error: null });
    loadChunks.mockRejectedValue(new Error("offline"));
    expect(await getRecordingDetail("rec")).toBeNull();
  });
});

describe("getAiContext", () => {
  it("gives the transcript, with and without times, and the conversation", async () => {
    expect(await getAiContext("rec")).toEqual({
      transcript: "cells divide",
      timedTranscript: "[0:00] cells [0:31] divide",
      summary: null,
      marks: [3, 40],
      messages: MESSAGES,
    });
  });

  it("has no times for a recording without a stored transcript", async () => {
    cache.mockResolvedValue({ data: null, error: null });
    filterChunks.mockResolvedValue("cells divide");
    expect(await getAiContext("rec")).toMatchObject({ transcript: "cells divide", timedTranscript: null });
  });

  it.each([
    ["answers with an error", () => loadMarks.mockResolvedValue({ data: null, error: { code: "57014" } })],
    ["fails", () => loadMarks.mockRejectedValue(new Error("offline"))],
  ])("goes on without the marks, and says so, when their read %s", async (_, breakIt) => {
    breakIt();
    expect(await getAiContext("rec")).toMatchObject({ transcript: "cells divide", marks: null });
  });

  it("fails rather than pass off an unread conversation as an empty one", async () => {
    conversation.mockResolvedValue({ data: null, error: { message: "down" } });
    await expect(getAiContext("rec")).rejects.toThrow(/conversation/);
  });
});

describe("reloadConversation", () => {
  const ID = "d4000000-0000-4000-8000-000000000004";

  it("reads the conversation", async () => {
    expect(await reloadConversation(ID)).toEqual({ data: MESSAGES });
  });

  it("returns an error when it still can't be read", async () => {
    conversation.mockRejectedValue(new Error("offline"));
    expect((await reloadConversation(ID)).error).toMatch(/Couldn't load/);
  });

  it("refuses a bad id and a signed-out caller", async () => {
    expect((await reloadConversation("x")).error).toBeTruthy();
    getCurrentUser.mockResolvedValue(null);
    expect((await reloadConversation(ID)).error).toMatch(/signed out/);
    expect(from).not.toHaveBeenCalled();
  });
});

describe("getTranscript", () => {
  const ID = "d4000000-0000-4000-8000-000000000004";

  it("reads the title, the paragraphs and the marks, as the user and not from Trash", async () => {
    expect(await getTranscript(ID)).toEqual({ data: { title: "Cells", paragraphs: [{ startTime: 0, text: "Cells divide." }], marks: [3, 40] } });
    expect(filters).toEqual([
      ["id", ID],
      ["user_id", "user"],
      ["deleted_at", null],
    ]);
  });

  it("shows the transcript without marks when those can't be read", async () => {
    loadMarks.mockRejectedValue(new Error("offline"));
    expect((await getTranscript(ID)).data).toMatchObject({ title: "Cells", marks: [] });
  });

  it("says so when there is no such recording: someone else's, or one in Trash", async () => {
    recording.mockResolvedValue({ data: null, error: null });
    expect(await getTranscript(ID)).toEqual({ error: "That recording no longer exists." });
  });

  it.each([
    ["the recording", recording],
    ["the chunks", loadChunks],
  ])("returns an error, not an empty transcript, when %s can't be read", async (_, read) => {
    read.mockResolvedValue({ data: null, error: { message: "down" } });
    expect((await getTranscript(ID)).error).toMatch(/Couldn't load/);
    read.mockRejectedValue(new Error("offline"));
    expect((await getTranscript(ID)).error).toMatch(/Couldn't load/);
  });

  it("refuses a bad id and a signed-out caller", async () => {
    expect((await getTranscript("x")).error).toBeTruthy();
    getCurrentUser.mockResolvedValue(null);
    expect((await getTranscript(ID)).error).toMatch(/signed out/);
    expect(from).not.toHaveBeenCalled();
  });
});
