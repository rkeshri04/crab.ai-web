import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
const loadChunks = vi.fn();
const conversation = vi.fn();
const recording = vi.fn();

/** A query builder whose every filter returns itself, answering from `read`. */
function query(read: () => Promise<unknown>) {
  const builder = {
    select: () => builder,
    eq: () => builder,
    is: () => builder,
    maybeSingle: () => ({ then: (resolve: (v: unknown) => void, reject: (e: unknown) => void) => read().then(resolve, reject) }),
  };
  return builder;
}
const from = vi.fn((table: string) => query(table === "recordings" ? recording : conversation));

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth", () => ({ getCurrentUser }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from }) }));
vi.mock("@/server/chunks", () => ({ loadChunks, filterChunks: vi.fn() }));
const { getRecordingDetail } = await import("@/server/queries");

const ROW = { id: "rec", title: "Cells", created_at: "2026-01-05T10:00:00Z", duration: 90, language: "en" };
const CHUNKS = { data: [{ chunk_index: 0, transcript: "Cells divide.", start_time: 0, end_time: 5 }], error: null };
const MESSAGES = [{ role: "user", message: "Why?" }];
const never = () => new Promise<never>(() => {});

beforeEach(() => {
  getCurrentUser.mockResolvedValue({ id: "user" });
  recording.mockResolvedValue({ data: ROW, error: null });
  loadChunks.mockResolvedValue(CHUNKS);
  conversation.mockResolvedValue({ data: { messages: MESSAGES }, error: null });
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
    expect(await detail!.transcript).toContain("Cells divide.");
  });

  it.each([
    ["returns an error", () => Promise.resolve({ data: null, error: { message: "down" } })],
    ["throws", () => Promise.reject(new Error("offline"))],
  ])("keeps the page when a read %s", async (_, fail) => {
    loadChunks.mockImplementation(fail);
    conversation.mockImplementation(fail);
    const detail = await getRecordingDetail("rec");
    expect(await detail!.transcript).not.toContain("Cells");
    expect(await detail!.transcript).not.toBe("");
    expect(await detail!.messages).toEqual([]);
    expect(console.error).toHaveBeenCalledTimes(2);
  });

  it("is null for a recording that isn't there, whatever the other reads do", async () => {
    recording.mockResolvedValue({ data: null, error: null });
    loadChunks.mockRejectedValue(new Error("offline"));
    expect(await getRecordingDetail("rec")).toBeNull();
  });
});
