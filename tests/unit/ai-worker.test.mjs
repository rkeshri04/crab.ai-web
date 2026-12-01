import { beforeAll, describe, expect, it, vi } from "vitest";
import worker from "../../workers/ai/index.js";

// Workers have crypto.subtle.timingSafeEqual; Node doesn't, so the test adds an equivalent.
beforeAll(() => {
  if (!crypto.subtle.timingSafeEqual) {
    crypto.subtle.timingSafeEqual = (a, b) => {
      const x = new Uint8Array(a);
      const y = new Uint8Array(b);
      if (x.length !== y.length) return false;
      let diff = 0;
      for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
      return diff === 0;
    };
  }
});

const SECRET = "s".repeat(40);
const USER = "a1000000-0000-4000-8000-000000000001";

function makeEnv({ allow = true, reply = { response: "Hi" } } = {}) {
  return {
    CRAB_AI_WORKER_SECRET: SECRET,
    WORKER_AI_BIND: { run: vi.fn(async () => reply) },
    AI_RATE_LIMITER: { limit: vi.fn(async () => ({ success: allow })) },
  };
}

function call(env, { body = { transcript: "T", history: [], message: "Summarize" }, headers = {}, method = "POST", raw } = {}) {
  const init = {
    method,
    headers: { Authorization: `Bearer ${SECRET}`, "X-Crab-User-Id": USER, "Content-Type": "application/json", ...headers },
  };
  if (method !== "GET") init.body = raw ?? JSON.stringify(body);
  return worker.fetch(new Request("https://worker.test/", init), env);
}

