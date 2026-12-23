// Sends the locally queued chunks to the server, during the recording and at Stop & Save.

import type { FinalChunk } from "@/lib/validation";

/** The local queue the sync reads from (see indexedDb.ts). */
export interface ChunkStore {
  /** Chunks the server doesn't have yet, in order. */
  pending(): Promise<FinalChunk[]>;
  markSynced(chunks: FinalChunk[]): Promise<void>;
}

/** Sends one batch to the server. Throws if the server didn't store it. */
export type UploadChunks = (chunks: FinalChunk[]) => Promise<void>;

// A long offline stretch is uploaded in pieces, each well under the Server Action body limit.
export const MAX_BATCH_CHUNKS = 100;
export const MAX_BATCH_CHARS = 200_000;

export function toBatches(chunks: FinalChunk[]): FinalChunk[][] {
  const batches: FinalChunk[][] = [];
  let batch: FinalChunk[] = [];
  let chars = 0;
  for (const chunk of chunks) {
    if (batch.length > 0 && (batch.length === MAX_BATCH_CHUNKS || chars + chunk.transcript.length > MAX_BATCH_CHARS)) {
      batches.push(batch);
      batch = [];
      chars = 0;
    }
    batch.push(chunk);
    chars += chunk.transcript.length;
  }
  if (batch.length > 0) batches.push(batch);
  return batches;
}

/**
 * Wraps `task` so that its runs never overlap; calls made while one is waiting
 * to start share it.
 */
export function oneAtATime(task: () => Promise<void>) {
  let previous: Promise<unknown> = Promise.resolve();
  let waiting: Promise<void> | null = null;

  return function run(): Promise<void> {
    if (!waiting) {
      waiting = previous.then(() => {
        waiting = null;
        return task();
      });
      previous = waiting.catch(() => {});
    }
    return waiting;
  };
}

/**
 * Returns `sync()`, which uploads everything pending, one run at a time. A run
 * that fails rejects and leaves the rest pending, so the next call retries.
 */
export function createChunkSync(store: ChunkStore, upload: UploadChunks) {
  return oneAtATime(async () => {
    for (const batch of toBatches(await store.pending())) {
      await upload(batch);
      await store.markSynced(batch);
    }
  });
}
