import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  handleLiveTranscribe,
  HANGS_BEFORE_ON_DEVICE,
  LAST_WORDS_TIMEOUT_MS,
  MAX_RETRY_MS,
  MIN_OUTAGE_MS,
  NETWORK_ERRORS_BEFORE_ON_DEVICE,
  RETURN_GRACE_MS,
  SERVER_RETRY_MS,
  START_TIMEOUT_MS,
  WORKING_AFTER_MS,
  type SpeechProblem,
} from "@/lib/recording/handleLiveTranscribe";
import { speechLocale } from "@/lib/recording/speechApi";
import { STALL_SPEECH_MS } from "@/lib/recording/stallWatch";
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
  processLocally?: boolean;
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
  vi.stubGlobal("navigator", { languages: [] });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setup(earlier?: { seconds: number; transcript: string }) {
  const saved: TranscriptSegment[] = [];
  const problems: (SpeechProblem | null)[] = [];
  let shown = "";
  let parts = { final: "", interim: "" };
  const onStall = vi.fn();
  const onListening = vi.fn();
  const onOutage = vi.fn();
  const engines: boolean[] = [];
  const session = handleLiveTranscribe({
    language: "en",
    earlier,
    saveSegment: async (segment) => void saved.push(segment),
    onFlush: () => {},
    onTextUpdate: (final, interim) => {
      shown = [final, interim].filter(Boolean).join(" ");
      parts = { final, interim };
    },
    onProblem: (problem) => problems.push(problem),
    onStall,
    onListening,
    onOutage,
    onEngine: (onDevice) => engines.push(onDevice),
  })!;
  const text = () => saved.map((s) => s.text).join(" | ");
  return { session, saved, problems, text, onStall, onListening, onOutage, engines, shown: () => shown, parts: () => parts };
}

/** Runs `pending` to completion under fake timers. */
async function finish(pending: Promise<void>, ms = 1_000) {
  await wait(ms);
  await pending;
}

describe("the live transcript", () => {
  it("hands over final and interim text apart", () => {
    const { parts } = setup();
    latest().say("settled");
    latest().say("still changing ", false);
    expect(parts()).toEqual({ final: "settled", interim: "still changing" });
    latest().say("still changed");
    expect(parts()).toEqual({ final: "settled still changed", interim: "" });
  });

  it("starts a paragraph after about 30 seconds of speech", async () => {
    const { parts } = setup();
    latest().say("one");
    await wait(29_000);
    latest().say("two");
    await wait(1_000);
    latest().say("three");
    expect(parts().final).toBe("one two\n\nthree");
  });

  it("places text by when it began, not by when it became final", async () => {
    const { parts } = setup();
    latest().say("one");
    await wait(20_000);
    latest().say("tw", false);
    await wait(15_000);
    latest().say("two");
    expect(parts().final).toBe("one two");
  });

  it("keeps the paragraphs of a resumed recording, and starts below them", () => {
    const { parts } = setup({ seconds: 40, transcript: "first\n\nsecond" });
    latest().say("third");
    expect(parts().final).toBe("first\n\nsecond\n\nthird");
  });
});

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
    await wait(1_000);
    await wait(WORKING_AFTER_MS);
    expect(problems).toEqual(["network"]); // without audio, running proves nothing
    latest().onaudiostart!();
    await wait(WORKING_AFTER_MS - 1);
    expect(problems).toEqual(["network"]);
    await wait(1);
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

