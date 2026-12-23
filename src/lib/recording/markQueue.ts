// A recording's marked moments on their way to the server: kept on this device,
// and in memory too in case that fails, until the server has them.

import { MAX_MARKS_PER_REQUEST } from "@/lib/validation";
import { oneAtATime } from "./chunkSync";
import type { LocalMarkStore } from "./indexedDb";

/** Sends one batch to the server. Throws if the server didn't store it. */
export type UploadMarks = (marks: number[]) => Promise<void>;

export interface MarkQueue {
  /** Queues a mark, in seconds into the recording. */
  add(atSeconds: number): void;
  /** Uploads everything queued, also by an earlier page. Rejects if the server didn't take it all. */
  sync(): Promise<void>;
}

export function createMarkQueue(local: LocalMarkStore, upload: UploadMarks): MarkQueue {
  /** This page's marks that the server doesn't have yet. */
  const unsent = new Set<number>();
  const warn = (message: string) => (error: unknown) => console.warn(message, error);

  return {
    add(atSeconds) {
      unsent.add(atSeconds);
      void local.add(atSeconds).catch(warn("Couldn't keep a local copy of a mark."));
    },

    sync: oneAtATime(async () => {
      const stored = await local.pending().catch((error: unknown) => {
        warn("Couldn't read the local marks.")(error);
        return [];
      });
      const marks = [...new Set([...stored, ...unsent])].sort((a, b) => a - b);
      for (let from = 0; from < marks.length; from += MAX_MARKS_PER_REQUEST) {
        const batch = marks.slice(from, from + MAX_MARKS_PER_REQUEST);
        await upload(batch);
        for (const atSeconds of batch) unsent.delete(atSeconds);
        // If this fails they are sent again later, which changes nothing.
        await local.remove(batch).catch(warn("Couldn't remove uploaded marks from this device."));
      }
    }),
  };
}
