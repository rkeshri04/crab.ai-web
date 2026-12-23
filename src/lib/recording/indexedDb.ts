// IndexedDB storage for what a recording still has to upload. A transcript chunk
// stays here until Stop & Save succeeds, a mark until the server has it.

import type { FinalChunk } from "@/lib/validation";
import type { ChunkStore } from "./chunkSync";
import type { TranscriptSegment } from "./transcriptBuffer";

const DB_NAME = "crab_lecture_db";
// Version 2 added CHUNKS_STORE, version 3 MARKS_STORE. The version 1 stores
// ("recordings", "chunks") are keyed by a local id that can't be matched to a
// recording; they're left alone.
const DB_VERSION = 3;
const CHUNKS_STORE = "transcript_chunks";
const MARKS_STORE = "marks";

interface StoredChunk {
  /** The recording's id in Supabase. */
  recordingId: string;
  /** Fixed when the chunk is created; (recordingId, chunkIndex) is the key here and in the database. */
  chunkIndex: number;
  text: string;
  startTime: number;
  endTime: number;
  /** "synced" once the server has it. */
  status: "pending" | "synced";
}

let connection: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    let abandoned = false;

    request.onupgradeneeded = () => {
      const { objectStoreNames } = request.result;
      if (!objectStoreNames.contains(CHUNKS_STORE)) {
        request.result.createObjectStore(CHUNKS_STORE, { keyPath: ["recordingId", "chunkIndex"] });
      }
      if (!objectStoreNames.contains(MARKS_STORE)) {
        request.result.createObjectStore(MARKS_STORE, { keyPath: ["recordingId", "atSeconds"] });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      if (abandoned) return db.close();
      // Let a newer version of the app, open in another tab, upgrade the database.
      db.onversionchange = () => {
        db.close();
        connection = null;
      };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      abandoned = true;
      reject(new Error("Local storage is in use by an older tab of this app."));
    };
  }).catch((error: unknown) => {
    connection = null; // try again next time
    throw error;
  });
  return connection;
}

/**
 * Runs `body` in one transaction and resolves with its result once the
 * transaction has committed.
 */
async function transact<T>(storeName: string, mode: IDBTransactionMode, body: (store: IDBObjectStore, done: (result: T) => void) => void): Promise<T> {
  const db = await openDatabase();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    let result: T;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error ?? new Error("Local storage transaction aborted."));
    body(tx.objectStore(storeName), (value) => {
      result = value;
    });
  });
}

/** Every key of one recording. */
const keysOf = (recordingId: string) => IDBKeyRange.bound([recordingId, 0], [recordingId, Number.MAX_SAFE_INTEGER]);

export interface LocalChunkStore extends ChunkStore {
  /** Saves new text as the recording's next chunk, at `minIndex` or later, and resolves with its index. */
  append(segment: TranscriptSegment, minIndex?: number): Promise<number>;
  /** Saves a chunk that already has its index. */
  put(chunk: FinalChunk): Promise<void>;
  /** Deletes the recording's local data. Only after the server has all of it. */
  clear(): Promise<void>;
}

/** Ids of the recordings that have chunks or marks stored in this browser. */
export async function localRecordingIds(): Promise<string[]> {
  const keys = await Promise.all(
    [CHUNKS_STORE, MARKS_STORE].map((storeName) =>
      transact<[string, number][]>(storeName, "readonly", (store, done) => {
        const all = store.getAllKeys();
        all.onsuccess = () => done(all.result as [string, number][]);
      }),
    ),
  );
  return [...new Set(keys.flat().map(([recordingId]) => recordingId))];
}

const toStored = (recordingId: string, chunkIndex: number, { text, startTime, endTime }: TranscriptSegment): StoredChunk => ({
  recordingId,
  chunkIndex,
  text,
  startTime,
  endTime,
  status: "pending",
});

export function localChunkStore(recordingId: string): LocalChunkStore {
  return {
    append(segment, minIndex = 0) {
      return transact<number>(CHUNKS_STORE, "readwrite", (store, done) => {
        // The next index is read in the same transaction as the write, so two
        // writers can't claim the same one.
        const last = store.openKeyCursor(keysOf(recordingId), "prev");
        last.onsuccess = () => {
          const key = last.result?.primaryKey as [string, number] | undefined;
          const index = Math.max(minIndex, key ? key[1] + 1 : 0);
          store.add(toStored(recordingId, index, segment));
          done(index);
        };
      });
    },

    put({ chunk_index, transcript, start_time, end_time }) {
      return transact<void>(CHUNKS_STORE, "readwrite", (store) => {
        store.put(toStored(recordingId, chunk_index, { text: transcript, startTime: start_time, endTime: end_time }));
      });
    },

    pending() {
      return transact<FinalChunk[]>(CHUNKS_STORE, "readonly", (store, done) => {
        // Keys sort by chunk index within a recording.
        const all = store.getAll(keysOf(recordingId));
        all.onsuccess = () =>
          done(
            (all.result as StoredChunk[])
              .filter((c) => c.status === "pending")
              .map((c) => ({ chunk_index: c.chunkIndex, transcript: c.text, start_time: c.startTime, end_time: c.endTime })),
          );
      });
    },

    markSynced(chunks) {
      return transact<void>(CHUNKS_STORE, "readwrite", (store) => {
        for (const { chunk_index } of chunks) {
          const found = store.get([recordingId, chunk_index]);
          found.onsuccess = () => {
            if (found.result) store.put({ ...(found.result as StoredChunk), status: "synced" });
          };
        }
      });
    },

    clear() {
      return transact<void>(CHUNKS_STORE, "readwrite", (store) => {
        store.delete(keysOf(recordingId));
      });
    },
  };
}

/** A recording's marks that the server doesn't have yet, as seconds into it. */
export interface LocalMarkStore {
  add(atSeconds: number): Promise<void>;
  pending(): Promise<number[]>;
  remove(marks: number[]): Promise<void>;
  clear(): Promise<void>;
}

export function localMarkStore(recordingId: string): LocalMarkStore {
  return {
    add(atSeconds) {
      return transact<void>(MARKS_STORE, "readwrite", (store) => {
        store.put({ recordingId, atSeconds });
      });
    },

    pending() {
      return transact<number[]>(MARKS_STORE, "readonly", (store, done) => {
        const keys = store.getAllKeys(keysOf(recordingId));
        keys.onsuccess = () => done((keys.result as [string, number][]).map(([, atSeconds]) => atSeconds));
      });
    },

    remove(marks) {
      return transact<void>(MARKS_STORE, "readwrite", (store) => {
        for (const atSeconds of marks) store.delete([recordingId, atSeconds]);
      });
    },

    clear() {
      return transact<void>(MARKS_STORE, "readwrite", (store) => {
        store.delete(keysOf(recordingId));
      });
    },
  };
}
