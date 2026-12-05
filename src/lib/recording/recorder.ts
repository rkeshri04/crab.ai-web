// A live recording: speech recognition, the local queue and the upload to the server.

import type { FinalChunk } from "@/lib/validation";
import { createChunkSync, type UploadChunks } from "./chunkSync";
import { handleLiveTranscribe, type LiveLanguage } from "./handleLiveTranscribe";
import { localChunkStore } from "./indexedDb";

export interface RecorderOptions {
  /** The recording's id in Supabase. */
  recordingId: string;
  language: LiveLanguage;
  upload: UploadChunks;
  /** The transcript so far, including words the recognizer may still change. */
  onTextUpdate: (text: string) => void;
}

export interface Recorder {
  changeLanguage(language: LiveLanguage): Promise<void>;
  /** Stops listening. Text not yet on the server stays queued locally. */
  stop(): Promise<void>;
  /**
   * Stop & Save: stops, then hands `finalize` whatever the server doesn't have
   * yet. Local data is deleted only after `finalize` succeeds; if it throws,
   * everything is kept and save() can be called again.
   */
  save(finalize: (unsynced: FinalChunk[]) => Promise<void>): Promise<void>;
}

/** Starts recording, or returns null when the browser has no speech recognition. */
export function startRecorder({ recordingId, language, upload, onTextUpdate }: RecorderOptions): Recorder | null {
  const store = localChunkStore(recordingId);
  const sync = createChunkSync(store, upload);
  const syncInBackground = () => {
    sync().catch((error: unknown) => console.warn("Couldn't upload the transcript yet; will retry.", error));
  };

  const transcription = handleLiveTranscribe({
    language,
    saveSegment: store.append,
    // Runs after every periodic flush, so a failed upload is retried then.
    onFlush: syncInBackground,
    onTextUpdate,
  });
  if (!transcription) return null;

  // A hidden page may be closed or frozen without further warning.
  const flushIfHidden = () => {
    if (document.visibilityState === "hidden") void transcription.flush();
  };
  const flushNow = () => void transcription.flush();
  document.addEventListener("visibilitychange", flushIfHidden);
  window.addEventListener("pagehide", flushNow);

  async function stop() {
    document.removeEventListener("visibilitychange", flushIfHidden);
    window.removeEventListener("pagehide", flushNow);
    await transcription!.stop();
  }

  return {
    changeLanguage: transcription.changeLanguage,
    stop,
    async save(finalize) {
      await stop();
      await transcription.flush(); // text that arrived while stopping, or failed to save before
      // Upload in batches first, so little is left to send with `finalize`.
      // If this fails, `finalize` sends whatever is still pending.
      await sync().catch((error: unknown) => console.warn("Couldn't upload the transcript before saving.", error));
      await finalize(await store.pending());
      // The recording is saved; leftover local data must not turn that into a failure.
      await store.clear().catch((error: unknown) => console.warn("Couldn't clear the local transcript.", error));
    },
  };
}