describe("a page that was hidden", () => {
  it("doesn't call the microphone blocked, and listens again as soon as it is shown", async () => {
    const { session, problems, onOutage } = setup();
    session.pageVisible(false);
    latest().fail("not-allowed"); // Safari's answer to a page that isn't on screen
    await wait(1_000);
    latest().fail("not-allowed");
    expect(problems).toEqual(["failed"]);

    vi.setSystemTime(60_000);
    const before = FakeRecognition.all.length;
    session.pageVisible(true);
    expect(FakeRecognition.all).toHaveLength(before + 1);
    latest().say("back again");
    expect(problems).toEqual(["failed", null]);
    expect(onOutage).toHaveBeenCalledExactlyOnceWith(0, 60_000);
  });

  it("tries again when the refusal arrives, or the microphone is still away, after it is shown", async () => {
    const { session, problems } = setup();
    session.pageVisible(false);
    vi.setSystemTime(60_000);
    session.pageVisible(true);
    latest().fail("not-allowed");
    await wait(1_000);
    latest().fail("not-allowed");
    await wait(2_000);
    latest().onaudiostart?.();
    await wait(WORKING_AFTER_MS);
    expect(problems).toEqual(["failed", null]);
  });

  it("still says that the microphone is blocked when it really is", async () => {
    const { session, problems } = setup();
    session.pageVisible(false);
    vi.setSystemTime(60_000);
    session.pageVisible(true);
    for (let waited = 0; waited <= RETURN_GRACE_MS * 2; waited += 1_000) {
      latest().onerror?.({ error: "not-allowed" });
      latest().onend?.();
      await wait(1_000);
    }
    expect(problems).toEqual(["failed", "mic-blocked"]);

    // Known to be blocked: coming back, perhaps from the settings, tries once.
    const before = FakeRecognition.all.length;
    session.pageVisible(false);
    session.pageVisible(true);
    latest().fail("not-allowed");
    await wait(MAX_RETRY_MS);
    expect(FakeRecognition.all).toHaveLength(before + 1);
    expect(problems.at(-1)).toBe("mic-blocked");
  });

  it("leaves a recognizer that kept running alone", () => {
    const { session } = setup();
    session.pageVisible(false);
    session.pageVisible(true);
    expect(FakeRecognition.all).toHaveLength(1);
  });

  it("stays muted", () => {
    const { session } = setup();
    void session.setMuted(true);
    session.pageVisible(false);
    session.pageVisible(true);
    expect(FakeRecognition.all).toHaveLength(1);
  });
});

describe("a recognizer that hangs", () => {
  type Session = ReturnType<typeof setup>["session"];
  const SAMPLE_MS = 200;

  /** The microphone reports speech, or silence, for this long. */
  async function hear(session: Session, ms: number, speech = true) {
    for (let t = 0; t < ms; t += SAMPLE_MS) {
      await wait(SAMPLE_MS);
      session.micSample(speech);
    }
  }
  /** Just enough speech to count as a stall: the first sample only starts the clock. */
  const stall = (session: Session) => hear(session, STALL_SPEECH_MS + SAMPLE_MS);

  it("is replaced after a pause, keeping its unfinished words and reporting the gap", async () => {
    const { session, text, onStall, problems } = setup();
    const old = latest();
    old.say("half a sentence", false);
    await stall(session);

    expect(old.abort).toHaveBeenCalled();
    expect(old.onresult).toBeNull();
    expect(onStall.mock.calls).toEqual([[SAMPLE_MS, Date.now() + 1_000]]);
    await wait(999);
    expect(FakeRecognition.all).toHaveLength(1);
    await wait(1);
    expect(FakeRecognition.all).toHaveLength(2);
    await session.flush();
    expect(text()).toBe("half a sentence");
    expect(problems).toEqual([]);
  });

  it("isn't suspected during silence", async () => {
    const { session, onStall } = setup();
    await hear(session, STALL_SPEECH_MS * 10, false);
    expect(onStall).not.toHaveBeenCalled();
    expect(latest().abort).not.toHaveBeenCalled();
  });

  it("isn't suspected while results keep arriving", async () => {
    const { session, onStall } = setup();
    for (let i = 0; i < 5; i++) {
      await hear(session, STALL_SPEECH_MS - 1_000);
      latest().say("still here", i % 2 === 0);
    }
    expect(onStall).not.toHaveBeenCalled();
  });

  it("waits longer each time it hangs again, until words arrive", async () => {
    const { session } = setup();
    const replacedAfter = async (ms: number) => {
      const count = FakeRecognition.all.length;
      await stall(session);
      await wait(ms - 1);
      expect(FakeRecognition.all).toHaveLength(count);
      await wait(1);
      expect(FakeRecognition.all).toHaveLength(count + 1);
    };
    await replacedAfter(1_000);
    await replacedAfter(2_000);
    await replacedAfter(4_000);
    latest().say("working again");
    await replacedAfter(1_000);
  });

  it("is left alone while stopping", async () => {
    const { session, onStall } = setup();
    await hear(session, STALL_SPEECH_MS - SAMPLE_MS);
    FakeRecognition.hang = true;
    const stopping = session.stop();
    await hear(session, 2_000);
    await finish(stopping, LAST_WORDS_TIMEOUT_MS);
    await hear(session, STALL_SPEECH_MS * 2);
    expect(onStall).not.toHaveBeenCalled();
    expect(FakeRecognition.all).toHaveLength(1);
  });

  it("is left alone while the language is changing", async () => {
    const { session, onStall } = setup();
    await hear(session, STALL_SPEECH_MS - SAMPLE_MS);
    FakeRecognition.hang = true;
    const changing = session.changeLanguage("es");
    await hear(session, 2_000);
    FakeRecognition.hang = false;
    await finish(changing, LAST_WORDS_TIMEOUT_MS);
    expect(onStall).not.toHaveBeenCalled();
    expect(FakeRecognition.all).toHaveLength(2);
  });

  it("isn't suspected while waiting for the user", async () => {
    const { session, onStall } = setup();
    latest().fail("not-allowed");
    await hear(session, STALL_SPEECH_MS * 2);
    expect(onStall).not.toHaveBeenCalled();
    expect(FakeRecognition.all).toHaveLength(1);
  });

  it("goes unnoticed, without errors, when the microphone can't be measured", async () => {
    setup();
    latest().say("quiet since", false);
    await wait(STALL_SPEECH_MS * 10);
    expect(latest().abort).not.toHaveBeenCalled();
    expect(console.warn).not.toHaveBeenCalled();
  });

  it("says when it has the microphone, so the meter can be opened", () => {
    const { onListening } = setup();
    expect(onListening).not.toHaveBeenCalled();
    latest().onaudiostart!();
    expect(onListening).toHaveBeenCalledTimes(1);
  });
});

