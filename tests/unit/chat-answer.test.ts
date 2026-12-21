import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ANSWER_INTERRUPTED, ANSWER_TIMED_OUT, ANSWER_UNREACHABLE, readChatAnswer } from "@/lib/chat/chat-answer";
import { chatStreamHeaderLine } from "@/lib/chat/chat-stream";
import { AI_STREAM_ERROR_MARKER } from "@/lib/validation";

const id = "a1000000-0000-4000-8000-000000000001";
const header = { token: id, context: { used: 1, shortened: 0, leftOut: 0, sources: { "1": id } } };
const line = chatStreamHeaderLine(header);

/** A fetch that answers with `pieces`, then ends, or with `hold` stays open until aborted. */
function answering(pieces: string[], { hold = false } = {}) {
  return vi.fn(async (_url: unknown, init?: RequestInit) => {
    const encoder = new TextEncoder();
    return new Response(
      new ReadableStream({
        start(controller) {
          for (const piece of pieces) controller.enqueue(encoder.encode(piece));
          if (!hold) return controller.close();
          init?.signal?.addEventListener("abort", () => controller.error(new DOMException("aborted", "AbortError")));
        },
      }),
    );
  });
}

const read = (fetch: typeof globalThis.fetch, options: { signal?: AbortSignal; onText?: (text: string) => void; idleMs?: number } = {}) =>
  readChatAnswer(id, { signal: new AbortController().signal, onText: () => {}, fetch, ...options });

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

describe("readChatAnswer", () => {
  it("sends only the chat's id and reports the answer as it grows", async () => {
    const fetch = answering([line.slice(0, 5), line.slice(5), "Ener", "gy."]);
    const texts: string[] = [];
    expect(await read(fetch, { onText: (t) => texts.push(t) })).toEqual({ outcome: "answered", header, text: "Energy." });
    expect(texts).toEqual(["", "Ener", "Energy."]);
    expect(fetch.mock.calls[0][0]).toBe("/api/chat");
    expect(JSON.parse(fetch.mock.calls[0][1]?.body as string)).toEqual({ chatId: id, today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
  });

  it("sends the date on the viewer's clock, not the server's", async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 7, 23, 30), toFake: ["Date"] });
    const fetch = answering([line, "Energy."]);
    await read(fetch);
    vi.useRealTimers();
    expect(JSON.parse(fetch.mock.calls[0][1]?.body as string).today).toBe("2026-12-07");
  });

  it("returns the server's error when there is no stream", async () => {
    const fetch = async () => Response.json({ error: "No answers left." }, { status: 429 });
    expect(await read(fetch)).toEqual({ outcome: "failed", header: null, text: "", error: "No answers left." });
    const broken = async () => new Response("<html>", { status: 502 });
    expect(await read(broken)).toMatchObject({ error: "AI service error: 502" });
  });

  it("fails with the token and the partial text when the stream ends in an error", async () => {
    const result = await read(answering([line, "Half", `${AI_STREAM_ERROR_MARKER}Couldn't save.`]));
    expect(result).toEqual({ outcome: "failed", header, text: "Half", error: "Couldn't save." });
  });

  it.each([
    ["nothing", []],
    ["only the header", [line]],
  ])("treats %s as interrupted", async (_, pieces) => {
    expect(await read(answering(pieces))).toMatchObject({ outcome: "failed", error: ANSWER_INTERRUPTED });
  });

  it("returns what had arrived when stopped", async () => {
    const stop = new AbortController();
    const result = await read(answering([line, "Half"], { hold: true }), {
      signal: stop.signal,
      onText: (text) => text && stop.abort(),
    });
    expect(result).toEqual({ outcome: "aborted", header, text: "Half" });
  });

  it("gives up when nothing arrives for too long", async () => {
    const result = await read(answering([line], { hold: true }), { idleMs: 10 });
    expect(result).toMatchObject({ outcome: "failed", header, error: ANSWER_TIMED_OUT });
  });

  it("says when the server couldn't be reached", async () => {
    const offline = async () => {
      throw new TypeError("Failed to fetch");
    };
    expect(await read(offline)).toMatchObject({ outcome: "failed", header: null, error: ANSWER_UNREACHABLE });
  });
});
