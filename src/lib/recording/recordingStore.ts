// The queue a live recording writes to: the local store, backed by memory so
// that a browser which can't write or read it never loses text, or saves part of
// a recording as if it were all of it.

import type { FinalChunk } from "@/lib/validation";
import type { ChunkStore } from "./chunkSync";
import type { LocalChunkStore } from "./indexedDb";
import type { TranscriptSegment } from "./transcriptBuffer";

export interface RecordingStore extends ChunkStore {
  /** Queues new text as the recording's next chunk. Doesn't fail: see `onLocalCopy`. */
  append(segment: TranscriptSegment): Promise<void>;
  /** Queues a chunk that already has its index, and resolves with whether it is on this device. Doing it twice is safe. */
  put(chunk: FinalChunk): Promise<boolean>;
  /** Deletes the local copy, once the server has the recording. */
  clear(): Promise<void>;
}

/**
 * `firstIndex` is the lowest index a chunk may get (above 0 when a recording is
 * resumed). `onLocalCopy` reports when text stops, or resumes, being kept on
 * this device; without that copy, text not yet uploaded lasts only as long as
 * the page.
 */
export function createRecordingStore(local: LocalChunkStore, firstIndex: number, onLocalCopy: (kept: boolean) => void): RecordingStore {
  /** This session's chunks that the server doesn't have yet. */
  const unsent = new Map<number, { chunk: FinalChunk; onDevice: boolean }>();
  let nextIndex = firstIndex;
  let kept = true;
  let unread = false; // the local store may hold chunks that the last read missed

  function report(next: boolean) {
    if (next === kept) return;
    kept = next;
    onLocalCopy(next);
  }

  async function copyBacklog() {
    for (const entry of unsent.values()) {
      if (entry.onDevice) continue;
      await local.put(entry.chunk);
      entry.onDevice = true;
    }
  }

  async function queue(chunk: FinalChunk, onDevice: boolean) {
    nextIndex = Math.max(nextIndex, chunk.chunk_index + 1);
    unsent.set(chunk.chunk_index, { chunk, onDevice });
    if (!onDevice) return report(false);
    // The store works (again): catch up on anything it missed.
    await copyBacklog().then(
      () => report(true),
      (error: unknown) => console.warn("Couldn't keep a local copy of the transcript.", error),
    );
  }

  return {
    async append(segment) {
      let index = nextIndex;
      let onDevice = false;
      try {
        index = await local.append(segment, nextIndex);
        onDevice = true;
      } catch (error) {
        console.warn("Couldn't keep a local copy of the transcript.", error);
      }
      await queue({ chunk_index: index, transcript: segment.text, start_time: segment.startTime, end_time: segment.endTime }, onDevice);
    },

    async put(chunk) {
      let onDevice = false;
      try {
        await local.put(chunk);
        onDevice = true;
      } catch (error) {
        console.warn("Couldn't keep a local copy of the transcript.", error);
      }
      await queue(chunk, onDevice);
      return onDevice;
    },

    async pending() {
      const stored = await local.pending().then(
        (chunks) => {
          unread = false;
          return chunks;
        },
        (error: unknown) => {
          unread = true;
          console.warn("Couldn't read the local transcript.", error);
          return [];
        },
      );
      const byIndex = new Map(stored.map((chunk) => [chunk.chunk_index, chunk]));
      for (const { chunk } of unsent.values()) byIndex.set(chunk.chunk_index, chunk);
      return [...byIndex.values()].sort((a, b) => a.chunk_index - b.chunk_index);
    },

    async markSynced(chunks) {
      for (const chunk of chunks) unsent.delete(chunk.chunk_index);
      // If this fails the chunks are sent again later, which is safe.
      await local.markSynced(chunks).catch((error: unknown) => console.warn("Couldn't mark the local transcript as uploaded.", error));
    },

    async clear() {
      // Chunks that couldn't be read weren't sent: they stay for recovery.
      if (unread) return;
      unsent.clear();
      await local.clear();
    },
  };
}