describe("falling back to on-device recognition", () => {
  const available = vi.fn<(options: unknown) => Promise<string>>();
  class OnDeviceRecognition extends FakeRecognition {
    static available = available;
    static install = vi.fn(async () => true);
  }

  beforeEach(() => {
    available.mockReset().mockResolvedValue("available");
    vi.stubGlobal("window", { setInterval, clearInterval, SpeechRecognition: OnDeviceRecognition });
  });

  /** Fails as often as it takes to look for another engine, and lets the switch happen. */
  async function loseTheServer() {
    for (let i = 0; i < NETWORK_ERRORS_BEFORE_ON_DEVICE; i++) {
      latest().fail("network");
      await wait(i === NETWORK_ERRORS_BEFORE_ON_DEVICE - 1 ? 0 : MAX_RETRY_MS);
    }
  }

  it("switches only after repeated network errors, and says so", async () => {
    const { engines, problems } = setup();
    latest().fail("network");
    await wait(1_000);
    expect(latest().processLocally).toBeUndefined();
    expect(available).not.toHaveBeenCalled();

    latest().fail("network");
    await wait(0);
    expect(latest().processLocally).toBe(true);
    expect(available).toHaveBeenCalledWith({ langs: ["en-US"], processLocally: true });
    expect(engines).toEqual([true]);
    expect(problems).toEqual(["network", null]);
    // The retry that was waiting doesn't add a second recognizer.
    await wait(MAX_RETRY_MS);
    expect(FakeRecognition.all).toHaveLength(3);
  });

  it("forgets earlier errors once results arrive", async () => {
    const { engines } = setup();
    latest().fail("network");
    await wait(1_000);
    latest().say("the server is fine");
    latest().fail("network");
    await wait(1_000);
    expect(engines).toEqual([]);
  });

  it.each(["downloadable", "downloading", "unavailable"])("keeps retrying the server when the pack is %s", async (state) => {
    available.mockResolvedValue(state);
    const { engines, problems } = setup();
    await loseTheServer();
    await wait(MAX_RETRY_MS);
    expect(latest().processLocally).toBeUndefined();
    expect(FakeRecognition.all).toHaveLength(NETWORK_ERRORS_BEFORE_ON_DEVICE + 1);
    expect(engines).toEqual([]);
    expect(problems[0]).toBe("network");
  });

  it("changes nothing in a browser without on-device recognition", async () => {
    vi.stubGlobal("window", { setInterval, clearInterval, SpeechRecognition: FakeRecognition });
    const { engines } = setup();
    await loseTheServer();
    await wait(MAX_RETRY_MS);
    expect(latest().processLocally).toBeUndefined();
    expect(engines).toEqual([]);
  });

  it("stays on the device when its recognizer ends by itself", async () => {
    setup();
    await loseTheServer();
    latest().onend!();
    await wait(100);
    expect(latest().processLocally).toBe(true);
  });

  it("goes back to the server when online, keeping the last words", async () => {
    const { session, engines, text } = setup();
    await loseTheServer();
    FakeRecognition.lastWords = "said while offline";
    session.reconnected();
    await wait(1_000);
    await session.flush();
    expect(latest().processLocally).toBeUndefined();
    expect(engines).toEqual([true, false]);
    expect(text()).toBe("said while offline");
  });

  it("tries the server at once when online and not on the device", async () => {
    const { session } = setup();
    latest().fail("network");
    session.reconnected();
    expect(FakeRecognition.all).toHaveLength(2);
  });

  it("goes back to the server, for good, when the on-device engine fails", async () => {
    const { engines, problems } = setup();
    await loseTheServer();
    latest().fail("language-not-supported");
    await wait(1_000);
    expect(latest().processLocally).toBeUndefined();
    expect(problems.at(-1)).toBe("failed");
    await loseTheServer();
    await wait(MAX_RETRY_MS);
    expect(engines).toEqual([true, false]);
  });

  it("stays on the device through a microphone problem", async () => {
    const { engines, problems } = setup();
    await loseTheServer();
    latest().fail("audio-capture");
    await wait(1_000);
    expect(latest().processLocally).toBe(true);
    expect(engines).toEqual([true]);
    expect(problems.at(-1)).toBe("no-microphone");
  });

  it("starts the next language on the server", async () => {
    const { session, engines } = setup();
    await loseTheServer();
    await finish(session.changeLanguage("fr"));
    expect(latest().lang).toBe("fr-FR");
    expect(latest().processLocally).toBeUndefined();
    expect(engines).toEqual([true, false]);
  });

  it("doesn't switch after the recording has stopped", async () => {
    let answer: (state: string) => void = () => {};
    available.mockReturnValue(new Promise<string>((resolve) => (answer = resolve)));
    const { session, engines } = setup();
    await loseTheServer();
    await finish(session.stop());
    const count = FakeRecognition.all.length;
    answer("available");
    await wait(MAX_RETRY_MS);
    expect(FakeRecognition.all).toHaveLength(count);
    expect(engines).toEqual([]);
  });
});

