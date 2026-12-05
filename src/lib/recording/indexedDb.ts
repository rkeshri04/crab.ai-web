// IndexedDB storage for a recording's transcript chunks. It is the upload queue:
// each chunk stays here until Stop & Save succeeds.

import type { FinalChunk } from "@/lib/validation";
import type { ChunkStore } from "./chunkSync";
import type { TranscriptSegment } from "./transcriptBuffer";

const DB_NAME = "crab_lecture_db";
// Version 2 added CHUNKS_STORE. The version 1 stores ("recordings", "chunks")
// are keyed by a local id that can't be matched to a recording; they're left alone.
const DB_VERSION = 2;
const CHUNKS_STORE = "transcript_chunks";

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
      if (!request.result.objectStoreNames.contains(CHUNKS_STORE)) {
        request.result.createObjectStore(CHUNKS_STORE, { keyPath: ["recordingId", "chunkIndex"] });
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
async function transact<T>(mode: IDBTransactionMode, body: (store: IDBObjectStore, done: (result: T) => void) => void): Promise<T> {
  const db = await openDatabase();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(CHUNKS_STORE, mode);
    let result: T;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error ?? new Error("Local storage transaction aborted."));
    body(tx.objectStore(CHUNKS_STORE), (value) => {
      result = value;
    });
  });
}

/** Every key of one recording. */
const keysOf = (recordingId: string) => IDBKeyRange.bound([recordingId, 0], [recordingId, Number.MAX_SAFE_INTEGER]);

export interface LocalChunkStore extends ChunkStore {
  /** Saves new text as the recording's next chunk. */
  append(segment: TranscriptSegment): Promise<void>;
  /** Deletes the recording's local data. Only after the server has all of it. */
  clear(): Promise<void>;
}

/** Ids of the recordings that have chunks stored in this browser. */
export function localRecordingIds(): Promise<string[]> {
  return transact<string[]>("readonly", (store, done) => {
    const keys = store.getAllKeys();
    keys.onsuccess = () => done([...new Set((keys.result as [string, number][]).map(([recordingId]) => recordingId))]);
  });
}

/** `firstIndex` is the lowest index a new chunk may get (above 0 when a recording is resumed). */
export function localChunkStore(recordingId: string, firstIndex = 0): LocalChunkStore {
  return {
    append(segment) {
      return transact<void>("readwrite", (store) => {
        // The next index is read in the same transaction as the write, so two
        // writers can't claim the same one.
        const last = store.openKeyCursor(keysOf(recordingId), "prev");
        last.onsuccess = () => {
          const key = last.result?.primaryKey as [string, number] | undefined;
          const chunk: StoredChunk = { recordingId, chunkIndex: Math.max(firstIndex, key ? key[1] + 1 : 0), ...segment, status: "pending" };
          store.add(chunk);
        };
      });
    },

    pending() {
      return transact<FinalChunk[]>("readonly", (store, done) => {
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
      return transact<void>("readwrite", (store) => {
        for (const { chunk_index } of chunks) {
          const found = store.get([recordingId, chunk_index]);
          found.onsuccess = () => {
            if (found.result) store.put({ ...(found.result as StoredChunk), status: "synced" });
          };
        }
      });
    },

    clear() {
      return transact<void>("readwrite", (store) => {
        store.delete(keysOf(recordingId));
      });
    },
  };
}
