// A live recording: speech recognition, the local queue and the upload to the server.

import type { FinalChunk } from "@/lib/validation";
import { activityLog } from "./activity";
import { createChunkSync, type UploadChunks } from "./chunkSync";
import { handleLiveTranscribe, type LiveLanguage } from "./handleLiveTranscribe";
import { localChunkStore } from "./indexedDb";
import { holdRecordingLock } from "./recordingLock";

/** How often a live recording tells the server it's still going, spoken or silent. */
const HEARTBEAT_INTERVAL_MS = 30_000;

/** Where an earlier part of a resumed recording left off. */
export interface ResumePoint {
  /** The index for the first new chunk. */
  firstChunkIndex: number;
  /** Seconds recorded so far. */
  seconds: number;
  transcript: string;
}

export interface RecorderOptions {
  /** The recording's id in Supabase. */
  recordingId: string;
  language: LiveLanguage;
  resume?: ResumePoint;
  upload: UploadChunks;
  /** Marks the recording as active on the server and resolves with the time it stored. */
  heartbeat: () => Promise<string>;
  /** The transcript so far, including words the recognizer may still change. */
  onTextUpdate: (text: string) => void;
}

export interface Recorder {
  changeLanguage(language: LiveLanguage): Promise<void>;
  /** Stops listening and lets go of the recording. Text not yet on the server stays queued locally. */
  stop(): Promise<void>;
  /**
   * Stop & Save: stops listening, then hands `finalize` whatever the server
   * doesn't have yet. Local data is deleted only after `finalize` succeeds; if
   * it throws, everything is kept and save() can be called again.
   */
  save(finalize: (unsynced: FinalChunk[]) => Promise<void>): Promise<void>;
}

/** Starts recording, or returns null when the browser has no speech recognition. */
export function startRecorder({ recordingId, language, resume, upload, heartbeat, onTextUpdate }: RecorderOptions): Recorder | null {
  const store = localChunkStore(recordingId, resume?.firstChunkIndex);
  const sync = createChunkSync(store, upload);
  const syncInBackground = () =>
    sync().catch((error: unknown) => console.warn("Couldn't upload the transcript yet; will retry.", error));

  const transcription = handleLiveTranscribe({
    language,
    earlier: resume,
    saveSegment: store.append,
    // Runs after every periodic flush, so a failed upload is retried then.
    onFlush: () => void syncInBackground(),
    onTextUpdate,
  });
  if (!transcription) return null;

  // Other tabs and devices leave the recording alone while these are held up.
  const releaseLock = holdRecordingLock(recordingId);
  let beating: Promise<void> = Promise.resolve();
  const beat = () => {
    beating = heartbeat().then(
      (activityAt) => activityLog.set(recordingId, activityAt),
      (error: unknown) => console.warn("Couldn't mark the recording as active.", error),
    );
  };
  beat();
  const heartbeatId = window.setInterval(beat, HEARTBEAT_INTERVAL_MS);

  // A hidden page may be closed or frozen without further warning.
  const flushIfHidden = () => {
    if (document.visibilityState === "hidden") void transcription.flush();
  };
  const flushNow = () => void transcription.flush();
  document.addEventListener("visibilitychange", flushIfHidden);
  window.addEventListener("pagehide", flushNow);

  async function stopListening() {
    document.removeEventListener("visibilitychange", flushIfHidden);
    window.removeEventListener("pagehide", flushNow);
    await transcription!.stop();
  }

  let released = false;
  function release() {
    if (released) return;
    released = true;
    window.clearInterval(heartbeatId);
    releaseLock();
  }

  return {
    changeLanguage: transcription.changeLanguage,
    async stop() {
      if (released) return;
      await stopListening();
      // Recovery may take over once the last upload and heartbeat have settled.
      void Promise.all([syncInBackground(), beating]).then(release);
    },
    async save(finalize) {
      await stopListening();
      await transcription.flush(); // text that arrived while stopping, or failed to save before
      // Upload in batches first, so little is left to send with `finalize`.
      // If this fails, `finalize` sends whatever is still pending.
      await sync().catch((error: unknown) => console.warn("Couldn't upload the transcript before saving.", error));
      await finalize(await store.pending());
      // The recording is saved; leftover local data must not turn that into a failure.
      await store.clear().catch((error: unknown) => console.warn("Couldn't clear the local transcript.", error));
      activityLog.remove(recordingId);
      release();
    },
  };
}
