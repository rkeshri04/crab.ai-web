// Recovery of recordings that weren't saved: a closed, reloaded or crashed tab,
// or leaving the recording screen.

import type { FinalChunk, RecoverableRecording } from "@/lib/validation";
import { createChunkSync, type ChunkStore } from "./chunkSync";
import type { LocalMarkStore } from "./indexedDb";
import { createMarkQueue } from "./markQueue";

/** An unsaved recording the user can resume or finish. */
export interface UnfinishedRecording {
  id: string;
  title: string;
  createdAt: string;
  /** Why it can't be touched right now: it's live in another tab, or maybe on another device. */
  busy: "tab" | "elsewhere" | null;
}

export interface RecoveryDeps {
  /** Ids of the recordings with data stored in this browser. */
  localRecordingIds(): Promise<string[]>;
  localStore(recordingId: string): ChunkStore & { clear(): Promise<void> };
  localMarks(recordingId: string): LocalMarkStore;
  /** The user's recordings in progress, plus any of `localIds` that are theirs. */
  list(localIds: string[]): Promise<RecoverableRecording[]>;
  /** Stores chunks of a recording in progress. */
  append(recordingId: string, chunks: FinalChunk[]): Promise<void>;
  /** Stores marks of a recording in any state. */
  addMarks(recordingId: string, marks: number[]): Promise<void>;
  /** Stores chunks and saves the recording. */
  finalize(recordingId: string, seconds: number, chunks: FinalChunk[]): Promise<void>;
  withLock(recordingId: string, task: () => Promise<void>): Promise<boolean>;
  activity: { get(recordingId: string): string | null; remove(recordingId: string): void };
}

/**
 * Uploads text and marks left in this browser and returns the recordings still
 * unfinished. Never finishes one by itself.
 *
 * A recording in Trash gets its leftovers too, so nothing is lost if it is
 * restored, but it isn't returned.
 *
 * Local data of a recording the server doesn't list is left alone: it may
 * belong to another account that uses this browser.
 */
export async function recoverRecordings(deps: RecoveryDeps): Promise<{ unfinished: UnfinishedRecording[]; uploaded: boolean }> {
  // Without local storage there is nothing to upload, but unfinished recordings can still be offered.
  const localIds = await deps.localRecordingIds().catch((error: unknown) => {
    console.warn("Couldn't read local transcripts.", error);
    return [] as string[];
  });
  const local = new Set(localIds);
  const unfinished: UnfinishedRecording[] = [];
  let uploaded = false;

  for (const recording of await deps.list(localIds)) {
    const { id, status } = recording;
    const unlocked = await deps.withLock(id, async () => {
      if (!local.has(id)) return;
      await uploadMarks(id, deps);
      const store = deps.localStore(id);
      const sync = createChunkSync(store, async (chunks) => {
        if (status === "recording") {
          await deps.append(id, chunks);
        } else {
          // Saved from elsewhere while this browser still held some of its text.
          const seconds = Math.max(recording.duration, ...chunks.map((c) => c.end_time));
          await deps.finalize(id, seconds, chunks);
        }
        uploaded = true;
      });
      try {
        await sync();
        if (status === "ready") {
          await store.clear();
          deps.activity.remove(id);
        }
      } catch (error) {
        console.warn("Couldn't recover a local transcript yet; will retry.", error);
      }
    });

    if (status !== "recording" || recording.trashed) continue;
    const activeElsewhere = recording.recentlyActive && recording.activityAt !== deps.activity.get(id);
    unfinished.push({
      id,
      title: recording.title,
      createdAt: recording.createdAt,
      busy: !unlocked ? "tab" : activeElsewhere ? "elsewhere" : null,
    });
  }
  return { unfinished, uploaded };
}

/** Marks have their own failure, so that they and the text never hold each other back. */
async function uploadMarks(recordingId: string, deps: Pick<RecoveryDeps, "localMarks" | "addMarks">): Promise<void> {
  const queue = createMarkQueue(deps.localMarks(recordingId), (marks) => deps.addMarks(recordingId, marks));
  await queue.sync().catch((error: unknown) => console.warn("Couldn't upload marks yet; will retry.", error));
}

/**
 * Drops what this browser holds of recordings that were deleted for good. Best
 * effort: a copy that stays behind is ignored, as the server no longer lists it.
 */
export async function discardLocalCopies(
  recordingIds: readonly string[],
  deps: Pick<RecoveryDeps, "localStore" | "localMarks" | "activity">,
): Promise<void> {
  await Promise.all(
    recordingIds.map(async (id) => {
      deps.activity.remove(id);
      for (const store of [deps.localStore(id), deps.localMarks(id)]) {
        try {
          await store.clear();
        } catch (error) {
          console.warn("Couldn't clear a local copy.", error);
        }
      }
    }),
  );
}

/**
 * Takes over an unfinished recording to resume or finish it: holds its lock,
 * uploads what this browser still has, claims it on the server, then runs `use`.
 * Throws if any of that fails, except uploading marks; local data stays for
 * another try.
 */
export async function takeOver<Claim extends { activityAt: string }>(
  recordingId: string,
  deps: Pick<RecoveryDeps, "localStore" | "localMarks" | "append" | "addMarks" | "withLock"> & {
    claim(recordingId: string, knownActivityAt: string | null): Promise<Claim>;
    activity: { get(recordingId: string): string | null; set(recordingId: string, activityAt: string): void };
  },
  use: (claim: Claim) => Promise<void>,
): Promise<void> {
  const ran = await deps.withLock(recordingId, async () => {
    await uploadMarks(recordingId, deps);
    // Local storage may be unavailable; the server copy can still be resumed or finished.
    const store = deps.localStore(recordingId);
    const pending = await store.pending().catch((error: unknown) => {
      console.warn("Couldn't read the local transcript.", error);
      return [];
    });
    if (pending.length > 0) await createChunkSync(store, (chunks) => deps.append(recordingId, chunks))();

    const claim = await deps.claim(recordingId, deps.activity.get(recordingId));
    deps.activity.set(recordingId, claim.activityAt);
    await use(claim);
  });
  if (!ran) throw new Error("This recording is open in another tab.");
}
