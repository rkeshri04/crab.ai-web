import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { askChatWorker, askWorker } = await import("@/server/ai");

const USER = "a1000000-0000-4000-8000-000000000001";
const SECRET = "k".repeat(40);
const RECORDING = "b2000000-0000-4000-8000-000000000002";
const base = { userId: USER, recordingId: RECORDING, transcript: "T", history: [{ role: "user" as const, message: "Q" }], message: "Q" };

function respond(status: number, body: unknown) {
  return vi.fn<typeof fetch>(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
}

async function readAll(result: Awaited<ReturnType<typeof askWorker>>) {
  if (!("stream" in result)) throw new Error("expected a stream");
  return new Response(result.stream).text();
}

describe("askWorker", () => {
  beforeEach(() => {
    vi.stubEnv("CRAB_AI_WORKER_URL", "https://crabai.example.workers.dev");
    vi.stubEnv("CRAB_AI_WORKER_SECRET", SECRET);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("sends the secret, the user id and the capped payload", async () => {
    const fetchImpl = respond(200, "Hi");
    const history = Array.from({ length: 25 }, (_, i) => ({ role: "user" as const, message: `m${i}` }));
    const result = await askWorker({ ...base, transcript: "x".repeat(700_000), history, fetchImpl });
    expect(await readAll(result)).toBe("Hi");

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://crabai.example.workers.dev");
    const headers = init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${SECRET}`);
    expect(headers["X-Crab-User-Id"]).toBe(USER);
    const sent = JSON.parse(init?.body as string);
    expect(sent.transcript).toHaveLength(600_000);
    expect(sent.stream).toBe(true);
    expect(sent.history).toHaveLength(10);
    expect(sent.history[0].message).toBe("m15");
    expect(sent.recordingId).toBe(RECORDING);
  });

  it("sends a question about many recordings with the chat as its session", async () => {
    const sources = [{ ref: 1, title: "Cells", folder: "Home", date: "2026-10-01", text: "T" }];
    const history = Array.from({ length: 12 }, (_, i) => ({ role: "assistant" as const, message: `${i}`.padEnd(9_000, "x") }));
    const fetchImpl = respond(200, "Hi");
    expect(await readAll(await askChatWorker({ userId: USER, chatId: RECORDING, sources, catalog: "C", marks: "M", planner: "P", history, message: "Q", fetchImpl }))).toBe("Hi");
    const sent = JSON.parse(fetchImpl.mock.calls[0][1]?.body as string);
    expect(sent).toMatchObject({ sources, catalog: "C", marks: "M", planner: "P", message: "Q", sessionId: RECORDING, stream: true });
    expect(sent.history).toHaveLength(10);
    expect(sent.history[0].message).toHaveLength(8_000);
    expect(sent.transcript).toBeUndefined();
  });

  it("stops waiting when the caller gives up", async () => {
    const leave = new AbortController();
    leave.abort();
    const fetchImpl = vi.fn<typeof fetch>(async (_, init) => {
      init?.signal?.throwIfAborted();
      return new Response("Hi");
    });
    const result = await askChatWorker({ userId: USER, chatId: RECORDING, sources: [], catalog: "", marks: "", planner: "", history: [], message: "Q", signal: leave.signal, fetchImpl });
    expect(result).toHaveProperty("error");
  });

  it("reports the worker's status in the error", async () => {
    expect(await askWorker({ ...base, fetchImpl: respond(500, "boom") })).toEqual({ error: "AI service error: 500", status: 502 });
  });

  it("explains a rate limit", async () => {
    expect(await askWorker({ ...base, fetchImpl: respond(429, {}) })).toMatchObject({ status: 429 });
  });

  it("reports a timeout", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new DOMException("timed out", "TimeoutError");
    });
    expect(await askWorker({ ...base, fetchImpl })).toEqual({ error: "AI request timed out. Please try again.", status: 504 });
  });

  it("streams the answer through in pieces", async () => {
    const encoder = new TextEncoder();
    const fetchImpl = vi.fn<typeof fetch>(
      async () =>
        new Response(
          new ReadableStream({
            start(c) {
              c.enqueue(encoder.encode("Hel"));
              c.enqueue(encoder.encode("lo"));
              c.close();
            },
          }),
        ),
    );
    expect(await readAll(await askWorker({ ...base, fetchImpl }))).toBe("Hello");
  });

  it("doesn't time out an answer that is still streaming", async () => {
    vi.useFakeTimers();
    try {
      const result = await askWorker({ ...base, fetchImpl: respond(200, "Hi") });
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(await readAll(result)).toBe("Hi");
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ["no secret", { CRAB_AI_WORKER_SECRET: "" }],
    ["a short secret", { CRAB_AI_WORKER_SECRET: "short" }],
    ["plain http to a remote host", { CRAB_AI_WORKER_URL: "http://crabai.example.workers.dev" }],
  ])("fails closed with %s, without calling out", async (_, env) => {
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    const fetchImpl = respond(200, { response: "Hi" });
    expect(await askWorker({ ...base, fetchImpl })).toMatchObject({ status: 503 });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
