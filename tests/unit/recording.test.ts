import { describe, expect, it, vi } from "vitest";
import { createChunkSync, MAX_BATCH_CHARS, MAX_BATCH_CHUNKS, toBatches, type ChunkStore } from "@/lib/recording/chunkSync";
import { createTranscriptBuffer } from "@/lib/recording/transcriptBuffer";
import { joinTranscript, marksByParagraph, paragraphAt, transcriptParagraphs, withoutTimes } from "@/lib/transcript";
import type { FinalChunk } from "@/lib/validation";

const chunk = (index: number, transcript = `t${index}`): FinalChunk => ({ chunk_index: index, transcript, start_time: index, end_time: index + 1 });

describe("createTranscriptBuffer", () => {
  const start = 1_000_000;
  const at = (seconds: number) => start + seconds * 1000;

  it("times a segment from the first sound to the last final text", () => {
    const buffer = createTranscriptBuffer(start);
    buffer.heard(at(12));
    buffer.addFinal("hello ", at(14));
    buffer.addFinal("world", at(17.9));
    expect(buffer.take()).toEqual({ text: "hello world", startTime: 12, endTime: 17 });
    expect(buffer.take()).toBeNull();
  });

  it("starts the next segment when speech resumes", () => {
    const buffer = createTranscriptBuffer(start);
    buffer.addFinal("one", at(2));
    buffer.take();
    buffer.heard(at(40));
    buffer.addFinal("two", at(42));
    expect(buffer.take()).toEqual({ text: "two", startTime: 40, endTime: 42 });
  });

  it("ignores blank text", () => {
    const buffer = createTranscriptBuffer(start);
    buffer.addFinal("   ", at(1));
    expect(buffer.take()).toBeNull();
  });

  it("keeps order when a segment is put back", () => {
    const buffer = createTranscriptBuffer(start);
    buffer.addFinal("old", at(1));
    const failed = buffer.take()!;
    buffer.addFinal("new", at(8));
    buffer.putBack(failed);
    expect(buffer.take()).toEqual({ text: "old new", startTime: 1, endTime: 8 });
  });
});

describe("toBatches", () => {
  it("limits the number of chunks per batch", () => {
    const batches = toBatches(Array.from({ length: MAX_BATCH_CHUNKS * 2 + 1 }, (_, i) => chunk(i)));
    expect(batches.map((b) => b.length)).toEqual([MAX_BATCH_CHUNKS, MAX_BATCH_CHUNKS, 1]);
  });

  it("limits the text per batch, but never drops an oversized chunk", () => {
    const big = "x".repeat(MAX_BATCH_CHARS);
    expect(toBatches([chunk(0, big), chunk(1), chunk(2, big)]).map((b) => b.map((c) => c.chunk_index))).toEqual([[0], [1], [2]]);
  });

  it("makes no batch for nothing", () => expect(toBatches([])).toEqual([]));
});

function memoryStore(initial: FinalChunk[]) {
  const queue = [...initial];
  const store: ChunkStore = {
    pending: async () => [...queue],
    markSynced: async (chunks) => {
      for (const c of chunks) queue.splice(queue.findIndex((q) => q.chunk_index === c.chunk_index), 1);
    },
  };
  return { store, queue };
}

describe("createChunkSync", () => {
  it("uploads pending chunks once", async () => {
    const { store } = memoryStore([chunk(0), chunk(1)]);
    const upload = vi.fn(async () => {});
    const sync = createChunkSync(store, upload);
    await sync();
    await sync();
    expect(upload.mock.calls).toEqual([[[chunk(0), chunk(1)]]]);
  });

  it("keeps chunks pending when the upload fails, and retries them", async () => {
    const { store, queue } = memoryStore([chunk(0)]);
    const upload = vi.fn(async () => {}).mockRejectedValueOnce(new Error("offline"));
    const sync = createChunkSync(store, upload);
    await expect(sync()).rejects.toThrow("offline");
    expect(queue).toHaveLength(1);
    await sync();
    expect(queue).toHaveLength(0);
  });

  it("never runs two uploads at once, and picks up chunks added meanwhile", async () => {
    const { store, queue } = memoryStore([chunk(0)]);
    const sent: number[][] = [];
    let release!: () => void;
    const sync = createChunkSync(store, async (chunks) => {
      sent.push(chunks.map((c) => c.chunk_index));
      if (sent.length === 1) await new Promise<void>((resolve) => (release = resolve));
    });

    const first = sync();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    queue.push(chunk(1));
    const second = sync();
    const third = sync();
    expect(third).toBe(second); // waiting runs are shared
    expect(sent).toHaveLength(1);

    release();
    await Promise.all([first, second]);
    expect(sent).toEqual([[0], [1]]);
  });
});

