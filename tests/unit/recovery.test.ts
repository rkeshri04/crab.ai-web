import { describe, expect, it, vi } from "vitest";
import { discardLocalCopies, recoverRecordings, takeOver, type RecoveryDeps } from "@/lib/recording/recovery";
import { claimRecordingSchema, MAX_CHUNK_INDEX, recoverableRecordingsSchema, type FinalChunk, type RecoverableRecording } from "@/lib/validation";

const chunk = (index: number, end = index + 1): FinalChunk => ({ chunk_index: index, transcript: `t${index}`, start_time: index, end_time: end });

const recording = (id: string, overrides: Partial<RecoverableRecording> = {}): RecoverableRecording => ({
  id,
  title: id,
  createdAt: "2026-01-12T19:30:00+00:00",
  status: "recording",
  duration: 0,
  activityAt: "server-time",
  recentlyActive: false,
  trashed: false,
  ...overrides,
});

/** In-memory browser storage and server. `local` maps a recording id to its pending chunks. */
function setup(rows: RecoverableRecording[], local: Record<string, FinalChunk[]> = {}) {
  const queues = new Map(Object.entries(local).map(([id, chunks]) => [id, [...chunks]]));
  const activity = new Map<string, string>();
  const locked = new Set<string>();
  const cleared: string[] = [];
  const deps = {
    localRecordingIds: vi.fn(async () => [...queues.keys()]),
    localStore: (id: string) => ({
      pending: async () => [...(queues.get(id) ?? [])],
      markSynced: async (chunks: FinalChunk[]) => {
        queues.set(id, (queues.get(id) ?? []).filter((c) => !chunks.includes(c) && !chunks.some((s) => s.chunk_index === c.chunk_index)));
      },
      clear: async () => void cleared.push(id),
    }),
    list: vi.fn(async () => rows),
    append: vi.fn<RecoveryDeps["append"]>(async () => {}),
    finalize: vi.fn<RecoveryDeps["finalize"]>(async () => {}),
    withLock: async (id: string, task: () => Promise<void>) => {
      if (locked.has(id)) return false;
      await task();
      return true;
    },
    claim: vi.fn(async () => ({ activityAt: "claimed-time" })),
    activity: {
      get: (id: string) => activity.get(id) ?? null,
      set: (id: string, at: string) => void activity.set(id, at),
      remove: (id: string) => void activity.delete(id),
    },
  };
  return { deps, queues, activity, locked, cleared };
}

describe("recoverRecordings", () => {
  it("uploads leftover text of an unfinished recording, keeping it unfinished", async () => {
    const { deps, queues, cleared } = setup([recording("a")], { a: [chunk(0), chunk(1)] });
    const result = await recoverRecordings(deps);
    expect(deps.append).toHaveBeenCalledWith("a", [chunk(0), chunk(1)]);
    expect(deps.finalize).not.toHaveBeenCalled();
    expect(queues.get("a")).toEqual([]);
    expect(cleared).toEqual([]); // kept until the recording is saved
    expect(result).toMatchObject({ uploaded: true, unfinished: [{ id: "a", busy: null }] });
  });

  it("adds leftover text to a recording saved elsewhere, then clears it", async () => {
    const { deps, cleared } = setup([recording("a", { status: "ready", duration: 60 })], { a: [chunk(7, 90)] });
    const result = await recoverRecordings(deps);
    expect(deps.finalize).toHaveBeenCalledWith("a", 90, [chunk(7, 90)]);
    expect(cleared).toEqual(["a"]);
    expect(result.unfinished).toEqual([]);
  });

  it("keeps local data when the upload fails, and still offers the recording", async () => {
    const { deps, queues, cleared } = setup([recording("a"), recording("b", { status: "ready" })], { a: [chunk(0)], b: [chunk(0)] });
    deps.append.mockRejectedValue(new Error("offline"));
    deps.finalize.mockRejectedValue(new Error("offline"));
    const result = await recoverRecordings(deps);
    expect(queues.get("a")).toHaveLength(1);
    expect(cleared).toEqual([]);
    expect(result).toMatchObject({ uploaded: false, unfinished: [{ id: "a" }] });
  });

  it("uploads leftover text of a recording in Trash, but doesn't offer it", async () => {
    const { deps, queues, cleared } = setup([recording("a", { trashed: true })], { a: [chunk(0)] });
    const result = await recoverRecordings(deps);
    expect(deps.append).toHaveBeenCalledWith("a", [chunk(0)]);
    expect(deps.finalize).not.toHaveBeenCalled();
    expect(queues.get("a")).toEqual([]);
    expect(cleared).toEqual([]); // it can be restored and resumed here
    expect(result).toEqual({ uploaded: true, unfinished: [] });
  });

  it("adds leftover text to a saved recording in Trash too", async () => {
    const { deps, cleared } = setup([recording("a", { status: "ready", duration: 60, trashed: true })], { a: [chunk(7, 90)] });
    const result = await recoverRecordings(deps);
    expect(deps.finalize).toHaveBeenCalledWith("a", 90, [chunk(7, 90)]);
    expect(cleared).toEqual(["a"]);
    expect(result.unfinished).toEqual([]);
  });

  it("leaves a recording that is open in another tab alone", async () => {
    const { deps, locked } = setup([recording("a")], { a: [chunk(0)] });
    locked.add("a");
    const result = await recoverRecordings(deps);
    expect(deps.append).not.toHaveBeenCalled();
    expect(result.unfinished).toMatchObject([{ busy: "tab" }]);
  });

  it("treats recent activity as live elsewhere, unless this browser wrote it", async () => {
    const { deps, activity } = setup([recording("other", { recentlyActive: true }), recording("mine", { recentlyActive: true })]);
    activity.set("mine", "server-time");
    activity.set("other", "an older time");
    const result = await recoverRecordings(deps);
    expect(result.unfinished.map((r) => r.busy)).toEqual(["elsewhere", null]);
  });

  it("doesn't touch local data the server doesn't list (another account's)", async () => {
    const { deps, cleared } = setup([], { stranger: [chunk(0)] });
    await recoverRecordings(deps);
    expect(deps.append).not.toHaveBeenCalled();
    expect(cleared).toEqual([]);
  });

  it("still lists unfinished recordings when local storage fails", async () => {
    const { deps } = setup([recording("a")]);
    deps.localRecordingIds.mockRejectedValue(new Error("blocked"));
    expect((await recoverRecordings(deps)).unfinished).toHaveLength(1);
  });
});

