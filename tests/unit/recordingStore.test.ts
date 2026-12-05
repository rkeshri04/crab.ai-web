import { beforeEach, describe, expect, it, vi } from "vitest";
import { createChunkSync } from "@/lib/recording/chunkSync";
import type { LocalChunkStore } from "@/lib/recording/indexedDb";
import { createRecordingStore } from "@/lib/recording/recordingStore";
import type { FinalChunk } from "@/lib/validation";

const segment = (text: string) => ({ text, startTime: 0, endTime: 1 });
const summary = (chunks: FinalChunk[]) => chunks.map((c) => `${c.chunk_index}:${c.transcript}`);

/** An in-memory stand-in for IndexedDB that can be made to fail. */
function fakeLocal() {
  const rows = new Map<number, FinalChunk & { synced: boolean }>();
  const broken = { write: false, read: false };
  const check = (kind: keyof typeof broken) => {
    if (broken[kind]) throw new Error(`${kind} failed`);
  };
  const store: LocalChunkStore = {
    async append(s, minIndex = 0) {
      check("write");
      const index = Math.max(minIndex, ...[...rows.keys()].map((k) => k + 1));
      rows.set(index, { chunk_index: index, transcript: s.text, start_time: s.startTime, end_time: s.endTime, synced: false });
      return index;
    },
    async put(chunk) {
      check("write");
      rows.set(chunk.chunk_index, { ...chunk, synced: false });
    },
    async pending() {
      check("read");
      return [...rows.values()]
        .filter((r) => !r.synced)
        .map(({ chunk_index, transcript, start_time, end_time }) => ({ chunk_index, transcript, start_time, end_time }));
    },
    async markSynced(chunks) {
      check("write");
      for (const c of chunks) rows.get(c.chunk_index)!.synced = true;
    },
    clear: vi.fn(async () => rows.clear()),
  };
  return { store, rows, broken };
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

function setup(firstIndex = 0) {
  const local = fakeLocal();
  const kept: boolean[] = [];
  const store = createRecordingStore(local.store, firstIndex, (k) => kept.push(k));
  return { ...local, local: local.store, store, kept };
}

describe("createRecordingStore", () => {
  it("queues chunks in the local store", async () => {
    const { store, rows, kept } = setup(1000);
    await store.append(segment("a"));
    await store.append(segment("b"));
    expect([...rows.keys()]).toEqual([1000, 1001]);
    expect(summary(await store.pending())).toEqual(["1000:a", "1001:b"]);
    expect(kept).toEqual([]);
  });

  it("holds on to text the device can't store, and says so", async () => {
    const { store, broken, kept } = setup();
    await store.append(segment("a"));
    broken.write = true;
    await store.append(segment("b"));
    await store.append(segment("c"));
    expect(summary(await store.pending())).toEqual(["0:a", "1:b", "2:c"]);
    expect(kept).toEqual([false]);
  });

  it("copies what was missed once the device can store again, without reusing an index", async () => {
    const { store, rows, broken, kept } = setup();
    broken.write = true;
    await store.append(segment("a"));
    broken.write = false;
    await store.append(segment("b"));
    expect(summary([...rows.values()].sort((x, y) => x.chunk_index - y.chunk_index))).toEqual(["0:a", "1:b"]);
    expect(kept).toEqual([false, true]);
  });

  it("uploads everything even when nothing local works", async () => {
    const { store, broken } = setup();
    broken.write = broken.read = true;
    await store.append(segment("a"));
    const sent: string[] = [];
    await createChunkSync(store, async (chunks) => void sent.push(...summary(chunks)))();
    expect(sent).toEqual(["0:a"]);
    expect(await store.pending()).toEqual([]);
  });

  it("leaves the local copy alone if it couldn't be read", async () => {
    const { store, local, broken } = setup();
    await store.append(segment("a"));
    broken.read = true;
    await store.pending();
    await store.clear();
    expect(local.clear).not.toHaveBeenCalled();

    broken.read = false;
    await store.pending();
    await store.clear();
    expect(local.clear).toHaveBeenCalled();
  });
});
