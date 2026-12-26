import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askCatchUp, catchUpTitle, coversEverything } from "@/lib/recording/catchUp";
import { recentChunks } from "@/lib/transcript";
import { AI_EMPTY_REPLY, AI_STREAM_ERROR_MARKER, CATCH_UP_PROMPT, MAX_AI_MESSAGE_CHARS } from "@/lib/validation";

const getCurrentUser = vi.fn();
const rpc = vi.fn();
const maybeSingle = vi.fn();
const limit = vi.fn();
const query = { select: vi.fn(), eq: vi.fn(), is: vi.fn(), order: vi.fn(), maybeSingle, limit };

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth", () => ({ getCurrentUser }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc, from: () => query }) }));
const { POST } = await import("@/app/api/ai/catch-up/route");

const USER = "a1000000-0000-4000-8000-000000000001";
const RECORDING = "d4000000-0000-4000-8000-000000000004";
const chunk = (transcript: string, start_time: number) => ({ transcript, start_time, end_time: start_time + 5 });

const send = vi.fn<typeof fetch>();
const called = () => rpc.mock.calls.map(([name]) => name);

beforeEach(() => {
  vi.stubEnv("CRAB_AI_WORKER_URL", "https://worker.test");
  vi.stubEnv("CRAB_AI_WORKER_SECRET", "s".repeat(40));
  vi.stubGlobal("fetch", send);
  vi.spyOn(console, "error").mockImplementation(() => {});
  getCurrentUser.mockResolvedValue({ id: USER });
  for (const method of [query.select, query.eq, query.is, query.order]) method.mockReturnValue(query);
  maybeSingle.mockResolvedValue({ data: { id: RECORDING }, error: null });
  // Newest first, as the query asks for them.
  limit.mockResolvedValue({ data: [chunk("enzymes unfold", 595), chunk("heat matters", 430), chunk("welcome", 0)], error: null });
  rpc.mockImplementation(async (name: string, args: { p_text?: string }) => ({ data: name === "filter_inappropriate_words" ? args.p_text : null, error: null }));
  send.mockImplementation(async () => new Response("**Now:** heat."));
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("recentChunks", () => {
  it("counts back from the last words", () => {
    const chunks = [chunk("a", 0), chunk("b", 415), chunk("c", 420), chunk("d", 595)];
    expect(recentChunks(chunks, 180).map((c) => c.transcript)).toEqual(["c", "d"]);
    expect(recentChunks(chunks, 600)).toEqual(chunks);
    expect(recentChunks([], 180)).toEqual([]);
  });
});

describe("what a catch-up covers", () => {
  it("is the whole lecture until that is longer", () => {
    expect(catchUpTitle(3, 180)).toBe("The lecture so far");
    expect(coversEverything(3, 180)).toBe(true);
    expect(catchUpTitle(3, 181)).toBe("Last 3 minutes");
    expect(catchUpTitle(10, 700)).toBe("Last 10 minutes");
  });
});

describe("POST /api/ai/catch-up", () => {
  const post = (body: object = { recordingId: RECORDING, minutes: 3 }) =>
    POST(new Request("https://app.test/api/ai/catch-up", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));
  const sent = () => JSON.parse(send.mock.calls[0][1]?.body as string);

  it("asks about the last minutes only, counts it as a question and saves nothing", async () => {
    const res = await post();
    expect(await res.text()).toBe("**Now:** heat.");
    expect(sent()).toMatchObject({ transcript: "heat matters\n\nenzymes unfold", history: [], message: CATCH_UP_PROMPT, recordingId: RECORDING, thinking: false });
    expect(called()).toEqual(["filter_inappropriate_words", "consume_quota"]);
    expect(rpc).toHaveBeenCalledWith("consume_quota", { p_metric: "recording_answers" });
  });

  it("goes further back when asked", async () => {
    await (await post({ recordingId: RECORDING, minutes: 10 })).text();
    expect(sent().transcript).toContain("welcome");
  });

  it("has a question the worker accepts", () => {
    expect(CATCH_UP_PROMPT.length).toBeLessThanOrEqual(MAX_AI_MESSAGE_CHARS);
  });

  it.each([
    ["other lengths", () => {}, { recordingId: RECORDING, minutes: 60 }, 400],
    ["a signed-out caller", () => getCurrentUser.mockResolvedValue(null), undefined, 401],
    ["a recording that isn't there", () => maybeSingle.mockResolvedValue({ data: null, error: null }), undefined, 404],
    ["a recording without text", () => limit.mockResolvedValue({ data: [], error: null }), undefined, 409],
    ["text that can't be read", () => limit.mockResolvedValue({ data: null, error: { message: "down" } }), undefined, 500],
  ])("refuses %s without counting", async (_, arrange, body, status) => {
    arrange();
    expect((await post(body)).status).toBe(status);
    expect(called()).not.toContain("consume_quota");
    expect(send).not.toHaveBeenCalled();
  });

  it("never reaches the model past the limit", async () => {
    rpc.mockImplementation(async (name: string) => (name === "consume_quota" ? { data: null, error: { code: "QU001", details: "day" } } : { data: "text", error: null }));
    const res = await post();
    expect(res.status).toBe(429);
    expect((await res.json()).error).toMatch(/questions about recordings/);
    expect(send).not.toHaveBeenCalled();
  });

  it("says so when the model sends nothing or breaks off", async () => {
    send.mockResolvedValueOnce(new Response(new ReadableStream({ start: (c) => c.close() })));
    expect(await (await post()).text()).toBe(AI_EMPTY_REPLY);

    let pulls = 0;
    send.mockResolvedValueOnce(
      new Response(new ReadableStream({ pull: (c) => (pulls++ ? c.error(new Error("gone")) : c.enqueue(new TextEncoder().encode("Half"))) })),
    );
    expect(await (await post()).text()).toMatch(new RegExp(`^Half${AI_STREAM_ERROR_MARKER}The answer was interrupted`));
  });
});

describe("askCatchUp", () => {
  const onText = vi.fn();
  const ask = (signal = new AbortController().signal) => askCatchUp(RECORDING, 3, { signal, onText });

  it("hands on the answer", async () => {
    expect(await ask()).toBeNull();
    expect(onText).toHaveBeenLastCalledWith("**Now:** heat.");
  });

  it("keeps what arrived before a failure", async () => {
    send.mockResolvedValue(new Response(`Half${AI_STREAM_ERROR_MARKER}It broke.`));
    expect(await ask()).toBe("It broke.");
    expect(onText).toHaveBeenLastCalledWith("Half");
  });

  it.each([
    ["the server's reason", () => send.mockResolvedValue(Response.json({ error: "Used up." }, { status: 429 })), "Used up."],
    ["a blank answer", () => send.mockResolvedValue(new Response(" ")), /interrupted/],
    ["no connection", () => send.mockRejectedValue(new TypeError("Failed to fetch")), /Couldn't reach the server/],
    ["a timeout", () => send.mockRejectedValue(new DOMException("timed out", "TimeoutError")), /took too long/],
  ])("explains %s", async (_, arrange, message) => {
    arrange();
    expect(await ask()).toMatch(message);
  });
});