describe("going offline", () => {
  const available = vi.fn<(options: unknown) => Promise<string>>();
  class OnDeviceRecognition extends FakeRecognition {
    static available = available;
    static install = vi.fn(async () => true);
  }

  beforeEach(() => {
    available.mockReset().mockResolvedValue("available");
    vi.stubGlobal("window", { setInterval, clearInterval, SpeechRecognition: OnDeviceRecognition });
  });

  it("moves to the device at once, without waiting for errors, keeping unfinished words", async () => {
    const { session, engines, text } = setup();
    latest().say("mid sentence", false);
    session.disconnected();
    await wait(0);
    await session.flush();
    expect(latest().processLocally).toBe(true);
    expect(engines).toEqual([true]);
    expect(text()).toBe("mid sentence");
  });

  it("changes nothing when the pack isn't installed", async () => {
    available.mockResolvedValue("downloadable");
    const { session, engines } = setup();
    session.disconnected();
    await wait(0);
    expect(FakeRecognition.all).toHaveLength(1);
    expect(engines).toEqual([]);
  });

  it("doesn't switch if the network returns while it is checking", async () => {
    const { session, engines } = setup();
    session.disconnected();
    session.reconnected();
    await wait(0);
    expect(engines).toEqual([]);
  });

  it("stays on the device after a language change", async () => {
    const { session, engines } = setup();
    session.disconnected();
    await wait(0);
    await finish(session.changeLanguage("fr"));
    expect(latest().lang).toBe("fr-FR");
    expect(latest().processLocally).toBe(true);
    expect(engines).toEqual([true, false, true]);
  });

  it("leaves a blocked microphone for the user to fix", async () => {
    const { session, engines } = setup();
    latest().fail("not-allowed");
    session.disconnected();
    await wait(0);
    expect(FakeRecognition.all).toHaveLength(1);
    expect(engines).toEqual([]);
  });
});