describe("takeOver", () => {
  it("uploads leftovers before claiming, and remembers the claim", async () => {
    const { deps, activity } = setup([], { a: [chunk(0)] });
    activity.set("a", "last beat");
    const use = vi.fn(async () => {});
    await takeOver("a", deps, use);
    expect(deps.append.mock.invocationCallOrder[0]).toBeLessThan(deps.claim.mock.invocationCallOrder[0]);
    expect(deps.claim).toHaveBeenCalledWith("a", "last beat");
    expect(activity.get("a")).toBe("claimed-time");
    expect(use).toHaveBeenCalledWith({ activityAt: "claimed-time" });
  });

  it("doesn't claim while leftovers can't be uploaded", async () => {
    const { deps } = setup([], { a: [chunk(0)] });
    deps.append.mockRejectedValue(new Error("offline"));
    await expect(takeOver("a", deps, async () => {})).rejects.toThrow("offline");
    expect(deps.claim).not.toHaveBeenCalled();
  });

  it("refuses a recording that is open in another tab", async () => {
    const { deps, locked } = setup([]);
    locked.add("a");
    await expect(takeOver("a", deps, async () => {})).rejects.toThrow("another tab");
    expect(deps.claim).not.toHaveBeenCalled();
  });
});

describe("discardLocalCopies", () => {
  it("drops what this browser holds of each recording", async () => {
    const { deps, activity, cleared } = setup([]);
    activity.set("a", "time");
    await discardLocalCopies(["a", "b"], deps);
    expect(cleared).toEqual(["a", "b"]);
    expect(activity.size).toBe(0);
  });

  it("carries on when a copy can't be cleared", async () => {
    const { deps, cleared } = setup([]);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const store = deps.localStore;
    deps.localStore = (id) => ({ ...store(id), ...(id === "a" && { clear: async () => Promise.reject(new Error("blocked")) }) });
    await expect(discardLocalCopies(["a", "b"], deps)).resolves.toBeUndefined();
    expect(cleared).toEqual(["b"]);
    vi.restoreAllMocks();
  });
});

describe("recovery input", () => {
  const id = "a1000000-0000-4000-8000-000000000001";

  it("accepts database timestamps, and nothing that could alter the claim filter", () => {
    const parse = (knownActivityAt: string | null) => claimRecordingSchema.safeParse({ recordingId: id, knownActivityAt }).success;
    expect(parse("2026-12-04T23:41:21.123456+00:00")).toBe(true);
    expect(parse(null)).toBe(true);
    expect(parse('2026-12-04T23:41:21Z",status.eq.ready')).toBe(false);
  });

  it("only accepts recording ids as local ids", () => {
    expect(recoverableRecordingsSchema.safeParse({ localIds: [id] }).success).toBe(true);
    expect(recoverableRecordingsSchema.safeParse({ localIds: ["x),status.eq.ready"] }).success).toBe(false);
  });

  it("leaves room for resumed chunk indexes", () => expect(MAX_CHUNK_INDEX).toBeGreaterThan(100_000));
});
