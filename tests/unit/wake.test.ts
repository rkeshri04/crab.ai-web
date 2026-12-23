import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keepScreenAwake, type ScreenAwakeStatus } from "@/lib/recording/screenWakeLock";
import { HIDDEN_GAP_MS, losesMicWhenHidden, VISIBLE_GAP_MS, watchForSleep } from "@/lib/recording/sleepWatch";
import { elapsedSeconds } from "@/lib/recording/transcriptBuffer";
import { MAX_RECORDING_SECONDS } from "@/lib/validation";

/** A document whose visibility the test controls. */
function fakeDocument() {
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const show = (state: "visible" | "hidden") => {
    doc.visibilityState = state;
    doc.dispatchEvent(new Event("visibilitychange"));
  };
  vi.stubGlobal("document", doc);
  return show;
}

class FakeSentinel extends EventTarget {
  released = false;
  release = vi.fn(async () => {
    if (this.released) return;
    this.released = true;
    this.dispatchEvent(new Event("release"));
  });
}

let show: ReturnType<typeof fakeDocument>;

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
  show = fakeDocument();
  vi.stubGlobal("window", { setInterval, clearInterval });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = () => vi.advanceTimersByTimeAsync(0);

describe("keepScreenAwake", () => {
  function setup(request = vi.fn(async () => new FakeSentinel())) {
    vi.stubGlobal("navigator", { wakeLock: { request } });
    const statuses: ScreenAwakeStatus[] = [];
    const release = keepScreenAwake((status) => statuses.push(status));
    return { request, statuses, release };
  }
  const granted = (request: ReturnType<typeof setup>["request"], call = 0) => request.mock.results[call].value as Promise<FakeSentinel>;

  it("holds the lock until released", async () => {
    const { request, statuses, release } = setup();
    await settle();
    expect(statuses).toEqual(["pending", "active"]);
    release();
    expect((await granted(request)).released).toBe(true);
    expect(statuses.at(-1)).toBe("off");
    show("visible");
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("takes the lock again when the page is shown", async () => {
    const { request, statuses } = setup();
    await settle();
    show("hidden");
    await (await granted(request)).release(); // what browsers do to a hidden page
    expect(statuses.at(-1)).toBe("off");
    show("visible");
    await settle();
    expect(request).toHaveBeenCalledTimes(2);
    expect(statuses.at(-1)).toBe("active");
  });

  it("reports a refusal, and tries again the next time the page is shown", async () => {
    const request = vi.fn(async () => new FakeSentinel()).mockRejectedValueOnce(new Error("low battery"));
    const { statuses } = setup(request);
    await settle();
    expect(statuses.at(-1)).toBe("unavailable");
    show("visible");
    await settle();
    expect(statuses.at(-1)).toBe("active");
  });

  it("reports a lock the browser takes back from a visible page", async () => {
    const { request, statuses } = setup();
    await settle();
    await (await granted(request)).release();
    expect(statuses.at(-1)).toBe("unavailable");
  });

  it("waits for a hidden page to be shown", async () => {
    show("hidden");
    const { request, statuses } = setup();
    expect(request).not.toHaveBeenCalled();
    expect(statuses).toEqual(["off"]);
    show("visible");
    await settle();
    expect(statuses.at(-1)).toBe("active");
  });

  it("releases a lock that arrives after recording has stopped", async () => {
    const { request, statuses, release } = setup();
    release();
    await settle();
    expect((await granted(request)).released).toBe(true);
    expect(statuses).not.toContain("active");
  });

  it("asks again if the page was shown while a request was failing", async () => {
    let fail!: (error: Error) => void;
    const request = vi.fn(async () => new FakeSentinel()).mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
    const { statuses } = setup(request);
    show("hidden");
    show("visible");
    fail(new Error("page was hidden"));
    await settle();
    expect(request).toHaveBeenCalledTimes(2);
    expect(statuses.at(-1)).toBe("active");
  });

  it("reports a browser without the API", () => {
    vi.stubGlobal("navigator", {});
    const statuses: ScreenAwakeStatus[] = [];
    keepScreenAwake((status) => statuses.push(status))();
    expect(statuses).toEqual(["unavailable"]);
  });
});

describe("watchForSleep", () => {
  function setup(hiddenIsGap?: boolean) {
    const onGap = vi.fn();
    const stop = watchForSleep(onGap, hiddenIsGap);
    return { onGap, stop };
  }
  /** The clock moves on without any timer running, as during sleep. */
  const sleep = (ms: number) => vi.setSystemTime(Date.now() + ms);

  it("stays quiet while timers run on time", () => {
    const { onGap } = setup();
    vi.advanceTimersByTime(60_000);
    expect(onGap).not.toHaveBeenCalled();
  });

  it("reports a gap once when a visible page stopped running", () => {
    const { onGap } = setup();
    vi.advanceTimersByTime(2_000);
    sleep(VISIBLE_GAP_MS);
    vi.advanceTimersByTime(4_000);
    expect(onGap.mock.calls).toEqual([[2_000, 4_000 + VISIBLE_GAP_MS]]);
  });

  it("allows for slowed timers in a hidden page, but notices real sleep as soon as it is shown", () => {
    const { onGap } = setup();
    show("hidden");
    sleep(60_000);
    vi.advanceTimersByTime(2_000);
    expect(onGap).not.toHaveBeenCalled();
    sleep(HIDDEN_GAP_MS + 1);
    show("visible");
    expect(onGap).toHaveBeenCalledTimes(1);
  });

  it("stops watching", () => {
    const { onGap, stop } = setup();
    stop();
    sleep(600_000);
    show("visible");
    vi.advanceTimersByTime(10_000);
    expect(onGap).not.toHaveBeenCalled();
  });
});

describe("watchForSleep where a hidden page loses the microphone", () => {
  function setup() {
    const onGap = vi.fn();
    watchForSleep(onGap, true);
    return onGap;
  }

  it.each([500, 10_000, 60_000, 300_000])("reports %i ms away once, when the page is shown", (away) => {
    const onGap = setup();
    vi.advanceTimersByTime(3_000);
    show("hidden");
    vi.setSystemTime(3_000 + away);
    show("visible");
    vi.advanceTimersByTime(4_000);
    expect(onGap.mock.calls).toEqual([[3_000, 3_000 + away]]);
  });

  it("waits for the page to be shown, also if its timers still run", () => {
    const onGap = setup();
    show("hidden");
    vi.advanceTimersByTime(20_000);
    vi.setSystemTime(200_000);
    vi.advanceTimersByTime(2_000);
    expect(onGap).not.toHaveBeenCalled();
    show("visible");
    expect(onGap.mock.calls).toEqual([[0, 202_000]]);
  });

  it("still notices a visible page that stopped running", () => {
    const onGap = setup();
    vi.setSystemTime(VISIBLE_GAP_MS);
    vi.advanceTimersByTime(2_000);
    expect(onGap).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["an iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", 5, true],
    ["an iPad", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5, true],
    ["a Mac", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0, false],
    ["Windows with a touch screen", "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", 10, false],
  ])("knows %s", (_, userAgent, maxTouchPoints, expected) => {
    vi.stubGlobal("navigator", { userAgent, maxTouchPoints });
    expect(losesMicWhenHidden()).toBe(expected);
  });
});

describe("elapsedSeconds", () => {
  it("stays within what the server accepts, even after sleeping for days", () => {
    expect(elapsedSeconds(0, -5_000)).toBe(0);
    expect(elapsedSeconds(0, 61_900)).toBe(61);
    expect(elapsedSeconds(0, 3 * 86_400_000)).toBe(MAX_RECORDING_SECONDS);
  });
});