describe("muting", () => {
  it("stops listening, keeping the last words", async () => {
    const { session, text } = setup();
    FakeRecognition.lastWords = "before muting";
    await finish(session.setMuted(true));
    expect(text()).toBe("before muting");
    await wait(MAX_RETRY_MS);
    expect(FakeRecognition.all).toHaveLength(1);
  });

  it("starts nothing while muted, whatever asks", async () => {
    const { session } = setup();
    await finish(session.setMuted(true));
    session.retry();
    session.restart(0);
    session.reconnected();
    await finish(session.changeLanguage("es"));
    await wait(MAX_RETRY_MS);
    expect(FakeRecognition.all).toHaveLength(1);

    await finish(session.setMuted(false));
    expect(FakeRecognition.all).toHaveLength(2);
    expect(latest().lang).toBe("es-ES");
  });

  it("listens again when unmuted before the last words arrive", async () => {
    const { session } = setup();
    const muting = session.setMuted(true);
    const unmuting = session.setMuted(false);
    await finish(Promise.all([muting, unmuting]).then(() => {}));
    expect(FakeRecognition.all).toHaveLength(2);
  });

  it("clears a speech problem, as nothing is meant to be heard", async () => {
    const { session, problems } = setup();
    latest().fail("network");
    await finish(session.setMuted(true));
    expect(problems).toEqual(["network", null]);
  });

  it("doesn't start listening after the recording has stopped", async () => {
    const { session } = setup();
    await finish(session.stop());
    await finish(session.setMuted(false));
    expect(FakeRecognition.all).toHaveLength(1);
  });
});

describe("speechLocale", () => {
  it.each([
    ["the browser's region", ["en-IN"], "en-IN"],
    ["the first region of the language", ["en-GB", "en-IN"], "en-GB"],
    ["a language after others", ["hi-IN", "fr-CA", "en-AU"], "en-AU"],
    ["a later tag when the first has no region", ["en", "en-ZA"], "en-ZA"],
    ["a tag with a script", ["en-Latn-IN"], "en-IN"],
    ["a tag with extensions, in any case", ["EN-gb-u-hc-h23"], "en-GB"],
    ["the default without a region", ["en"], "en-US"],
    ["the default without the language", ["hi-IN"], "en-US"],
    ["the default for an empty list", [], "en-US"],
  ])("gives %s", (_, preferred, locale) => {
    expect(speechLocale("en", preferred)).toBe(locale);
  });

  it("skips numbered regions", () => {
    expect(speechLocale("es", ["es-419"])).toBe("es-ES");
    expect(speechLocale("es", ["es-419", "es-MX"])).toBe("es-MX");
  });
});

