import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  handleLiveTranscribe,
  LAST_WORDS_TIMEOUT_MS,
  MAX_RETRY_MS,
  WORKING_AFTER_MS,
  type SpeechProblem,
} from "@/lib/recording/handleLiveTranscribe";
import type { TranscriptSegment } from "@/lib/recording/transcriptBuffer";

type Handler<T = void> = ((event: T) => void) | null;

/** A recognizer the test speaks and fails through. Like a browser's, it ends a moment after stop(). */
class FakeRecognition {
  static all: FakeRecognition[] = [];
  static failStarts = 0;
  /** Delivered, as final, by the next stop(). */
  static lastWords: string | null = null;
  /** The next stop() is never answered. */
  static hang = false;

  lang = "";
  continuous = false;
  interimResults = false;
  onaudiostart: Handler = null;
  onresult: Handler<unknown> = null;
  onerror: Handler<{ error: string }> = null;
  onend: Handler = null;
  results: { isFinal: boolean; 0: { transcript: string } }[] = [];
  abort = vi.fn();

  start() {
    if (FakeRecognition.failStarts-- > 0) throw new Error("not yet");
    FakeRecognition.all.push(this);
  }

  stop() {
    if (FakeRecognition.hang) return;
    setTimeout(() => {
      if (FakeRecognition.lastWords) this.say(FakeRecognition.lastWords);
      FakeRecognition.lastWords = null;
      this.onend?.();
    }, 100);
  }

  say(transcript: string, isFinal = true) {
    if (this.results.at(-1)?.isFinal === false) this.results.pop(); // the final version replaces the interim one
    this.results.push({ isFinal, 0: { transcript } });
    this.onresult?.({ results: this.results });
  }

  /** Browsers report an error and then end. */
  fail(error: string) {
    this.onerror?.({ error });
    this.onend?.();
  }
}

const latest = () => FakeRecognition.all.at(-1)!;
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
  Object.assign(FakeRecognition, { all: [], failStarts: 0, lastWords: null, hang: false });
  vi.stubGlobal("window", { setInterval, clearInterval, SpeechRecognition: FakeRecognition });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setup() {
  const saved: TranscriptSegment[] = [];
  const problems: (SpeechProblem | null)[] = [];
  let shown = "";
  const session = handleLiveTranscribe({
    language: "en",
    saveSegment: async (segment) => void saved.push(segment),
    onFlush: () => {},
    onTextUpdate: (text) => (shown = text),
    onProblem: (problem) => problems.push(problem),
  })!;
  const text = () => saved.map((s) => s.text).join(" | ");
  return { session, saved, problems, text, shown: () => shown };
}

/** Runs `pending` to completion under fake timers. */
async function finish(pending: Promise<void>, ms = 1_000) {
  await wait(ms);
  await pending;
}

describe("stopping", () => {
  it("saves the words the recognizer delivers while stopping", async () => {
    const { session, text } = setup();
    latest().say("almost");
    latest().say("the last", false);
    FakeRecognition.lastWords = "the last words";
    await finish(session.stop());
    expect(text()).toBe("almost | the last words");
  });

  it("keeps unfinished words when the recognizer ends without finalizing them", async () => {
    const { session, text } = setup();
    latest().say("trailing words", false);
    await finish(session.stop());
    expect(text()).toBe("trailing words");
  });

  it("doesn't wait forever for a recognizer that never ends", async () => {
    const { session, text } = setup();
    latest().say("stuck", false);
    FakeRecognition.hang = true;
    await finish(session.stop(), LAST_WORDS_TIMEOUT_MS);
    expect(latest().abort).toHaveBeenCalled();
    expect(text()).toBe("stuck");
  });

  it("starts nothing afterwards", async () => {
    const { session } = setup();
    await finish(session.stop());
    session.retry();
    session.restart(0);
    await wait(MAX_RETRY_MS);
    expect(FakeRecognition.all).toHaveLength(1);
  });

  it("can be asked twice", async () => {
    const { session } = setup();
    const first = session.stop();
    expect(session.stop()).toBe(first);
    await finish(first);
  });
});

