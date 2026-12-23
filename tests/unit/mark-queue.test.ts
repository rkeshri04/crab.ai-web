import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalMarkStore } from "@/lib/recording/indexedDb";
import { createMarkQueue } from "@/lib/recording/markQueue";
import { MAX_MARKS_PER_REQUEST } from "@/lib/validation";

/** An in-memory stand-in for IndexedDB that can be made to fail. */
function fakeLocal(initial: number[] = []) {
  const rows = new Set(initial);
  const state = { broken: false };
  const check = () => {
    if (state.broken) throw new Error("no storage");
  };
  const store: LocalMarkStore = {
    add: async (at) => {
      check();
      rows.add(at);
    },
    pending: async () => {
      check();
      return [...rows];
    },
    remove: async (marks) => {
      check();
      for (const at of marks) rows.delete(at);
    },
    clear: async () => rows.clear(),
  };
  return { store, rows, state };
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("createMarkQueue", () => {
  it("keeps a mark on the device until the server has it", async () => {
    const { store, rows } = fakeLocal();
    const upload = vi.fn(async () => {});
    const queue = createMarkQueue(store, upload);
    queue.add(12);
    expect([...rows]).toEqual([12]);
    await queue.sync();
    expect(upload.mock.calls).toEqual([[[12]]]);
    expect([...rows]).toEqual([]);
    await queue.sync();
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it("sends marks an earlier page left, with the new ones, in order and once each", async () => {
    const { store } = fakeLocal([40, 5]);
    const upload = vi.fn(async () => {});
    const queue = createMarkQueue(store, upload);
    queue.add(12);
    queue.add(12);
    await queue.sync();
    expect(upload.mock.calls).toEqual([[[5, 12, 40]]]);
  });

  it("keeps marks made offline and sends them on a later try", async () => {
    const { store, rows } = fakeLocal();
    const upload = vi.fn(async () => {}).mockRejectedValueOnce(new Error("offline"));
    const queue = createMarkQueue(store, upload);
    queue.add(1);
    await expect(queue.sync()).rejects.toThrow("offline");
    expect([...rows]).toEqual([1]);
    queue.add(2);
    await queue.sync();
    expect(upload).toHaveBeenLastCalledWith([1, 2]);
    expect([...rows]).toEqual([]);
  });

  it("holds on to marks without local storage", async () => {
    const { store, state } = fakeLocal();
    state.broken = true;
    const upload = vi.fn(async () => {}).mockRejectedValueOnce(new Error("offline"));
    const queue = createMarkQueue(store, upload);
    queue.add(7);
    await expect(queue.sync()).rejects.toThrow("offline");
    await queue.sync();
    expect(upload).toHaveBeenLastCalledWith([7]);
    // Sent, so not again, though the device couldn't be told.
    await queue.sync();
    expect(upload).toHaveBeenCalledTimes(2);
  });

  it("sends a long queue in pieces, keeping what didn't get through", async () => {
    const all = Array.from({ length: MAX_MARKS_PER_REQUEST + 3 }, (_, i) => i);
    const { store, rows } = fakeLocal(all);
    const upload = vi.fn(async () => {}).mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("offline"));
    await expect(createMarkQueue(store, upload).sync()).rejects.toThrow("offline");
    expect(upload.mock.calls).toEqual([[all.slice(0, MAX_MARKS_PER_REQUEST)], [all.slice(MAX_MARKS_PER_REQUEST)]]);
    expect([...rows]).toEqual(all.slice(MAX_MARKS_PER_REQUEST));
  });
});