describe("the user's accent", () => {
  beforeEach(() => vi.stubGlobal("navigator", { languages: ["en-IN", "es-MX"] }));

  const langs = () => FakeRecognition.all.map((r) => r.lang);
  /** Lets the running recognizer hang until it is replaced. */
  async function hang(session: ReturnType<typeof setup>["session"]) {
    const count = FakeRecognition.all.length;
    while (FakeRecognition.all.length === count) {
      await wait(200);
      session.micSample(true);
    }
  }

  it("listens in the browser's region", () => {
    setup();
    expect(langs()).toEqual(["en-IN"]);
  });

  it("falls back to the default region, without showing a problem, when it isn't supported", async () => {
    const { problems } = setup();
    latest().fail("language-not-supported");
    await wait(100);
    expect(langs()).toEqual(["en-IN", "en-US"]);
    expect(problems).toEqual([]);

    latest().onend!();
    await wait(100);
    expect(latest().lang).toBe("en-US");
  });

  it("shows a problem, once, when the default region isn't supported either", async () => {
    const { problems } = setup();
    latest().fail("language-not-supported");
    await wait(100);
    latest().fail("language-not-supported");
    await wait(MAX_RETRY_MS);
    expect(langs()).toEqual(["en-IN", "en-US"]);
    expect(problems).toEqual(["language"]);
  });

  it("falls back after a hang if the region has never given a result", async () => {
    const { session } = setup();
    await hang(session);
    expect(langs()).toEqual(["en-IN", "en-US"]);
  });

  it("keeps a region that has given a result through a hang", async () => {
    const { session } = setup();
    latest().say("it works");
    await hang(session);
    expect(langs()).toEqual(["en-IN", "en-IN"]);
  });

  it("starts over when the language changes", async () => {
    const { session } = setup();
    latest().say("it works");
    await finish(session.changeLanguage("es"));
    expect(latest().lang).toBe("es-MX");
    await hang(session); // English having worked says nothing about this region
    expect(latest().lang).toBe("es-ES");
    await finish(session.changeLanguage("en"));
    expect(latest().lang).toBe("en-IN");
  });

  it.each([
    ["the regional pack", "available", "en-IN"],
    ["the default pack when only that is installed", "downloadable", "en-US"],
  ])("uses %s on the device", async (_, regional, locale) => {
    const available = vi.fn(async ({ langs }: { langs: string[] }) => (langs[0] === "en-IN" ? regional : "available"));
    class OnDeviceRecognition extends FakeRecognition {
      static available = available;
      static install = vi.fn(async () => true);
    }
    vi.stubGlobal("window", { setInterval, clearInterval, SpeechRecognition: OnDeviceRecognition });
    const { session } = setup();
    session.disconnected();
    await wait(0);
    expect(latest()).toMatchObject({ lang: locale, processLocally: true });
  });
});

const SAMPLE_MS = 200;
type Setup = ReturnType<typeof setup>;

/** Speaks into the microphone until the running recognizer is replaced for hanging. */
async function hang(session: Setup["session"]) {
  const old = latest();
  for (let t = 0; !old.abort.mock.calls.length; t += SAMPLE_MS) {
    if (t > STALL_SPEECH_MS * 2) throw new Error("The recognizer wasn't replaced");
    await wait(SAMPLE_MS);
    session.micSample(true);
  }
}
/** Lets the replacement for a hung recognizer start. */
async function hangAndRestart(session: Setup["session"]) {
  await hang(session);
  const count = FakeRecognition.all.length;
  while (FakeRecognition.all.length === count) await wait(SAMPLE_MS);
}

describe("speech lost to a failure", () => {
  it("is reported once it works again, up to when it started hearing", async () => {
    const { onOutage } = setup();
    await wait(2_000);
    latest().fail("network");
    await wait(10_000);
    expect(onOutage).not.toHaveBeenCalled();
    latest().onaudiostart!();
    await wait(WORKING_AFTER_MS);
    expect(onOutage.mock.calls).toEqual([[2_000, 12_000]]);
  });

  it("is one gap, however often the error changes or it is retried", async () => {
    const { onOutage } = setup();
    for (const error of ["network", "audio-capture", "network", "network"]) {
      latest().fail(error);
      await wait(MAX_RETRY_MS);
    }
    latest().say("back");
    expect(onOutage.mock.calls).toEqual([[0, 4 * MAX_RETRY_MS]]);
  });

  it("isn't reported when it was short", async () => {
    const { onOutage } = setup();
    latest().fail("network");
    await wait(MIN_OUTAGE_MS - 1);
    latest().say("back");
    expect(onOutage).not.toHaveBeenCalled();
  });

  it.each([
    ["muting", (session: Setup["session"]) => session.setMuted(true)],
    ["changing language", (session: Setup["session"]) => session.changeLanguage("es")],
    ["stopping", (session: Setup["session"]) => session.stop()],
  ])("ends with %s", async (_, change) => {
    const { session, onOutage } = setup();
    latest().fail("not-allowed");
    await wait(10_000);
    await finish(change(session));
    expect(onOutage.mock.calls).toEqual([[0, 10_000]]);
    await wait(MAX_RETRY_MS);
    expect(onOutage).toHaveBeenCalledTimes(1);
  });

  it("ends where the computer went to sleep", async () => {
    const { session, onOutage } = setup();
    latest().fail("network");
    vi.setSystemTime(600_000);
    session.restart(8_000);
    expect(onOutage.mock.calls).toEqual([[0, 8_000]]);
    latest().say("awake");
    expect(onOutage).toHaveBeenCalledTimes(1);
  });

  it("covers a hang that happens during it", async () => {
    const { session, onStall } = setup();
    latest().fail("network");
    await wait(1_000);
    await hang(session);
    expect(onStall).not.toHaveBeenCalled();
  });
});

