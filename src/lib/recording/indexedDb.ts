// IndexedDB storage for a live session's transcript chunks, kept until Stop & Save succeeds.

export const DB_NAME = "crab_lecture_db";
export const DB_VERSION = 1;
export const RECORDINGS_STORE = "recordings";
export const CHUNKS_STORE = "chunks";

export type ChunkStatus = "pending" | "synced";

export interface ChunkRecord {
  id?: number;
  recordingId: string; // local recording session id
  sequence: number; // order of the chunk
  text: string;
  createdAt: number;
  status: ChunkStatus;
  // start and end time in seconds from the beginning of the recording
  startTime?: number;
  endTime?: number;
}

export interface RecordingRecordMeta {
  id?: number;
  recordingId: string; // local recording session id
  title: string;
  language: string;
  createdAt: number;
}

export function openIndexedDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(RECORDINGS_STORE)) {
        const store = db.createObjectStore(RECORDINGS_STORE, { keyPath: "id", autoIncrement: true });
        store.createIndex("by_recordingId", "recordingId", { unique: false });
      }

      if (!db.objectStoreNames.contains(CHUNKS_STORE)) {
        const store = db.createObjectStore(CHUNKS_STORE, { keyPath: "id", autoIncrement: true });
        store.createIndex("by_recordingId", "recordingId", { unique: false });
        store.createIndex("by_status", "status", { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function addChunk(chunk: ChunkRecord): Promise<number> {
  const db = await openIndexedDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(CHUNKS_STORE, "readwrite");
    const store = tx.objectStore(CHUNKS_STORE);
    const req = store.add(chunk);
    req.onsuccess = () => resolve(req.result as number);
    req.onerror = () => reject(req.error);
  });
}

export async function getChunksForRecording(recordingId: string): Promise<ChunkRecord[]> {
  const db = await openIndexedDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(CHUNKS_STORE, "readonly");
    const store = tx.objectStore(CHUNKS_STORE);
    const index = store.index("by_recordingId");
    const req = index.getAll(recordingId);
    req.onsuccess = () => resolve(req.result as ChunkRecord[]);
    req.onerror = () => reject(req.error);
  });
}

export async function clearRecordingData(recordingId: string): Promise<void> {
  const db = await openIndexedDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([RECORDINGS_STORE, CHUNKS_STORE], "readwrite");
    const chunksStore = tx.objectStore(CHUNKS_STORE);

    // delete all chunks for this recording
    const index = chunksStore.index("by_recordingId");
    const range = IDBKeyRange.only(recordingId);
    const req = index.openCursor(range);

    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function addRecordingMeta(meta: RecordingRecordMeta): Promise<number> {
  const db = await openIndexedDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(RECORDINGS_STORE, "readwrite");
    const store = tx.objectStore(RECORDINGS_STORE);
    const req = store.add(meta);
    req.onsuccess = () => resolve(req.result as number);
    req.onerror = () => reject(req.error);
  });
}

export async function getRecordingMeta(recordingId: string): Promise<RecordingRecordMeta | undefined> {
  const db = await openIndexedDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(RECORDINGS_STORE, "readonly");
    const store = tx.objectStore(RECORDINGS_STORE);
    const index = store.index("by_recordingId");
    const req = index.get(recordingId);
    req.onsuccess = () => resolve(req.result as RecordingRecordMeta | undefined);
    req.onerror = () => reject(req.error);
  });
}