describe("changing language", () => {
  it("keeps the last words, then listens in the new language", async () => {
    const { session, text } = setup();
    latest().say("good", false);
    FakeRecognition.lastWords = "goodbye";
    await finish(session.changeLanguage("es"));
    expect(text()).toBe("goodbye");
    expect(FakeRecognition.all.map((r) => r.lang)).toEqual(["en-US", "es-ES"]);
  });

  it("stops cleanly when asked to stop during the change", async () => {
    const { session } = setup();
    const changing = session.changeLanguage("fr");
    const stopping = session.stop();
    await finish(Promise.all([changing, stopping]).then(() => {}));
    await wait(MAX_RETRY_MS);
    expect(FakeRecognition.all).toHaveLength(2);
  });
});

describe("recognizer problems", () => {
  it("replaces a recognizer that ends by itself, keeping its unfinished words", async () => {
    const { shown, problems } = setup();
    latest().say("cut off", false);
    latest().onend!();
    await wait(100);
    expect(FakeRecognition.all).toHaveLength(2);
    expect(shown()).toBe("cut off");
    expect(problems).toEqual([]);
  });

  it("treats silence as normal", async () => {
    const { problems } = setup();
    latest().fail("no-speech");
    await wait(100);
    expect(FakeRecognition.all).toHaveLength(2);
    expect(problems).toEqual([]);
  });

  it("reports a blocked microphone and waits for the user", async () => {
    const { session, problems } = setup();
    latest().fail("not-allowed");
    await wait(MAX_RETRY_MS * 2);
    expect(problems).toEqual(["mic-blocked"]);
    expect(FakeRecognition.all).toHaveLength(1);

    session.retry();
    expect(FakeRecognition.all).toHaveLength(2);
    latest().onaudiostart!();
    expect(problems).toEqual(["mic-blocked", null]);
  });

  it("retries a network failure, waiting longer each time", async () => {
    const { problems } = setup();
    latest().fail("network");
    await wait(999);
    expect(FakeRecognition.all).toHaveLength(1);
    await wait(1);
    expect(FakeRecognition.all).toHaveLength(2);
    latest().fail("network");
    await wait(1_999);
    expect(FakeRecognition.all).toHaveLength(2);
    await wait(1);
    expect(FakeRecognition.all).toHaveLength(3);
    expect(problems).toEqual(["network"]);
  });

  it("clears the problem once words arrive", async () => {
    const { problems } = setup();
    latest().fail("audio-capture");
    await wait(1_000);
    latest().say("back");
    expect(problems).toEqual(["no-microphone", null]);
  });

  it("clears the problem once a recognizer keeps running", async () => {
    const { problems } = setup();
    latest().fail("network");
    await wait(1_000 + WORKING_AFTER_MS);
    expect(problems).toEqual(["network", null]);
  });

  it("retries a recognizer that fails to start", async () => {
    FakeRecognition.failStarts = 1;
    const { problems } = setup();
    expect(problems).toEqual(["failed"]);
    await wait(1_000);
    expect(FakeRecognition.all).toHaveLength(1);
  });

  it("listens again when another language is chosen", async () => {
    const { session, problems } = setup();
    latest().fail("language-not-supported");
    await finish(session.changeLanguage("de"));
    expect(latest().lang).toBe("de-DE");
    expect(problems).toEqual(["language", null]);
  });
});

describe("restarting after sleep", () => {
  it("replaces the recognizer and keeps the words it hadn't finalized", async () => {
    const { session, saved, shown } = setup();
    const old = latest();
    old.say("half a sentence", false);
    vi.setSystemTime(600_000);
    session.restart(3_000);
    await session.flush();
    expect(old.abort).toHaveBeenCalled();
    expect(old.onresult).toBeNull();
    expect(FakeRecognition.all).toHaveLength(2);
    expect(saved).toEqual([{ text: "half a sentence", startTime: 0, endTime: 3 }]);
    expect(shown()).toBe("half a sentence");
  });
});