describe("repeated hangs", () => {
  const available = vi.fn<(options: unknown) => Promise<string>>();
  class OnDeviceRecognition extends FakeRecognition {
    static available = available;
    static install = vi.fn(async () => true);
  }

  beforeEach(() => {
    available.mockReset().mockResolvedValue("available");
    vi.stubGlobal("window", { setInterval, clearInterval, SpeechRecognition: OnDeviceRecognition });
  });

  async function hangUntilSwitched(session: Setup["session"]) {
    for (let i = 0; i < HANGS_BEFORE_ON_DEVICE; i++) await hangAndRestart(session);
  }

  it("move to the device after the second in a row", async () => {
    const { session, engines } = setup();
    await hangAndRestart(session);
    expect(engines).toEqual([]);
    await hang(session);
    await wait(0);
    expect(engines).toEqual([true]);
    expect(latest().processLocally).toBe(true);
  });

  it("are counted again after a result", async () => {
    const { session, engines } = setup();
    for (let i = 0; i < 3; i++) {
      await hangAndRestart(session);
      latest().say("fine");
    }
    expect(engines).toEqual([]);
  });

  it("change nothing without a language pack", async () => {
    available.mockResolvedValue("downloadable");
    const { session, engines } = setup();
    await hangUntilSwitched(session);
    expect(latest().processLocally).toBeUndefined();
    expect(engines).toEqual([]);
  });

  it("try the server once more after 5 minutes, keeping the last words", async () => {
    const { session, engines, text } = setup();
    await hangUntilSwitched(session);
    await wait(SERVER_RETRY_MS - MAX_RETRY_MS);
    expect(engines).toEqual([true]);
    FakeRecognition.lastWords = "from the device";
    await wait(MAX_RETRY_MS + 1_000);
    await session.flush();
    expect(engines).toEqual([true, false]);
    expect(latest().processLocally).toBeUndefined();
    expect(text()).toBe("from the device");
  });

  it("stay on the device when the server hangs twice again", async () => {
    const { session, engines } = setup();
    await hangUntilSwitched(session);
    await wait(SERVER_RETRY_MS);
    await hangUntilSwitched(session);
    await wait(SERVER_RETRY_MS * 2);
    expect(engines).toEqual([true, false, true]);
    expect(latest().processLocally).toBe(true);
  });

  it("get a new retry once the server has worked again", async () => {
    const { session, engines } = setup();
    await hangUntilSwitched(session);
    await wait(SERVER_RETRY_MS);
    latest().say("the server is back");
    await hangUntilSwitched(session);
    await wait(SERVER_RETRY_MS);
    expect(engines).toEqual([true, false, true, false]);
  });

  it("on the device too go back to the server, for good", async () => {
    const { session, engines } = setup();
    await hangUntilSwitched(session);
    await hangUntilSwitched(session);
    expect(latest().processLocally).toBeUndefined();
    await hangUntilSwitched(session);
    await wait(SERVER_RETRY_MS);
    expect(engines).toEqual([true, false]);
  });

  it("don't time a retry after network errors", async () => {
    const { session, engines } = setup();
    session.disconnected();
    await wait(0);
    await wait(SERVER_RETRY_MS);
    expect(engines).toEqual([true]);
  });

  it.each([
    ["stopping", (session: Setup["session"]) => session.stop(), [true]],
    ["changing language", (session: Setup["session"]) => session.changeLanguage("es"), [true, false]],
  ])("forget the retry when %s", async (_, change, expected) => {
    const { session, engines } = setup();
    await hangUntilSwitched(session);
    await finish(change(session));
    const count = FakeRecognition.all.length;
    await wait(SERVER_RETRY_MS);
    expect(engines).toEqual(expected);
    expect(FakeRecognition.all).toHaveLength(count);
  });

  it("start nothing when the retry comes while muted", async () => {
    const { session } = setup();
    await hangUntilSwitched(session);
    await finish(session.setMuted(true));
    const count = FakeRecognition.all.length;
    await wait(SERVER_RETRY_MS);
    expect(FakeRecognition.all).toHaveLength(count);
    await finish(session.setMuted(false));
    expect(latest().processLocally).toBeUndefined();
  });
});