describe("AI worker", () => {
  it("answers an authenticated request and sends no CORS headers", async () => {
    const env = makeEnv();
    const res = await call(env);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ response: "Hi" });
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(env.AI_RATE_LIMITER.limit).toHaveBeenCalledWith({ key: USER });
  });

  it.each([
    ["no secret", { Authorization: "" }],
    ["a wrong secret", { Authorization: `Bearer ${"x".repeat(40)}` }],
    ["a different scheme", { Authorization: `Basic ${SECRET}` }],
  ])("rejects %s with 401 and never runs the model", async (_, headers) => {
    const env = makeEnv();
    const res = await call(env, { headers });
    expect(res.status).toBe(401);
    expect(env.WORKER_AI_BIND.run).not.toHaveBeenCalled();
  });

  it("fails closed when the secret isn't configured", async () => {
    const env = { ...makeEnv(), CRAB_AI_WORKER_SECRET: undefined };
    const res = await call(env, { headers: { Authorization: "Bearer undefined" } });
    expect(res.status).toBe(500);
    expect(env.WORKER_AI_BIND.run).not.toHaveBeenCalled();
  });

  it("rejects browser preflights and other methods", async () => {
    expect((await call(makeEnv(), { method: "OPTIONS" })).status).toBe(405);
    expect((await call(makeEnv(), { method: "GET" })).status).toBe(405);
  });

  it("returns 429 when the user is over the rate limit", async () => {
    const env = makeEnv({ allow: false });
    const res = await call(env);
    expect(res.status).toBe(429);
    expect(env.WORKER_AI_BIND.run).not.toHaveBeenCalled();
  });

  it.each([
    ["a missing user id", { headers: { "X-Crab-User-Id": "" } }, 400],
    ["a non-JSON content type", { headers: { "Content-Type": "text/plain" } }, 415],
    ["invalid JSON", { raw: "{" }, 400],
    ["an empty message", { body: { message: " " } }, 400],
    ["a message over 2000 characters", { body: { message: "x".repeat(2001) } }, 400],
    ["a bad history entry", { body: { message: "m", history: [{ role: "system", message: "x" }] } }, 400],
    ["a body over 2 MiB", { raw: JSON.stringify({ message: "m", transcript: "x".repeat(2 * 1024 * 1024) }) }, 413],
  ])("rejects %s", async (_, opts, status) => {
    const env = makeEnv();
    expect((await call(env, opts)).status).toBe(status);
    expect(env.WORKER_AI_BIND.run).not.toHaveBeenCalled();
  });

  it("keeps the prompt shape: whole transcript up to 600k chars, last 10 turns, then the message", async () => {
    const env = makeEnv();
    const history = Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", message: `turn ${i}` }));
    await call(env, { body: { transcript: "a".repeat(600_001), history, message: "Q" } });
    const [model, { messages, max_tokens }] = env.WORKER_AI_BIND.run.mock.calls[0];
    expect(model).toBe("@cf/google/gemma-4-26b-a4b-it");
    expect(max_tokens).toBe(8192);
    expect(messages[0].role).toBe("system");
    expect(messages[0].content).toContain("a".repeat(600_000));
    expect(messages[0].content).not.toContain("a".repeat(600_001));
    expect(messages[0].content).toContain("Only the first 600000 of 600001 characters"); // the model is told it was cut
    expect(messages).toHaveLength(1 + 10 + 1);
    expect(messages[1]).toEqual({ role: "user", content: "turn 20" });
    expect(messages.at(-1)).toEqual({ role: "user", content: "Q" });
  });

  it("sends the recording as session affinity (prompt caching) and uses the AI Gateway when configured", async () => {
    const RECORDING = "b2000000-0000-4000-8000-000000000002";
    const env = makeEnv();
    await call(env, { body: { transcript: "T", message: "Q", recordingId: RECORDING } });
    expect(env.WORKER_AI_BIND.run.mock.calls[0][2]).toEqual({ extraHeaders: { "x-session-affinity": RECORDING } });

    const noRecording = makeEnv();
    await call(noRecording, { body: { message: "Q" } });
    expect(noRecording.WORKER_AI_BIND.run.mock.calls[0][2]).toEqual({ extraHeaders: { "x-session-affinity": USER } });

    const gateway = { ...makeEnv(), AI_GATEWAY_ID: "crabai" };
    await call(gateway, { body: { message: "Q" } });
    expect(gateway.WORKER_AI_BIND.run.mock.calls[0][2].gateway).toEqual({ id: "crabai" });
  });

  it("keeps the transcript at the start of an identical prompt prefix between turns", async () => {
    const env = makeEnv();
    await call(env, { body: { transcript: "same", message: "First" } });
    await call(env, { body: { transcript: "same", message: "Second", history: [{ role: "user", message: "First" }, { role: "assistant", message: "A" }] } });
    const [a, b] = env.WORKER_AI_BIND.run.mock.calls.map((c) => c[1].messages);
    expect(a[0]).toEqual(b[0]); // same system prompt, so the cached prefix is reused
  });

  it("rejects a bad recordingId", async () => {
    const env = makeEnv();
    expect((await call(env, { body: { message: "Q", recordingId: "nope" } })).status).toBe(400);
  });

  it("strips thinking output and falls back when the model returns nothing", async () => {
    const thought = await call(makeEnv({ reply: { response: "<|channel>thought hmm<channel|> Answer" } }));
    expect(await thought.json()).toEqual({ response: "Answer" });
    const empty = await call(makeEnv({ reply: {} }));
    expect(await empty.json()).toEqual({ response: "I'm sorry, I couldn't generate a response." });
  });

  it("returns 502 when the model throws", async () => {
    const env = makeEnv();
    env.WORKER_AI_BIND.run.mockRejectedValueOnce(new Error("boom"));
    expect((await call(env)).status).toBe(502);
  });

  describe("streaming", () => {
    const sse = (...events) =>
      new ReadableStream({
        start(c) {
          const enc = new TextEncoder();
          for (const e of events) c.enqueue(enc.encode(e));
          c.close();
        },
      });
    const data = (o) => `data: ${JSON.stringify(o)}\n\n`;

    it("streams plain text, from native and OpenAI-style events, with thinking removed", async () => {
      const env = makeEnv({
        reply: sse(
          data({ response: "<|chan" }),
          data({ choices: [{ delta: { content: "nel>thought hmm<channel|> An" } }] }),
          "data: [DONE]\n\n",
          data({ response: "swer" }),
        ),
      });
      const res = await call(env, { body: { transcript: "T", message: "Q", stream: true } });
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toContain("text/plain");
      expect(await res.text()).toBe("Answer");
      expect(env.WORKER_AI_BIND.run.mock.calls[0][1].stream).toBe(true);
    });

    it("handles events split across network chunks", async () => {
      const line = data({ response: "Hi" });
      const env = makeEnv({ reply: sse(line.slice(0, 7), line.slice(7)) });
      expect(await (await call(env, { body: { message: "Q", stream: true } })).text()).toBe("Hi");
    });

    it("says so when the model streams nothing", async () => {
      const env = makeEnv({ reply: sse("data: [DONE]\n\n") });
      expect(await (await call(env, { body: { message: "Q", stream: true } })).text()).toBe("I'm sorry, I couldn't generate a response.");
    });

    it("returns 502 when the model can't start streaming", async () => {
      const env = makeEnv();
      env.WORKER_AI_BIND.run.mockRejectedValueOnce(new Error("boom"));
      expect((await call(env, { body: { message: "Q", stream: true } })).status).toBe(502);
    });
  });
});
