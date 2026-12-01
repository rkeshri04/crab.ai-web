import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { askWorker } = await import("@/server/ai");

const USER = "a1000000-0000-4000-8000-000000000001";
const SECRET = "k".repeat(40);
const base = { userId: USER, transcript: "T", history: [{ role: "user" as const, message: "Q" }], message: "Q" };

function respond(status: number, body: unknown) {
  return vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }));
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
    const fetchImpl = respond(200, { response: "Hi" });
    const history = Array.from({ length: 25 }, (_, i) => ({ role: "user" as const, message: `m${i}` }));
    expect(await askWorker({ ...base, transcript: "x".repeat(9000), history, fetchImpl })).toEqual({ response: "Hi" });

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://crabai.example.workers.dev");
    const headers = init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${SECRET}`);
    expect(headers["X-Crab-User-Id"]).toBe(USER);
    const sent = JSON.parse(init?.body as string);
    expect(sent.transcript).toHaveLength(8000);
    expect(sent.history).toHaveLength(20);
    expect(sent.history[0].message).toBe("m5");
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

  it("rejects an unexpected reply body", async () => {
    expect(await askWorker({ ...base, fetchImpl: respond(200, { nope: 1 }) })).toMatchObject({ status: 502 });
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
