import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMicLevelMeter, createSpeechDetector, isVoiced } from "@/lib/recording/micLevel";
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

  it("counts a hidden page's rare samples as one reading each, not the time between them", () => {
    const watch = createStallWatch();
    const readings = STALL_SPEECH_MS / 200;
    const found: (number | null)[] = [];
    for (let i = 0; i <= readings; i++) found.push(watch.sample(true, i * 1_000));
    expect(found.slice(0, -1).every((since) => since === null)).toBe(true);
    expect(found.at(-1)).toBe(0);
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

const RATE = 48_000;

/** The samples the meter reads at once, made from their times in seconds. */
const sound = (at: (seconds: number, index: number) => number, length = 2048) => Float32Array.from({ length }, (_, i) => at(i / RATE, i));
const tone = (hz: number, level = 0.1) => sound((t) => level * Math.SQRT2 * Math.sin(2 * Math.PI * hz * t));

/** Repeatable noise between -1 and 1. */
function noise() {
  let seed = 7;
  return () => ((seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647) * 2 - 1;
}

describe("isVoiced", () => {
  it.each([80, 120, 220, 350])("hears a voice pitched at %i Hz", (hz) => {
    expect(isVoiced(tone(hz), RATE)).toBe(true);
  });

  it("hears a vowel, whose overtones are louder than its pitch", () => {
    const wave = (hz: number, t: number) => Math.sin(2 * Math.PI * hz * t);
    const hiss = noise();
    expect(isVoiced(sound((t) => 0.03 * wave(130, t) + 0.08 * wave(650, t) + 0.04 * wave(1040, t) + 0.01 * hiss()), RATE)).toBe(true);
  });

  it("ignores hiss, such as a fan or rustling paper", () => {
    const hiss = noise();
    expect(isVoiced(sound(() => 0.2 * hiss()), RATE)).toBe(false);
  });

  it("ignores a key click", () => {
    const hiss = noise();
    expect(isVoiced(sound((_, i) => (i < 600 ? 0 : 0.5 * hiss() * Math.exp(-(i - 600) / 150))), RATE)).toBe(false);
  });

  it("ignores a knock that rings and dies away", () => {
    expect(isVoiced(sound((t) => 0.5 * Math.sin(2 * Math.PI * 900 * t) * Math.exp(-t / 0.003)), RATE)).toBe(false);
  });

  it("ignores silence and a constant offset", () => {
    expect(isVoiced(sound(() => 0), RATE)).toBe(false);
    expect(isVoiced(sound(() => 0.2), RATE)).toBe(false);
  });
});

describe("createMicLevelMeter", () => {
  class FakeTrack extends EventTarget {
    stop = vi.fn();
  }
  class FakeAudioContext {
    static all: FakeAudioContext[] = [];
    static level = 0;
    static hiss = false;
    state = "running";
    sampleRate = RATE;
    constructor() {
      FakeAudioContext.all.push(this);
    }
    createAnalyser = () => ({
      fftSize: 2048,
      getFloatTimeDomainData: (samples: Float32Array) => {
        const hiss = noise();
        samples.set(FakeAudioContext.hiss ? sound(() => FakeAudioContext.level * hiss()) : tone(150, FakeAudioContext.level));
      },
    });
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
    Object.assign(FakeAudioContext, { all: [], level: 0.002, hiss: false });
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

  it("doesn't take a loud noise without a voice's pitch for speech", async () => {
    const { onSample } = await openMeter();
    await wait(200);
    Object.assign(FakeAudioContext, { level: 0.3, hiss: true });
    await wait(400);
    expect(onSample.mock.calls).toEqual([[false], [false], [false]]);
  });

  it("reports the loudness often, and falls to nothing when paused", async () => {
    const onLevel = vi.fn<(level: number) => void>();
    const meter = createMicLevelMeter(vi.fn(), onLevel);
    meter.open();
    await wait(0);
    FakeAudioContext.level = 0.1;
    await wait(200);
    expect(onLevel).toHaveBeenCalledTimes(4);
    expect(onLevel.mock.lastCall![0]).toBeCloseTo(0.1, 2);

    meter.pause();
    expect(onLevel.mock.lastCall).toEqual([0]);
    expect(tracks[0].stop).toHaveBeenCalled();
  });

  it("can be opened again after a pause", async () => {
    const { meter, onSample } = await openMeter();
    meter.pause();
    await wait(1_000);
    expect(onSample).not.toHaveBeenCalled();
    meter.open();
    await wait(200);
    expect(onSample).toHaveBeenCalled();
  });

  it("releases a microphone that arrives after pausing", async () => {
    const meter = createMicLevelMeter(vi.fn());
    meter.open();
    meter.pause();
    await wait(0);
    expect(tracks[0].stop).toHaveBeenCalled();
    expect(FakeAudioContext.all).toHaveLength(0);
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
