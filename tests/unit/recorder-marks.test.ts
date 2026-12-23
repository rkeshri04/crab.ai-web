import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Everything a live recording touches in the browser, stood in for.
const chunks: unknown[] = [];
const marks = new Set<number>();
let onFlush: () => void;
vi.mock("@/lib/recording/indexedDb", () => ({
  localChunkStore: () => ({
    append: async () => 0,
    put: async () => {},
    pending: async () => [...chunks],
    markSynced: async () => void (chunks.length = 0),
    clear: async () => void (chunks.length = 0),
  }),
  localMarkStore: () => ({
    add: async (at: number) => void marks.add(at),
    pending: async () => [...marks],
    remove: async (sent: number[]) => sent.forEach((at) => marks.delete(at)),
    clear: async () => marks.clear(),
  }),
}));
vi.mock("@/lib/recording/handleLiveTranscribe", () => ({
  MIN_OUTAGE_MS: 3_000,
  handleLiveTranscribe: (options: { onFlush: () => void }) => {
    onFlush = options.onFlush;
    return { stop: async () => options.onFlush(), flush: async () => options.onFlush(), micSample: () => {}, pageVisible: () => {}, reconnected: () => {} };
  },
}));
vi.mock("@/lib/recording/micLevel", () => ({ createMicLevelMeter: () => ({ open: () => {}, pause: () => {}, close: () => {} }) }));
vi.mock("@/lib/recording/recordingLock", () => ({ holdRecordingLock: () => () => {} }));
vi.mock("@/lib/recording/screenWakeLock", () => ({ keepScreenAwake: () => () => {} }));
vi.mock("@/lib/recording/sleepWatch", () => ({ losesMicWhenHidden: () => false, watchForSleep: () => () => {} }));
vi.mock("@/lib/recording/activity", () => ({ activityLog: { set: () => {}, remove: () => {} } }));

const { startRecorder } = await import("@/lib/recording/recorder");

const upload = vi.fn(async () => {});
const uploadMarks = vi.fn<(marks: number[]) => Promise<void>>();

function start(resumedAt = 0) {
  return startRecorder({
    recordingId: "r",
    language: "en",
    resume: resumedAt ? { firstChunkIndex: 1000, seconds: resumedAt, transcript: "" } : undefined,
    upload,
    uploadMarks,
    heartbeat: async () => "now",
    onTextUpdate: () => {},
    onScreenAwake: () => {},
    onGap: () => {},
    onSpeechProblem: () => {},
    onOnDevice: () => {},
    onMicLevel: () => {},
    onLocalCopy: () => {},
  })!;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", Object.assign(new EventTarget(), { setInterval, clearInterval }));
  vi.stubGlobal("document", new EventTarget());
  vi.spyOn(console, "warn").mockImplementation(() => {});
  uploadMarks.mockResolvedValue(undefined);
});
afterEach(() => {
  chunks.length = 0;
  marks.clear();
  vi.clearAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("marking a moment", () => {
  it("marks the time on the recording's clock, also in a resumed one", () => {
    const recorder = start(600);
    vi.advanceTimersByTime(12_700);
    expect(recorder.mark()).toBe(612);
  });

  it("uploads marks with the periodic flush", async () => {
    const recorder = start();
    vi.advanceTimersByTime(3_000);
    recorder.mark();
    onFlush();
    await vi.advanceTimersByTimeAsync(0);
    expect(uploadMarks).toHaveBeenCalledWith([3]);
  });

  it("has uploaded them when the save finishes", async () => {
    const recorder = start();
    recorder.mark();
    await recorder.save(async () => {});
    expect(uploadMarks).toHaveBeenCalledWith([0]);
    expect([...marks]).toEqual([]);
  });

  it("saves though marks can't be uploaded, and keeps them on the device", async () => {
    uploadMarks.mockRejectedValue(new Error("offline"));
    const recorder = start();
    recorder.mark();
    const finalize = vi.fn(async () => {});
    await expect(recorder.save(finalize)).resolves.toBeUndefined();
    expect(finalize).toHaveBeenCalled();
    expect([...marks]).toEqual([0]);
  });

  it("uploads marks though the text can't be", async () => {
    upload.mockRejectedValueOnce(new Error("offline"));
    chunks.push({ chunk_index: 0, transcript: "words", start_time: 0, end_time: 1 });
    const recorder = start();
    recorder.mark();
    await recorder.save(async () => {});
    expect(uploadMarks).toHaveBeenCalledWith([0]);
  });
});

describe("sending the latest text", () => {
  const latest = { chunk_index: 0, transcript: "words", start_time: 0, end_time: 1 };

  it("resolves once the server has it", async () => {
    const recorder = start();
    chunks.push(latest);
    await recorder.sendLatest();
    expect(upload).toHaveBeenCalledWith([latest]);
    expect(chunks).toEqual([]);
  });

  it("says so when it doesn't get through", async () => {
    upload.mockRejectedValue(new Error("offline"));
    const recorder = start();
    chunks.push(latest);
    await expect(recorder.sendLatest()).rejects.toThrow("offline");
    upload.mockResolvedValue(undefined);
  });
});
