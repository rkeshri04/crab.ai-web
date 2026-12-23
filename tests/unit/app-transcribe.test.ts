import type { SpeechPlugin } from "@nextshell/speech/web";
import type { PluginHandle } from "@nextshell/web";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { appTranscribe, type AppTranscribeOptions } from "@/lib/recording/appTranscribe";
import { RESUME_INDEX_GAP, type FinalChunk } from "@/lib/validation";

const START = new Date("2026-12-23T10:00:00Z").getTime();

/** The app's half. It outlives the pages in these tests, as it does on the phone. */
function createApp() {
  let running: { session: string; startedAt: number; language: string; isMuted: boolean } | null = null;
  let sessions = 0;
  const handlers = new Map<string, Set<(data: unknown) => unknown>>();
  const call = vi.fn(async (method: string, args?: { language?: string; isMuted?: boolean }) => {
    if (method === "isSupported") return { isSupported: true, needsDownload: args!.language!.startsWith("de") };
    if (method === "start") {
      running = { session: `s${++sessions}`, startedAt: Date.now(), language: args!.language!, isMuted: false };
      return { session: running.session };
    }
    if (method === "stop") running = null;
    if (method === "setMuted") running!.isMuted = args!.isMuted!;
    if (method === "setLanguage") running!.language = args!.language!;
    if (method === "getSession") return running && { ...running, elapsed: (Date.now() - running.startedAt) / 1000, problem: null };
  });
  const on = (event: string, handler: (data: unknown) => unknown) => {
    const all = handlers.get(event) ?? new Set();
    handlers.set(event, all.add(handler));
    return () => void all.delete(handler);
  };
  return {
    speech: { call, on } as unknown as PluginHandle<SpeechPlugin>,
    call,
    send: (event: string, data: unknown) => Promise.allSettled([...(handlers.get(event) ?? [])].map(async (handler) => handler(data))),
    mute: () => void (running!.isMuted = true),
  };
}

const say = (session: string, index: number, start: number, text: string) => ({ session, index, start, end: start + 2, text, language: "en-US", isFinal: true });

let app: ReturnType<typeof createApp>;
let stored: Map<number, FinalChunk>;

function open(options: Partial<AppTranscribeOptions> = {}) {
  const callbacks = { onTextUpdate: vi.fn(), onProblem: vi.fn(), onGap: vi.fn(), onMuted: vi.fn() };
  const transcriber = appTranscribe({
    speech: app.speech,
    recordingId: "r",
    language: "en",
    startMs: Date.now(),
    saveChunk: async (chunk) => Boolean(stored.set(chunk.chunk_index, chunk)),
    onFlush: () => {},
    onLevel: () => {},
    onStarted: () => {},
    ...callbacks,
    ...options,
  });
  return { transcriber, ...callbacks };
}
const wait = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);

beforeEach(() => {
  vi.useFakeTimers({ now: START });
  const items = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => items.set(key, value) });
  vi.stubGlobal("navigator", { languages: ["en-US"] });
  vi.stubGlobal("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));
  vi.spyOn(console, "warn").mockImplementation(() => {});
  app = createApp();
  stored = new Map();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("stores text that comes late, twice and out of order once and in order", async () => {
  const { onTextUpdate } = open();
  await wait(1);
  await app.send("text", say("s1", 1, 40, "Two."));
  await app.send("text", say("s1", 0, 5, "One."));
  await app.send("text", say("s1", 1, 40, "Two."));
  await wait(1);
  expect(onTextUpdate).toHaveBeenLastCalledWith("One.\n\nTwo.", "");
  expect([...stored.keys()].sort()).toEqual([0, 1]);
  expect(stored.get(1)).toMatchObject({ transcript: "Two.", start_time: 40, end_time: 42 });
});

it("leaves text in the app that isn't safe, or is another recording's", async () => {
  open({ saveChunk: async () => false });
  await wait(1);
  expect(await app.send("text", say("s1", 0, 1, "Hi."))).toMatchObject([{ status: "rejected" }]);
  expect(await app.send("text", say("other", 0, 1, "Hi."))).toMatchObject([{ status: "rejected" }]);
});

it("a page that replaces the first joins its session, with the same indexes and times", async () => {
  open();
  await wait(60);
  await app.send("text", say("s1", 0, 5, "One."));
  app.mute();

  const second = open({ startMs: Date.now() - 60_000, earlier: { firstChunkIndex: 1 + RESUME_INDEX_GAP, transcript: "One." } });
  await wait(1);
  expect(app.call.mock.calls.filter(([method]) => method === "start")).toHaveLength(1);
  expect(second.onMuted).toHaveBeenCalledWith(true);
  await app.send("text", say("s1", 0, 5, "One."));
  await app.send("text", say("s1", 1, 70, "Two."));
  await wait(1);
  expect(second.onTextUpdate).toHaveBeenLastCalledWith("One.\n\nTwo.", "");
  expect(stored.get(1)).toMatchObject({ start_time: 70 });
});

it("keeps the microphone while muted, and hears of muting on the Lock Screen", async () => {
  const { transcriber, onMuted } = open();
  await transcriber.setMuted(true);
  expect(app.call).toHaveBeenLastCalledWith("setMuted", { isMuted: true, keepMicrophone: true });
  await transcriber.setMuted(false);
  app.mute();
  transcriber.pageVisible(true);
  await wait(1);
  expect(onMuted).toHaveBeenCalledExactlyOnceWith(true);
});

it("downloads a new language before using it, and stopping doesn't wait for that", async () => {
  const { transcriber, onProblem } = open();
  await wait(1);
  void transcriber.changeLanguage("de");
  await wait(1);
  expect(onProblem).toHaveBeenLastCalledWith("downloading");
  await app.send("download", { language: "de-DE", progress: 1 });
  await wait(1);
  expect(app.call).toHaveBeenCalledWith("setLanguage", { language: "de-DE" });
  expect(onProblem).toHaveBeenLastCalledWith(null);

  void transcriber.changeLanguage("de");
  await wait(1);
  await transcriber.stop();
  expect(app.call).toHaveBeenLastCalledWith("stop");
});

it("reports the app's gaps on the recording's clock, but not a change of language", async () => {
  const { onGap } = open();
  await wait(1);
  const gap = { session: "s1", index: 0, start: 10, end: 40 };
  await app.send("gap", { ...gap, reason: "language" });
  expect(onGap).not.toHaveBeenCalled();
  await app.send("gap", { ...gap, reason: "interrupted" });
  expect(onGap).toHaveBeenCalledExactlyOnceWith("interrupted", START + 10_000, START + 40_000);
});