describe("paragraphAt", () => {
  const paragraphs = [3, 40, 75].map((startTime) => ({ startTime, text: "x" }));

  it.each([
    [0, 0],
    [3, 0],
    [39, 0],
    [40, 1],
    [74, 1],
    [75, 2],
    [9_999, 2],
  ])("finds what was being said at %i s", (atSeconds, index) => expect(paragraphAt(paragraphs, atSeconds)).toBe(index));

  it("finds nothing in an empty transcript", () => expect(paragraphAt([], 5)).toBe(-1));
});

describe("marksByParagraph", () => {
  const paragraphs = [10, 40, 70].map((startTime) => ({ startTime, text: "words" }));

  it("gives each mark to the last paragraph begun by then, and earlier ones to the first", () => {
    expect(marksByParagraph(paragraphs, [2, 10, 39, 40, 69, 500])).toEqual([[2, 10, 39], [40, 69], [500]]);
  });

  it("leaves paragraphs without a mark empty, and has nowhere to put marks without paragraphs", () => {
    expect(marksByParagraph(paragraphs, [75])).toEqual([[], [], [75]]);
    expect(marksByParagraph([], [5])).toEqual([]);
  });
});

describe("joinTranscript", () => {
  const row = (start_time: number, transcript: string | null) => ({ start_time, transcript });

  it("groups short chunks into paragraphs of about 30 seconds", () => {
    expect(joinTranscript([row(0, "a"), row(5, "b"), row(29, "c"), row(30, "d"), row(36, "e")])).toBe("a b c\n\nd e");
  });

  it("keeps 30-second chunks as separate paragraphs", () => {
    expect(joinTranscript([row(0, "a"), row(30, "b")])).toBe("a\n\nb");
  });

  it("skips empty chunks", () => {
    expect(joinTranscript([row(0, null), row(5, " "), row(10, "a")])).toBe("a");
    expect(joinTranscript([])).toBe("");
  });
});

// private.timed_transcript() must group the same way: rls_isolation.test.sql has these cases too.
describe("transcriptParagraphs", () => {
  const row = (start_time: number, transcript: string | null) => ({ start_time, transcript });

  it("times each paragraph by its first words", () => {
    expect(transcriptParagraphs([row(2, " a "), row(10, "b"), row(32, "c"), row(3_725, "d")])).toEqual([
      { startTime: 2, text: "a b" },
      { startTime: 32, text: "c" },
      { startTime: 3_725, text: "d" },
    ]);
  });

  it("doesn't time a paragraph by a blank chunk", () => {
    expect(transcriptParagraphs([row(0, null), row(5, " "), row(12, "a")])).toEqual([{ startTime: 12, text: "a" }]);
    expect(transcriptParagraphs([row(0, "\u3000\n"), row(12, "\u00a0a")])).toEqual([{ startTime: 12, text: "a" }]);
    expect(transcriptParagraphs([row(0, "")])).toEqual([]);
  });
});

// private.without_times() must do the same: rls_isolation.test.sql has these cases too.
describe("withoutTimes", () => {
  it.each([
    ["[0:02] a b [0:32] c [62:05] d", "a b c d"],
    ["[0:00] well it [0:31] [1:01] end [1:31]", "well it end"],
    ["[:00] a [69:] b", "a b"],
    ["[0:00] see [1] at 12:30 [sic]", "see [1] at 12:30 [sic]"],
    ["[0:00]", ""],
  ])("takes the times out of %j", (timed, plain) => expect(withoutTimes(timed)).toBe(plain));
});