describe("a recognizer that never starts", () => {
  /** A microphone permission the test grants or withholds. */
  function permission(state: PermissionState) {
    const status = Object.assign(new EventTarget(), { state });
    vi.stubGlobal("navigator", { languages: [], permissions: { query: async () => status } });
    return (next: PermissionState) => {
      status.state = next;
      status.dispatchEvent(new Event("change"));
    };
  }

  it("is dropped, shown as a problem and retried", async () => {
    permission("granted");
    const { problems, onOutage } = setup();
    await wait(START_TIMEOUT_MS - 1);
    expect(problems).toEqual([]);
    await wait(1);
    expect(FakeRecognition.all[0].abort).toHaveBeenCalled();
    expect(problems).toEqual(["failed"]);
    await wait(1_000);
    expect(FakeRecognition.all).toHaveLength(2);
    latest().say("here now");
    expect(problems).toEqual(["failed", null]);
    expect(onOutage.mock.calls).toEqual([[0, START_TIMEOUT_MS + 1_000]]);
  });

  it("is timed once an earlier one has had audio, without the Permissions API", async () => {
    const { problems } = setup();
    latest().onaudiostart!();
    latest().onend!();
    await wait(100 + START_TIMEOUT_MS);
    expect(problems).toEqual(["failed"]);
  });

  it("is never timed out while the permission prompt is open", async () => {
    const answer = permission("prompt");
    const { problems } = setup();
    await wait(SERVER_RETRY_MS);
    expect(latest().abort).not.toHaveBeenCalled();
    answer("granted");
    await wait(START_TIMEOUT_MS);
    expect(problems).toEqual(["failed"]);
  });

  it.each([
    ["audio", () => latest().onaudiostart!()],
    ["a result", () => latest().say("hello")],
  ])("isn't suspected after %s", async (_, start) => {
    permission("granted");
    const { problems } = setup();
    await wait(0);
    start();
    await wait(START_TIMEOUT_MS * 2);
    expect(problems).toEqual([]);
    expect(FakeRecognition.all).toHaveLength(1);
  });

  it("counts as a hang", async () => {
    permission("granted");
    class OnDeviceRecognition extends FakeRecognition {
      static available = async () => "available";
      static install = async () => true;
    }
    vi.stubGlobal("window", { setInterval, clearInterval, SpeechRecognition: OnDeviceRecognition });
    const { engines } = setup();
    await wait(START_TIMEOUT_MS * 2 + 1_000);
    expect(engines).toEqual([true]);
  });

  it.each([
    ["stopping", (session: Setup["session"]) => session.stop()],
    ["muting", (session: Setup["session"]) => session.setMuted(true)],
  ])("is no longer timed after %s", async (_, change) => {
    permission("granted");
    const { session, problems } = setup();
    await wait(START_TIMEOUT_MS - 50);
    await finish(change(session));
    await wait(START_TIMEOUT_MS * 2);
    expect(problems).toEqual([]);
    expect(FakeRecognition.all).toHaveLength(1);
  });

  it("is timed afresh after a language change", async () => {
    permission("granted");
    const { session, problems } = setup();
    await wait(START_TIMEOUT_MS - 1_000);
    await finish(session.changeLanguage("es"));
    await wait(1_000);
    expect(problems).toEqual([]);
  });
});
