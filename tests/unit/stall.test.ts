import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMicLevelMeter, createSpeechDetector } from "@/lib/recording/micLevel";
import { createStallWatch, QUIET_RESET_MS, STALL_SPEECH_MS } from "@/lib/recording/stallWatch";

describe("createStallWatch", () => {
  /** Samples every 200 ms from `fromMs` to `toMs`, and returns the first stall found. */
  function sample(watch: ReturnType<typeof createStallWatch>, fromMs: number, toMs: number, speech: (ms: number) => boolean = () => true) {
    for (let ms = fromMs; ms <= toMs; ms += 200) {
      const since = watch.sample(speech(ms), ms);
      if (since !== null) return { since, at: ms };
    }
    return null;
  }

  it("finds a stall once enough speech has gone unanswered, and says when it began", () => {
    expect(sample(createStallWatch(), 0, 60_000, (ms) => ms >= 10_000)).toEqual({ since: 10_000, at: 10_000 + STALL_SPEECH_MS - 200 });
  });

  it("counts only the speech, not the short pauses in it", () => {
    const found = sample(createStallWatch(), 0, 60_000, (ms) => ms % 400 === 0);
    expect(found?.since).toBe(0);
    expect(found?.at).toBeGreaterThan(STALL_SPEECH_MS * 1.9);
  });

  it("doesn't add up noises separated by long pauses", () => {
    const every = QUIET_RESET_MS + 400;
    expect(sample(createStallWatch(), 0, 600_000, (ms) => ms % every === 0)).toBeNull();
  });

  it("starts over when reset", () => {
    const watch = createStallWatch();
    expect(sample(watch, 0, 4_000)).toBeNull();
    watch.reset();
    expect(sample(watch, 4_200, 8_000)).toBeNull();
    expect(sample(watch, 8_200, 20_000)?.since).toBe(4_200);
  });

  it("doesn't take a long freeze for speech", () => {
    const watch = createStallWatch();
    expect(watch.sample(true, 0)).toBeNull();
    expect(watch.sample(true, 600_000)).toBeNull();
    expect(watch.sample(true, 600_200)).toBeNull();
  });

  it("still works when a hidden page samples only once a second", () => {
    const watch = createStallWatch();
    let since: number | null = null;
    for (let ms = 0; ms <= STALL_SPEECH_MS; ms += 1_000) since = watch.sample(true, ms);
    expect(since).toBe(0);
  });
});

describe("createSpeechDetector", () => {
  const hearsAll = (detect: (level: number) => boolean, levels: number[]) => levels.map(detect);

  it("hears speech above a quiet room", () => {
    expect(hearsAll(createSpeechDetector(), [0.002, 0.1, 0.08, 0.002, 0.12])).toEqual([false, true, true, false, true]);
  });

  it("ignores quiet sounds, however silent the room", () => {
    expect(hearsAll(createSpeechDetector(), [0.0001, 0.008, 0.0001])).toEqual([false, false, false]);
  });

  it("ignores steady noise, however loud", () => {
    expect(hearsAll(createSpeechDetector(), Array<number>(500).fill(0.2))).not.toContain(true);
  });

  it("gets used to a fan that starts mid-lecture", () => {
    const detect = createSpeechDetector();
    detect(0.002);
    const fan = Array.from({ length: 500 }, () => detect(0.05));
    expect(fan[0]).toBe(true);
    expect(fan.slice(200)).not.toContain(true);
  });

  it("isn't misled by a microphone that is silent while warming up", () => {
    expect(hearsAll(createSpeechDetector(), [0, 0, 0.05, 0.05])).toEqual([false, false, false, false]);
  });
});

describe("createMicLevelMeter", () => {
  class FakeTrack extends EventTarget {
    stop = vi.fn();
  }
  class FakeAudioContext {
    static all: FakeAudioContext[] = [];
    static level = 0;
    state = "running";
    constructor() {
      FakeAudioContext.all.push(this);
    }
    createAnalyser = () => ({ fftSize: 32, getFloatTimeDomainData: (samples: Float32Array) => samples.fill(FakeAudioContext.level) });
    createMediaStreamSource = () => ({ connect: () => {} });
    resume = vi.fn(async () => void (this.state = "running"));
    close = vi.fn(async () => {});
  }

  let tracks: FakeTrack[];
  const getUserMedia = vi.fn(async () => {
    const track = new FakeTrack();
    tracks.push(track);
    return { getTracks: () => [track] };
  });
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  beforeEach(() => {
    vi.useFakeTimers({ now: 0 });
    tracks = [];
    Object.assign(FakeAudioContext, { all: [], level: 0.002 });
    getUserMedia.mockClear();
    vi.stubGlobal("window", { setInterval, clearInterval });
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    vi.stubGlobal("AudioContext", FakeAudioContext);
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function openMeter() {
    const onSample = vi.fn<(speech: boolean) => void>();
    const meter = createMicLevelMeter(onSample);
    meter.open();
    await wait(0);
    return { meter, onSample };
  }

  it("reports whether someone is speaking", async () => {
    const { onSample } = await openMeter();
    await wait(200);
    FakeAudioContext.level = 0.1;
    await wait(200);
    expect(onSample.mock.calls).toEqual([[false], [true]]);
  });

  it("opens the microphone once, however often asked", async () => {
    const { meter } = await openMeter();
    meter.open();
    await wait(0);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });

  it("releases the microphone when closed, and stays closed", async () => {
    const { meter, onSample } = await openMeter();
    meter.close();
    meter.open();
    await wait(1_000);
    expect(tracks[0].stop).toHaveBeenCalled();
    expect(FakeAudioContext.all[0].close).toHaveBeenCalled();
    expect(onSample).not.toHaveBeenCalled();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });

  it("releases a microphone that arrives after closing", async () => {
    const meter = createMicLevelMeter(vi.fn());
    meter.open();
    meter.close();
    await wait(0);
    expect(tracks[0].stop).toHaveBeenCalled();
    expect(FakeAudioContext.all).toHaveLength(0);
  });

  it("reports nothing, and tries again later, when the microphone can't be opened", async () => {
    getUserMedia.mockRejectedValueOnce(new Error("blocked"));
    const { meter, onSample } = await openMeter();
    await wait(1_000);
    expect(onSample).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalled();
    meter.open();
    await wait(200);
    expect(onSample).toHaveBeenCalled();
  });

  it("doesn't throw in a browser without microphone access", async () => {
    vi.stubGlobal("navigator", {});
    const { onSample } = await openMeter();
    expect(onSample).not.toHaveBeenCalled();
  });

  it("releases the microphone if the level can't be read", async () => {
    vi.stubGlobal("AudioContext", undefined);
    await openMeter();
    expect(tracks[0].stop).toHaveBeenCalled();
  });

  it("opens another microphone after the device goes away", async () => {
    const { meter } = await openMeter();
    tracks[0].dispatchEvent(new Event("ended"));
    meter.open();
    await wait(0);
    expect(getUserMedia).toHaveBeenCalledTimes(2);
  });

  it("wakes a suspended audio context instead of reading silence", async () => {
    const { onSample } = await openMeter();
    FakeAudioContext.all[0].state = "suspended";
    await wait(200);
    expect(onSample).not.toHaveBeenCalled();
    expect(FakeAudioContext.all[0].resume).toHaveBeenCalled();
    await wait(200);
    expect(onSample).toHaveBeenCalled();
  });
});
